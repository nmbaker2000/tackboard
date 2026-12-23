// Runs Claude Code headless on this PC (`claude -p --output-format json`) with the login
// already on the machine, so there's no API key. Flags are from `claude --help` (2.1.304);
// `--max-turns` works but isn't listed there.
import { spawn as nodeSpawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { rootDir } from '../config.ts';
import { ClaudeQueue } from './queue.ts';

export interface RunOptions {
  prompt: string;
  cwd: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  maxTurns?: number;
  timeoutMs: number;
  /** A sessionId from an earlier run, to continue that conversation. */
  resume?: string;
  /** JSON Schema for structured output; the parsed value comes back as `structured`. */
  jsonSchema?: object;
  /** Shown in the queue status. */
  label?: string;
}

export interface RunResult {
  sessionId: string;
  result: string;
  costUsd: number;
  isError: boolean;
  structured?: unknown;
}

/** The parts of a ChildProcess this module uses, so tests can pass a fake. */
export interface ChildLike {
  pid?: number;
  stdin: Writable | null;
  stdout: Readable | null;
  stderr: Readable | null;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'close', listener: (code: number | null) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
}

export type SpawnFn = (command: string, args: string[], options: { cwd: string }) => ChildLike;

export type ClaudeErrorKind = 'timeout' | 'spawn' | 'output' | 'claude' | 'invalid';

export class ClaudeError extends Error {
  constructor(
    readonly kind: ClaudeErrorKind,
    message: string,
    readonly stderr = '',
  ) {
    super(message);
    this.name = 'ClaudeError';
  }
}

export function buildArgs(options: RunOptions): string[] {
  // The prompt goes in on stdin: no Windows quoting or command-line length limits.
  const args = ['-p', '--output-format', 'json'];
  if (options.allowedTools?.length) args.push('--allowedTools', options.allowedTools.join(','));
  if (options.disallowedTools?.length) args.push('--disallowedTools', options.disallowedTools.join(','));
  if (options.maxTurns !== undefined) args.push('--max-turns', String(options.maxTurns));
  if (options.resume) args.push('--resume', options.resume);
  if (options.jsonSchema) args.push('--json-schema', JSON.stringify(options.jsonSchema));
  return args;
}

/** Reads the single result object `--output-format json` prints. */
export function parseOutput(stdout: string): RunResult | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(stdout.trim());
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || data.type !== 'result') return null;
  return {
    sessionId: typeof data.session_id === 'string' ? data.session_id : '',
    result: typeof data.result === 'string' ? data.result : '',
    costUsd: typeof data.total_cost_usd === 'number' ? data.total_cost_usd : 0,
    isError: data.is_error === true,
    ...(data.structured_output !== undefined && { structured: data.structured_output }),
  };
}

function killTree(child: ChildLike) {
  // Claude starts its own children (Bash tool, dev servers); on Windows only taskkill /T reaches them.
  if (process.platform === 'win32' && child.pid) {
    nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => child.kill());
  } else {
    child.kill('SIGKILL');
  }
}

export interface ClaudeDeps {
  spawn?: SpawnFn;
  kill?: (child: ChildLike) => void;
  /** Path to the CLI; `CLAUDE_BIN`, else `claude` on PATH. */
  bin?: string;
  queue?: ClaudeQueue;
}

export type Validator<T> = (value: unknown) => T;

export interface AskOptions extends Partial<Omit<RunOptions, 'prompt'>> {}

const JSON_ONLY = 'Reply with only the JSON value: no prose and no Markdown code fences.';

/** JSON from a reply, tolerating a ```json fence around it. */
export function extractJson(text: string): unknown {
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return JSON.parse(fenced ? fenced[1] : text);
}

export function createClaude(deps: ClaudeDeps = {}) {
  const spawn: SpawnFn = deps.spawn ?? ((command, args, options) => nodeSpawn(command, args, { ...options, windowsHide: true }));
  const kill = deps.kill ?? killTree;
  const bin = deps.bin ?? process.env.CLAUDE_BIN ?? 'claude';
  const queue = deps.queue ?? new ClaudeQueue();

  function runNow(options: RunOptions): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      let child: ChildLike;
      try {
        child = spawn(bin, buildArgs(options), { cwd: options.cwd });
      } catch (error) {
        reject(new ClaudeError('spawn', `Couldn't start ${bin}: ${(error as Error).message}`));
        return;
      }
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };
      const timer = setTimeout(() => {
        finish(() => reject(new ClaudeError('timeout', `Claude timed out after ${Math.round(options.timeoutMs / 1000)}s`, stderr)));
        kill(child);
      }, options.timeoutMs);

      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      child.on('error', (error) => finish(() => reject(new ClaudeError('spawn', `Couldn't start ${bin}: ${error.message}`, stderr))));
      child.on('close', (code) =>
        finish(() => {
          // An error run exits 1 but still prints its result object, so read stdout first.
          const parsed = parseOutput(stdout);
          if (parsed) resolve(parsed);
          else reject(new ClaudeError('output', `Claude exited with ${code} and no result`, stderr || stdout));
        }),
      );
      child.stdin?.on('error', () => {}); // the process may exit before reading it all
      child.stdin?.end(options.prompt);
    });
  }

  /** Runs Claude once, after any job already in the queue. */
  function runClaude(options: RunOptions): Promise<RunResult> {
    return queue.run(options.label ?? 'Claude', () => runNow(options));
  }

  /**
   * Asks for JSON, parses and validates it, and asks once more (in the same conversation)
   * with the error if that fails. `validate` throws with a message Claude can act on.
   */
  async function askClaudeJson<T>(prompt: string, validate: Validator<T>, options: AskOptions = {}): Promise<T> {
    const base: Omit<RunOptions, 'prompt'> = {
      cwd: rootDir,
      timeoutMs: 120_000,
      maxTurns: 5,
      disallowedTools: ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit'],
      ...options,
    };
    let message = `${prompt}\n\n${JSON_ONLY}`;
    let resume = options.resume;
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const run = await runClaude({ ...base, prompt: message, resume });
      if (run.isError) throw new ClaudeError('claude', run.result || 'Claude reported an error');
      try {
        return validate(run.structured !== undefined ? run.structured : extractJson(run.result));
      } catch (error) {
        lastError = error instanceof SyntaxError ? `It isn't valid JSON (${error.message}).` : (error as Error).message;
        message = `That reply didn't work: ${lastError}\n\nAnswer the original request again. ${JSON_ONLY}`;
        resume = run.sessionId || undefined;
        if (!resume) message = `${prompt}\n\nA previous reply was rejected: ${lastError}\n\n${JSON_ONLY}`;
      }
    }
    throw new ClaudeError('invalid', `Claude's JSON was rejected twice: ${lastError}`);
  }

  return { runClaude, askClaudeJson, queue };
}

const shared = createClaude();

/** The app-wide helpers, sharing one queue. */
export const { runClaude, askClaudeJson, queue: claudeQueue } = shared;
