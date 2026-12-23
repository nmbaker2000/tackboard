// POST /meals/search starts a recipe search and returns its job straight away (Claude's web search
// takes up to a minute); the Catalogue tab polls GET /meals/search/:id for its place in Claude's queue.
import { Hono } from 'hono';
import type { RecipeOption, SearchJob } from '../../shared/mealSearch.ts';
import { claudeQueue, ClaudeError } from '../claude/index.ts';
import { errorHandler } from '../http.ts';
import { queuedText } from '../claude/queue.ts';
import type { RecipeSearch } from './search.ts';
import { MealError, type MealStore } from './store.ts';

const KEEP_FINISHED_MS = 15 * 60_000;
const MAX_QUERY = 300;

type Entry = { job: SearchJob; label: string; done: Promise<void>; finishedAt?: number };

export type SearchJobOptions = {
  /** Claude's queue, to say where a search is waiting. */
  queueSnapshot?: () => { running: string | null; queued: string[] };
};

/** How many jobs are ahead of `label` in Claude's queue (0 when it's running or about to start). */
export function jobsAhead(label: string, queue: { running: string | null; queued: string[] }) {
  if (queue.running === label) return 0;
  const index = queue.queued.indexOf(label);
  return index < 0 ? 0 : index + (queue.running ? 1 : 0);
}

export function searchStatusText(label: string, queue: { running: string | null; queued: string[] }) {
  if (queue.running === label) return 'Claude is searching recipe sites. This can take a minute…';
  const ahead = jobsAhead(label, queue);
  return ahead ? `Waiting for Claude: ${queuedText(ahead).toLowerCase()}` : 'Starting Claude…';
}

function failureText(error: unknown) {
  if (error instanceof ClaudeError) {
    if (error.kind === 'timeout') return 'Claude took too long searching. Try again, maybe with a shorter request.';
    if (error.kind === 'spawn') return 'Claude isn’t available on the server right now.';
    if (/not logged in|\/login/i.test(error.message)) return 'Claude isn’t logged in on the server, so recipe search isn’t available.';
    if (error.kind === 'invalid') return 'Claude’s answer didn’t make sense. Try again.';
  }
  return 'Something went wrong searching for recipes. Try again.';
}

export function mealSearchRoutes(store: MealStore, search: RecipeSearch, { queueSnapshot = () => claudeQueue.snapshot() }: SearchJobOptions = {}) {
  const app = new Hono();
  const jobs = new Map<string, Entry>();
  let nextId = 1;

  const view = (entry: Entry): SearchJob => {
    if (entry.job.state !== 'working') return entry.job;
    const queue = queueSnapshot();
    return { ...entry.job, status: searchStatusText(entry.label, queue), ahead: jobsAhead(entry.label, queue) };
  };

  function start(query: string): Entry {
    const now = Date.now();
    for (const [id, e] of jobs) if (e.finishedAt && now - e.finishedAt > KEEP_FINISHED_MS) jobs.delete(id);
    const id = String(nextId++);
    const label = `Recipe search #${id}`;
    const entry: Entry = { job: { id, state: 'working', status: '', ahead: 0 }, label, done: Promise.resolve() };
    const existing = store.list().map((r) => r.name);
    entry.done = search(query, { label, existing })
      .then(
        (options: RecipeOption[]) => {
          entry.job = { id, state: 'done', query, options };
        },
        (error) => {
          console.error('[meals] recipe search failed:', error);
          entry.job = { id, state: 'failed', error: failureText(error) };
        },
      )
      .finally(() => (entry.finishedAt = Date.now()));
    jobs.set(id, entry);
    return entry;
  }

  app.onError(errorHandler('meals', 'Search request failed'));

  app.post('/meals/search', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { query?: unknown };
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) throw new MealError('Say what kind of recipe to look for.');
    if (query.length > MAX_QUERY) throw new MealError('That’s a long request. Keep it to a sentence or two.');
    return c.json(view(start(query)));
  });

  app.get('/meals/search/:id', (c) => {
    const entry = jobs.get(c.req.param('id'));
    if (!entry) throw new MealError('That search has finished or expired. Try it again.', 404);
    return c.json(view(entry));
  });

  return app;
}
