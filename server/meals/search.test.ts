import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeOption, SearchJob } from '../../shared/mealSearch.ts';
import { createApp } from '../app.ts';
import { CalendarService } from '../calendar/service.ts';
import { type ChildLike, ClaudeError, createClaude, type SpawnFn } from '../claude/index.ts';
import { ClaudeQueue } from '../claude/queue.ts';
import { openDb } from '../db/index.ts';
import { AiError, type AskJson } from '../ai/index.ts';
import { mealRoutes } from './routes.ts';
import { createRecipeSearch, searchPrompt, validateSearchOptions, type RecipeSearch, type SearchOptions } from './search.ts';
import { mealSearchRoutes, searchStatusText } from './searchRoutes.ts';
import { MealStore } from './store.ts';

// No test here launches real Claude or touches the network: Claude is a fake `askJson` or a fake process.

const options: RecipeOption[] = [
  { name: '20-Minute Lemon Chicken', url: 'https://www.example.com/lemon-chicken', why: 'Done in 20 minutes, no mushrooms.' },
  { name: 'Chicken Fajitas', url: 'https://recipes.example.org/fajitas', why: 'Quick sheet-pan chicken.' },
  { name: 'Garlic Butter Chicken', url: 'https://blog.example.net/garlic-butter-chicken', why: 'One pan, 25 minutes.' },
];

describe('validateSearchOptions', () => {
  it('accepts an array of options, or one wrapped in { options }', () => {
    expect(validateSearchOptions(options)).toEqual(options);
    expect(validateSearchOptions({ options })).toEqual(options);
    expect(validateSearchOptions([])).toEqual([]);
  });

  it('trims fields, drops repeated links and keeps at most five', () => {
    const many = Array.from({ length: 7 }, (_, n) => ({ name: ` Recipe ${n} `, url: `https://example.com/r/${n}`, why: ' Fits. ' }));
    const result = validateSearchOptions([many[0], { ...many[0], name: 'Same link' }, ...many.slice(1)]);
    expect(result).toHaveLength(5);
    expect(result[0]).toEqual({ name: 'Recipe 0', url: 'https://example.com/r/0', why: 'Fits.' });
    expect(result.map((o) => o.name)).not.toContain('Same link');
  });

  it('explains what is wrong so Claude can fix it', () => {
    expect(() => validateSearchOptions('nope')).toThrow(/JSON array/);
    expect(() => validateSearchOptions([{ url: 'https://example.com', why: 'x' }])).toThrow('Option 1 has no "name".');
    expect(() => validateSearchOptions([{ name: 'Tacos', url: 'https://example.com' }])).toThrow(/"Tacos".*no "why"/);
    expect(() => validateSearchOptions([{ name: 'Tacos', url: 'example.com/tacos', why: 'x' }])).toThrow(/full "url"/);
    expect(() => validateSearchOptions([{ name: 'Tacos', url: 'javascript:alert(1)', why: 'x' }])).toThrow(/isn't a web page/);
  });
});

describe('createRecipeSearch', () => {
  it('asks with the request and catalogue, lets Claude search the web, and drops recipes already saved', async () => {
    const askJson = vi.fn(async (_prompt: string, validate: (v: unknown) => unknown) =>
      validate([...options, { name: 'tikka  masala', url: 'https://example.com/tikka', why: 'Already have it.' }]),
    );
    const search = createRecipeSearch({ askJson: askJson as unknown as AskJson });
    const result = await search('quick chicken dinner, no mushrooms, under 30 min', { label: 'Recipe search #1', existing: ['Tikka Masala'] });

    expect(result).toEqual(options);
    const [prompt, , askOptions] = askJson.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(prompt).toContain('"quick chicken dinner, no mushrooms, under 30 min"');
    expect(prompt).toContain('- Tikka Masala');
    expect(prompt).toMatch(/schema\.org Recipe/);
    expect(askOptions).toMatchObject({ label: 'Recipe search #1', allowedTools: ['WebSearch', 'WebFetch'] });
  });

  it('says when the catalogue is empty', () => {
    expect(searchPrompt('soup', [])).toContain('no recipes saved yet');
  });

  it('retries once in the same conversation when Claude answers badly', async () => {
    const replies = ['Here are some ideas: lemon chicken!', JSON.stringify(options)];
    const children: { args: string[]; prompt: string }[] = [];
    const spawn: SpawnFn = (_command, args) => {
      const child = Object.assign(new EventEmitter(), { pid: 1, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
      const seen = { args, prompt: '' };
      children.push(seen);
      child.stdin.setEncoding('utf8').on('data', (chunk: string) => (seen.prompt += chunk));
      child.stdin.on('end', () => {
        child.stdout.end(JSON.stringify({ type: 'result', session_id: 'sess-9', is_error: false, result: replies[children.length - 1] }));
        setImmediate(() => child.emit('close', 0));
      });
      return child as unknown as ChildLike;
    };
    const { askClaudeJson } = createClaude({ spawn, bin: 'claude', kill: () => {}, queue: new ClaudeQueue() });

    const result = await createRecipeSearch({ askJson: askClaudeJson })('chicken', { existing: [] });

    expect(result).toEqual(options);
    expect(children).toHaveLength(2);
    expect(children[0].args).toEqual(expect.arrayContaining(['--allowedTools', 'WebSearch,WebFetch']));
    expect(children[1].args).toEqual(expect.arrayContaining(['--resume', 'sess-9']));
    expect(children[1].prompt).toMatch(/isn't valid JSON/);
  });

  it('gives up after a second bad answer', async () => {
    const askJson = (async () => {
      throw new ClaudeError('invalid', "Claude's JSON was rejected twice: Option 1 has no \"name\".");
    }) as AskJson;
    await expect(createRecipeSearch({ askJson })('chicken')).rejects.toMatchObject({ kind: 'invalid' });
  });
});

/** A search the test finishes by hand, to see the `working` state. */
function deferred() {
  let resolve!: (r: RecipeOption[]) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<RecipeOption[]>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

describe('recipe search api', () => {
  let app: ReturnType<typeof createApp>;
  let store: MealStore;
  let search: ReturnType<typeof vi.fn<RecipeSearch>>;
  let queue: { running: string | null; queued: string[] };

  beforeEach(() => {
    const { db } = openDb(':memory:');
    store = new MealStore(db);
    search = vi.fn<RecipeSearch>(async () => options);
    queue = { running: null, queued: [] };
    const routes = () => mealRoutes(store).route('/', mealSearchRoutes(store, search, { queueSnapshot: () => queue }));
    app = createApp({ db, calendar: new CalendarService(db, null), version: { commit: 'abc123', describe: 'deploy-1' }, features: [{ id: 'meals', routes }] });
  });

  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    return { status: res.status, body: (await res.json()) as SearchJob & { error?: string } };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('starts a job, reports its place in the queue, then returns the options', async () => {
    const slow = deferred();
    let searchOptions: SearchOptions = {};
    search.mockImplementation((_query, o) => ((searchOptions = o ?? {}), slow.promise));
    store.create({ name: 'Tikka Masala', ingredients: [], steps: [] });

    queue = { running: 'Feature request 3', queued: ['Recipe import #2 (example.com)', 'Recipe search #1'] };
    const first = await send('POST', '/meals/search', { query: '  quick chicken dinner  ' });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ id: '1', state: 'working', status: 'Waiting for Claude: queued behind 2 jobs', ahead: 2 });
    expect(search).toHaveBeenCalledWith('quick chicken dinner', { label: 'Recipe search #1', existing: ['Tikka Masala'] });
    expect(searchOptions.label).toBe('Recipe search #1');

    queue = { running: 'Recipe search #1', queued: [] };
    expect((await send('GET', '/meals/search/1')).body).toEqual({
      id: '1',
      state: 'working',
      status: 'Claude is searching recipe sites. This can take a minute…',
      ahead: 0,
    });

    slow.resolve(options);
    await settle();
    expect((await send('GET', '/meals/search/1')).body).toEqual({ id: '1', state: 'done', query: 'quick chicken dinner', options });
  });

  it('reports a failure in words the family can use', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    search.mockRejectedValue(new ClaudeError('claude', 'Not logged in · Please run /login'));
    await send('POST', '/meals/search', { query: 'soup' });
    await settle();
    expect((await send('GET', '/meals/search/1')).body).toEqual({
      id: '1',
      state: 'failed',
      error: 'Claude isn’t logged in on the server, so recipe search isn’t available.',
    });
  });

  it('says whether the AI can search, and turns searches down when it cannot', async () => {
    expect((await send('GET', '/meals/search')).body).toEqual({ available: true });

    const local = { name: 'the AI', canSearch: false, queueSnapshot: () => queue };
    const routes = mealSearchRoutes(store, search, { ai: local });
    expect(await (await routes.request('/meals/search')).json()).toEqual({ available: false });
    const res = await routes.request('/meals/search', { method: 'POST', body: JSON.stringify({ query: 'soup' }) });
    expect(res.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });

  it('names another AI in its messages, and says when its key is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    search.mockRejectedValue(new AiError('auth', '401'));
    const routes = mealSearchRoutes(store, search, { ai: { name: 'the AI', canSearch: true, queueSnapshot: () => ({ running: 'Recipe search #1', queued: [] }) } });
    const first = await routes.request('/meals/search', { method: 'POST', body: JSON.stringify({ query: 'soup' }) });
    expect(await first.json()).toMatchObject({ status: 'The AI is searching recipe sites. This can take a minute…' });
    await settle();
    expect(await (await routes.request('/meals/search/1')).json()).toMatchObject({ state: 'failed', error: 'The AI refused the server’s key. Check AI_API_KEY.' });
  });

  it('rejects an empty request and unknown jobs', async () => {
    expect(await send('POST', '/meals/search', { query: '  ' })).toEqual({ status: 400, body: { error: 'Say what kind of recipe to look for.' } });
    expect((await send('GET', '/meals/search/99')).status).toBe(404);
    expect(search).not.toHaveBeenCalled();
  });

  it('words the queue status', () => {
    expect(searchStatusText('Recipe search #4', { running: null, queued: ['Recipe search #4'] })).toBe('Starting Claude…');
    expect(searchStatusText('Recipe search #4', { running: 'x', queued: ['Recipe search #4'] })).toBe('Waiting for Claude: queued behind 1 job');
  });
});
