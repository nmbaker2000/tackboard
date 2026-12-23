// Any AI with an OpenAI-style API: OpenAI, OpenRouter, or a local model in Ollama, LM Studio or llama.cpp.
// Ordinary questions use /chat/completions, which they all have. Web search needs /responses and a
// search tool the service runs itself, so it's only on where there is one. See docs/ai.md.
import type { AskOptions, Validator } from '../claude/index.ts';
import { ClaudeQueue } from '../claude/queue.ts';
import { AiError } from './error.ts';

export type OpenAiSettings = {
  /** Up to and including the version, without a slash at the end: `https://api.openai.com/v1`. */
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** The `type` of the service's own web search tool. Absent: it can't search. */
  searchTool?: string;
};

export type OpenAiDeps = { fetch?: typeof fetch; queue?: ClaudeQueue };

const JSON_ONLY = 'Reply with only the JSON value: no prose and no Markdown code fences.';
// Callers' limits are set for Claude. A local model can need minutes just to load, so it gets longer.
// Node's fetch gives up on its own at 300 seconds, with a less helpful error.
const MIN_TIMEOUT_MS = 280_000;

/** JSON from a reply that may have reasoning, prose or a code fence around it, as smaller models tend to add. */
export function findJson(reply: string): unknown {
  const text = reply.replace(/^[\s\S]*<\/think>/i, '').trim();
  const candidates = [text, /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1]];
  const start = text.search(/[[{]/);
  if (start >= 0) candidates.push(text.slice(start, text.lastIndexOf(text[start] === '[' ? ']' : '}') + 1));
  let first: unknown;
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch (error) {
      first ??= error;
    }
  }
  throw first ?? new SyntaxError('the reply is empty');
}

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);

function chatText(body: Record<string, unknown>) {
  const [choice] = list(body.choices);
  if (choice?.finish_reason === 'length') throw new AiError('output', 'The reply was cut off: the model ran out of context');
  const message = isObj(choice?.message) ? choice.message : {};
  return typeof message.content === 'string' ? message.content : '';
}

function responsesText(body: Record<string, unknown>) {
  if (body.status === 'incomplete' || body.status === 'failed') throw new AiError('output', `The reply was ${body.status}: ${JSON.stringify(body.error ?? body.incomplete_details ?? null)}`);
  return list(body.output)
    .filter((item) => item.type === 'message')
    .flatMap((item) => list(item.content))
    .map((part) => (part.type === 'output_text' && typeof part.text === 'string' ? part.text : ''))
    .join('');
}

export function createOpenAi(settings: OpenAiSettings, deps: OpenAiDeps = {}) {
  const send = deps.fetch ?? fetch;
  const queue = deps.queue ?? new ClaudeQueue();

  async function request(prompt: string, search: boolean, timeoutMs: number): Promise<string> {
    const { baseUrl, model, apiKey, searchTool } = settings;
    const url = `${baseUrl}/${search ? 'responses' : 'chat/completions'}`;
    const payload = search
      ? // OpenAI's tool can be made compulsory, so the model never answers with links from memory.
        { model, input: prompt, tools: [{ type: searchTool }], ...(searchTool === 'web_search' && { tool_choice: 'required' }) }
      : { model, messages: [{ role: 'user', content: prompt }], stream: false };
    let status: number;
    let text: string;
    try {
      const res = await send(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      text = await res.text();
    } catch (error) {
      const { name, message, cause } = error as Error;
      if (name === 'TimeoutError') throw new AiError('timeout', `${url} took longer than ${Math.round(timeoutMs / 1000)}s`);
      throw new AiError('spawn', `Couldn't reach ${url}: ${cause instanceof Error ? cause.message || message : message}`);
    }
    if (status < 200 || status >= 300) {
      throw new AiError(status === 401 || status === 403 ? 'auth' : 'service', `${url} answered ${status}: ${text.slice(0, 500)}`);
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      /* reported below */
    }
    if (!isObj(body)) throw new AiError('output', `${url} didn't answer with JSON. Is AI_BASE_URL right?`);
    return search ? responsesText(body) : chatText(body);
  }

  /** Same contract as `askClaudeJson`: validates the answer, and asks once more with the error if it's no good. */
  async function askJson<T>(prompt: string, validate: Validator<T>, options: AskOptions = {}): Promise<T> {
    const search = options.allowedTools?.includes('WebSearch') ?? false;
    if (search && !settings.searchTool) throw new AiError('setup', 'This AI can’t search the web (AI_WEB_SEARCH)');
    const timeoutMs = Math.max(options.timeoutMs ?? 0, MIN_TIMEOUT_MS);
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      // Each request stands alone: not every service keeps conversations.
      const message = lastError ? `${prompt}\n\nA previous reply was rejected: ${lastError}\n\n${JSON_ONLY}` : `${prompt}\n\n${JSON_ONLY}`;
      const reply = await queue.run(options.label ?? 'AI', () => request(message, search, timeoutMs));
      try {
        return validate(findJson(reply));
      } catch (error) {
        lastError = error instanceof SyntaxError ? `It isn't valid JSON (${error.message}).` : (error as Error).message;
      }
    }
    throw new AiError('invalid', `The AI's JSON was rejected twice: ${lastError}`);
  }

  return { askJson, queue };
}
