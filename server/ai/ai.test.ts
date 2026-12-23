import { describe, expect, it, vi } from 'vitest';
import { claudeAi, createAi, unavailableText } from './index.ts';
import { findJson } from './openai.ts';

// A stand-in for the service. No test here calls a real AI.
type Reply = { status?: number; body: unknown } | Error;
function fakeService(...replies: Reply[]) {
  const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    const reply = replies.shift();
    if (!reply) throw new Error('not expected to be called');
    if (reply instanceof Error) throw reply;
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, sent };
}
const chat = (content: string, finish_reason = 'stop'): Reply => ({ body: { choices: [{ message: { role: 'assistant', content }, finish_reason }] } });

const LOCAL = { AI_BASE_URL: 'http://localhost:11434/v1/', AI_MODEL: 'qwen3' };
const OPENAI = { AI_BASE_URL: 'https://api.openai.com/v1', AI_MODEL: 'some-model', AI_API_KEY: 'sk-test' };

const validateMeal = (value: unknown) => {
  const meal = value as { name?: unknown };
  if (typeof meal?.name !== 'string') throw new Error('"name" must be a string');
  return meal as { name: string };
};

describe('choosing the AI', () => {
  it('is Claude unless something else is set', () => {
    expect(createAi({})).toBe(claudeAi);
    expect(createAi({ AI_BASE_URL: '', AI_MODEL: ' ' })).toBe(claudeAi);
  });

  it('searches the web only where the service has its own search', () => {
    expect(createAi(LOCAL)).toMatchObject({ name: 'the AI', canSearch: false, canOpenPages: false });
    expect(createAi(OPENAI).canSearch).toBe(true);
    expect(createAi({ ...OPENAI, AI_WEB_SEARCH: 'off' }).canSearch).toBe(false);
    expect(createAi({ ...LOCAL, AI_WEB_SEARCH: 'web_search' }).canSearch).toBe(true);
  });

  it.each([
    [{ AI_MODEL: 'x' }, 'AI_BASE_URL is missing'],
    [{ AI_API_KEY: 'sk-test' }, 'AI_BASE_URL is missing'],
    [{ AI_BASE_URL: 'http://localhost:11434/v1' }, 'AI_MODEL is missing'],
    [{ AI_BASE_URL: 'localhost:11434', AI_MODEL: 'x' }, 'AI_BASE_URL must start with'],
  ])('fails on a half-finished setup instead of using Claude: %j', async (env, message) => {
    await expect(createAi(env).askJson('x', validateMeal)).rejects.toMatchObject({ kind: 'setup', message: expect.stringContaining(message) });
  });

  it('never puts the key in its description', () => {
    expect(createAi(OPENAI).description).toBe('some-model at api.openai.com, with web search');
  });
});

describe('asking', () => {
  it('sends a chat request, without a key when there is none', async () => {
    const { fetch, sent } = fakeService(chat('{"name":"Tacos"}'));
    expect(await createAi(LOCAL, { fetch }).askJson('A dinner idea', validateMeal)).toEqual({ name: 'Tacos' });
    expect(sent[0].url).toBe('http://localhost:11434/v1/chat/completions');
    expect(sent[0].headers).not.toHaveProperty('authorization');
    expect(sent[0].body).toMatchObject({ model: 'qwen3', messages: [{ role: 'user', content: expect.stringMatching(/^A dinner idea\n\nReply with only/) }] });
  });

  it('asks once more with the reason when the answer is no good, then gives up', async () => {
    const good = fakeService(chat('{"name":42}'), chat('{"name":"Tacos"}'));
    expect(await createAi(LOCAL, good).askJson('A dinner idea', validateMeal)).toEqual({ name: 'Tacos' });
    expect(good.sent[1].body.messages[0].content).toMatch(/^A dinner idea[\s\S]*"name" must be a string/);

    const bad = fakeService(chat('Tacos!'), chat(''));
    await expect(createAi(LOCAL, bad).askJson('A dinner idea', validateMeal)).rejects.toMatchObject({ kind: 'invalid' });
    expect(bad.sent).toHaveLength(2);
  });

  it('uses the service’s search tool when the question needs the web', async () => {
    const answer: Reply = {
      body: { status: 'completed', output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text: '{"name":"Tacos"}', annotations: [] }] }] },
    };
    const { fetch, sent } = fakeService(answer);
    expect(await createAi(OPENAI, { fetch }).askJson('Find tacos', validateMeal, { allowedTools: ['WebSearch', 'WebFetch'] })).toEqual({ name: 'Tacos' });
    expect(sent[0].url).toBe('https://api.openai.com/v1/responses');
    expect(sent[0].headers.authorization).toBe('Bearer sk-test');
    expect(sent[0].body).toMatchObject({ model: 'some-model', tools: [{ type: 'web_search' }], tool_choice: 'required' });
  });

  it('does not ask an AI without search to search', async () => {
    const { fetch, sent } = fakeService();
    await expect(createAi(LOCAL, { fetch }).askJson('Find tacos', validateMeal, { allowedTools: ['WebSearch'] })).rejects.toMatchObject({ kind: 'setup' });
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['auth', { status: 401, body: { error: { message: 'bad key' } } }],
    ['service', { status: 404, body: { error: { message: 'model not found' } } }],
    ['output', { body: '<html>Not an API</html>' }],
    ['output', chat('{"name":"Ta', 'length')],
    ['spawn', new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })],
    ['timeout', new DOMException('timed out', 'TimeoutError')],
  ] as [string, Reply][])('reports a failure as %s, without trying again', async (kind, reply) => {
    const { fetch, sent } = fakeService(reply);
    await expect(createAi(LOCAL, { fetch }).askJson('x', validateMeal)).rejects.toMatchObject({ kind });
    expect(sent).toHaveLength(1);
  });

  it('has a sentence for the family when the AI itself is the problem', async () => {
    const { fetch } = fakeService({ status: 404, body: 'model not found' });
    const ai = createAi(LOCAL, { fetch });
    const error = await ai.askJson('x', validateMeal).catch((e) => e);
    expect(error.message).toContain('model not found');
    expect(unavailableText(error, ai)).toBe('The AI refused the request. The server’s log says why.');
  });
});

describe('findJson', () => {
  it.each([
    ['plain', ' [1, 2] '],
    ['fenced', '```json\n[1, 2]\n```'],
    ['fenced with prose', 'Here you go:\n```\n[1, 2]\n```\nEnjoy!'],
    ['prose', 'Sure! [1, 2] Hope that helps.'],
    ['after reasoning', '<think>Maybe [3]? No.</think>\n[1, 2]'],
  ])('finds it: %s', (_name, reply) => {
    expect(findJson(reply)).toEqual([1, 2]);
  });

  it('throws a SyntaxError when there is none', () => {
    expect(() => findJson('Tacos')).toThrow(SyntaxError);
    expect(() => findJson('')).toThrow(SyntaxError);
  });
});
