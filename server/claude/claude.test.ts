import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildArgs, type ChildLike, ClaudeError, createClaude, extractJson, type SpawnFn } from './index.ts';
import { ClaudeQueue } from './queue.ts';

// A stand-in for the claude process. No test here launches real Claude.
class FakeChild extends EventEmitter {
  pid = 4242;
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  prompt = '';
  killed = false;
  constructor(
    readonly command: string,
    readonly args: string[],
    readonly cwd: string,
  ) {
    super();
    this.stdin.setEncoding('utf8').on('data', (chunk: string) => (this.prompt += chunk));
  }
  kill() {
    this.killed = true;
    this.exit(null);
    return true;
  }
  reply(fields: Record<string, unknown>, code = 0) {
    this.stdout.end(JSON.stringify({ type: 'result', session_id: 'sess-1', total_cost_usd: 0.01, is_error: false, result: '', ...fields }));
    this.exit(code);
  }
  exit(code: number | null) {
    setImmediate(() => this.emit('close', code));
  }
}

function setup(script?: (child: FakeChild, index: number) => void) {
  const children: FakeChild[] = [];
  const spawn: SpawnFn = (command, args, { cwd }) => {
    const child = new FakeChild(command, args, cwd);
    children.push(child);
    // Answer once the prompt has been written, like the real CLI.
    child.stdin.on('end', () => script?.(child, children.length - 1));
    return child as unknown as ChildLike;
  };
  const claude = createClaude({ spawn, bin: 'claude', kill: (child) => child.kill(), queue: new ClaudeQueue() });
  return { ...claude, children };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => vi.useRealTimers());

describe('runClaude', () => {
  it('passes the prompt on stdin and reads the json result', async () => {
    const { runClaude, children } = setup((child) => child.reply({ result: 'hi', session_id: 'abc', total_cost_usd: 0.25 }));
    const run = await runClaude({ prompt: 'Say hi', cwd: 'C:\\work', allowedTools: ['Read', 'Bash(git *)'], maxTurns: 3, timeoutMs: 1000 });
    expect(run).toEqual({ sessionId: 'abc', result: 'hi', costUsd: 0.25, isError: false });
    expect(children[0].prompt).toBe('Say hi');
    expect(children[0].cwd).toBe('C:\\work');
    expect(children[0].args).toEqual(['-p', '--output-format', 'json', '--allowedTools', 'Read,Bash(git *)', '--max-turns', '3']);
  });

  it('builds resume, disallowed tools and schema flags', () => {
    const schema = { type: 'object' };
    expect(buildArgs({ prompt: '', cwd: '.', timeoutMs: 1, disallowedTools: ['Bash'], resume: 's1', jsonSchema: schema })).toEqual([
      '-p', '--output-format', 'json', '--disallowedTools', 'Bash', '--resume', 's1', '--json-schema', '{"type":"object"}',
    ]);
  });

  it('returns an error result even though the process exits 1', async () => {
    const { runClaude } = setup((child) => child.reply({ is_error: true, result: 'Not logged in · Please run /login' }, 1));
    const run = await runClaude({ prompt: 'x', cwd: '.', timeoutMs: 1000 });
    expect(run.isError).toBe(true);
    expect(run.result).toMatch(/Not logged in/);
  });

  it('rejects when there is no result object', async () => {
    const { runClaude } = setup((child) => {
      child.stderr.end('boom');
      child.stdout.end();
      child.exit(2);
    });
    await expect(runClaude({ prompt: 'x', cwd: '.', timeoutMs: 1000 })).rejects.toMatchObject({ kind: 'output', stderr: 'boom' });
  });

  it('kills the process on timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { runClaude, children } = setup(); // never answers
    const run = runClaude({ prompt: 'x', cwd: '.', timeoutMs: 5000 });
    const rejected = expect(run).rejects.toMatchObject({ kind: 'timeout', message: 'Claude timed out after 5s' });
    await flush();
    vi.advanceTimersByTime(4999);
    expect(children[0].killed).toBe(false);
    vi.advanceTimersByTime(1);
    await rejected;
    expect(children[0].killed).toBe(true);
  });

  it('frees the queue after a timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { runClaude } = setup((child, index) => index === 1 && child.reply({ result: 'second' }));
    const first = runClaude({ prompt: 'x', cwd: '.', timeoutMs: 100 }).catch((error: ClaudeError) => error.kind);
    const second = runClaude({ prompt: 'y', cwd: '.', timeoutMs: 100 });
    await flush();
    vi.advanceTimersByTime(100);
    expect(await first).toBe('timeout');
    expect((await second).result).toBe('second');
  });
});

describe('askClaudeJson', () => {
  const validateMeal = (value: unknown) => {
    const meal = value as { name?: unknown };
    if (typeof meal?.name !== 'string') throw new Error('"name" must be a string');
    return meal as { name: string };
  };

  it('parses a fenced JSON reply', async () => {
    const { askClaudeJson, children } = setup((child) => child.reply({ result: '```json\n{"name":"Tacos"}\n```' }));
    expect(await askClaudeJson('A dinner idea', validateMeal)).toEqual({ name: 'Tacos' });
    expect(children[0].prompt).toMatch(/^A dinner idea\n\nReply with only the JSON value/);
    expect(children[0].args).toContain('--disallowedTools');
  });

  it('retries once in the same session after bad JSON', async () => {
    const replies = ['Sure! Here is a meal: tacos', '{"name":"Tacos"}'];
    const { askClaudeJson, children } = setup((child, index) => child.reply({ result: replies[index], session_id: 'sess-9' }));
    expect(await askClaudeJson('A dinner idea', validateMeal)).toEqual({ name: 'Tacos' });
    expect(children).toHaveLength(2);
    expect(children[1].args).toEqual(expect.arrayContaining(['--resume', 'sess-9']));
    expect(children[1].prompt).toMatch(/isn't valid JSON/);
  });

  it('includes the validation error in the retry, and gives up after the second', async () => {
    const { askClaudeJson, children } = setup((child) => child.reply({ result: '{"name":42}' }));
    await expect(askClaudeJson('A dinner idea', validateMeal)).rejects.toMatchObject({ kind: 'invalid' });
    expect(children).toHaveLength(2);
    expect(children[1].prompt).toMatch(/"name" must be a string/);
  });

  it('uses structured output when a schema was given', async () => {
    const { askClaudeJson } = setup((child) => child.reply({ result: '', structured_output: { name: 'Soup' } }));
    expect(await askClaudeJson('x', validateMeal, { jsonSchema: { type: 'object' } })).toEqual({ name: 'Soup' });
  });

  it('does not retry when Claude itself fails', async () => {
    const { askClaudeJson, children } = setup((child) => child.reply({ is_error: true, result: 'Not logged in' }, 1));
    await expect(askClaudeJson('x', validateMeal)).rejects.toMatchObject({ kind: 'claude', message: 'Not logged in' });
    expect(children).toHaveLength(1);
  });

  it('extractJson leaves plain JSON alone', () => {
    expect(extractJson(' [1, 2] ')).toEqual([1, 2]);
  });
});

describe('ClaudeQueue', () => {
  it('runs one job at a time, in order, with a status for each', async () => {
    const queue = new ClaudeQueue();
    const order: string[] = [];
    const gates: Record<string, () => void> = {};
    const job = (name: string) => () =>
      new Promise<string>((resolve) => {
        order.push(`start ${name}`);
        gates[name] = () => {
          order.push(`end ${name}`);
          resolve(name);
        };
      });

    const a = queue.enqueue('Feature request', job('a'));
    const b = queue.enqueue('Recipe import', job('b'));
    const c = queue.enqueue('Recipe search', job('c'));
    await flush();

    expect(order).toEqual(['start a']);
    expect(queue.status(a.id)).toMatchObject({ state: 'running', label: 'Feature request' });
    expect(queue.status(b.id)).toEqual({ state: 'queued', label: 'Recipe import', ahead: 1, text: 'Queued behind 1 job' });
    expect(queue.status(c.id)?.text).toBe('Queued behind 2 jobs');
    expect(queue.snapshot()).toEqual({ running: 'Feature request', queued: ['Recipe import', 'Recipe search'] });

    gates.a();
    expect(await a.done).toBe('a');
    await flush();
    expect(queue.status(a.id)).toBeNull();
    expect(queue.status(c.id)?.text).toBe('Queued behind 1 job');
    gates.b();
    await b.done;
    await flush();
    gates.c();
    await c.done;
    expect(order).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('keeps going after a job fails', async () => {
    const queue = new ClaudeQueue();
    const failed = queue.run('bad', () => Promise.reject(new Error('nope')));
    const next = queue.run('good', async () => 'ok');
    await expect(failed).rejects.toThrow('nope');
    expect(await next).toBe('ok');
  });
});
