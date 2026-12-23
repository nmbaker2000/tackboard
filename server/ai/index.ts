// The AI that recipes and grocery deals ask: Claude Code unless the AI_ settings name another one (docs/ai.md).
// Features use `ai` from here, never server/claude directly. The exception is
// anything that lets an AI edit files or run commands: its limits are written for Claude Code (`runClaude`).
import '../config.ts'; // loads data/.env first
import { askClaudeJson, claudeQueue, type AskOptions, type Validator } from '../claude/index.ts';
import { AiError } from './error.ts';
import { createOpenAi, type OpenAiDeps } from './openai.ts';

export { AiError } from './error.ts';

export type AskJson = <T>(prompt: string, validate: Validator<T>, options?: AskOptions) => Promise<T>;

export type Ai = {
  /** For the middle of a sentence: "Claude" or "the AI". */
  name: string;
  /** For the server log. */
  description: string;
  /** Can find things on the web (`allowedTools: ['WebSearch']`). */
  canSearch: boolean;
  /** Can open a link it's given (`allowedTools: ['WebFetch']`). Without it, put the page's text in the prompt. */
  canOpenPages: boolean;
  askJson: AskJson;
  queueSnapshot: () => { running: string | null; queued: string[] };
};

export const claudeAi: Ai = {
  name: 'Claude',
  description: 'Claude Code',
  canSearch: true,
  canOpenPages: true,
  askJson: askClaudeJson,
  queueSnapshot: () => claudeQueue.snapshot(),
};

/** A service whose own web search we know how to ask for. */
function knownSearchTool(host: string) {
  if (host === 'api.openai.com') return 'web_search';
  if (host === 'openrouter.ai') return 'openrouter:web_search';
  return undefined;
}

/** The AI the settings describe. A half-finished setup fails when asked, rather than quietly using Claude instead. */
export function createAi(env: Record<string, string | undefined>, deps: OpenAiDeps = {}): Ai {
  const setting = (name: string) => env[name]?.trim() || undefined;
  const address = setting('AI_BASE_URL');
  const model = setting('AI_MODEL');
  const apiKey = setting('AI_API_KEY');
  const search = setting('AI_WEB_SEARCH');
  if (!address && !model && !apiKey && !search) return claudeAi;

  const other = { name: 'the AI', canOpenPages: false };
  const broken = (problem: string): Ai => ({
    ...other,
    description: `not set up: ${problem}`,
    canSearch: true, // so recipe search stays in sight and says what's wrong
    askJson: async () => {
      throw new AiError('setup', problem);
    },
    queueSnapshot: () => ({ running: null, queued: [] }),
  });

  if (!address) return broken('AI_BASE_URL is missing');
  if (!model) return broken('AI_MODEL is missing');
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !/^https?:$/.test(url.protocol)) return broken('AI_BASE_URL must start with http:// or https://');

  const searchTool = search?.toLowerCase() === 'off' ? undefined : (search ?? knownSearchTool(url.hostname));
  const { askJson, queue } = createOpenAi({ baseUrl: address.replace(/\/+$/, ''), model, apiKey, searchTool }, deps);
  return {
    ...other,
    description: `${model} at ${url.host}, ${searchTool ? 'with' : 'without'} web search`,
    canSearch: Boolean(searchTool),
    askJson,
    queueSnapshot: () => queue.snapshot(),
  };
}

export const ai = createAi(process.env);

/** `name` at the start of a sentence. */
export const capitalised = (name: string) => name[0].toUpperCase() + name.slice(1);

/** What to tell the family about a failure that isn't about their request. Null when it might be. */
export function unavailableText(error: AiError, { name }: Pick<Ai, 'name'>): string | null {
  if (error.kind === 'spawn') return `${capitalised(name)} isn’t available on the server right now.`;
  if (error.kind === 'setup') return `${capitalised(name)} isn’t fully set up on the server.`;
  if (error.kind === 'auth') return `${capitalised(name)} refused the server’s key. Check AI_API_KEY.`;
  if (error.kind === 'service') return `${capitalised(name)} refused the request. The server’s log says why.`;
  return null;
}
