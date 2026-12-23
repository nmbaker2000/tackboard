// POST /meals/import and /meals/recipes/:id/reimport start an import and return its job. A JSON-LD
// page usually finishes within the first wait, so the job comes back done; an AI import comes
// back `working`, and the sheet polls GET /meals/import/:id for its place in the AI's queue.
import { Hono } from 'hono';
import type { ImportedRecipe, ImportJob } from '../../shared/mealImport.ts';
import { ai as defaultAi, AiError, capitalised, unavailableText, type Ai } from '../ai/index.ts';
import { errorHandler, idParam } from '../http.ts';
import { queuedText } from '../claude/queue.ts';
import { ImportError, mergeReimport, type ImportPhase, type RecipeImporter } from './import.ts';
import { MealError, type MealStore } from './store.ts';

const KEEP_FINISHED_MS = 15 * 60_000;

type Entry = { job: ImportJob; phase: ImportPhase; label: string; done: Promise<void>; finishedAt?: number };

export type ImportJobOptions = {
  /** How long a POST waits for the import before answering `working`. */
  waitMs?: number;
  ai?: Pick<Ai, 'name' | 'canSearch' | 'queueSnapshot'>;
  /** The AI's queue, to say where an import is waiting. */
  queueSnapshot?: () => { running: string | null; queued: string[] };
};

/** The waiting state's words for where an import is. */
export function statusText(phase: ImportPhase, label: string, queue: { running: string | null; queued: string[] }, name = 'Claude') {
  if (phase === 'fetching') return 'Loading the page…';
  if (phase === 'reading') return 'Reading the recipe…';
  if (queue.running === label) return `${capitalised(name)} is reading the recipe. This can take a minute…`;
  const index = queue.queued.indexOf(label);
  const ahead = index + (queue.running ? 1 : 0);
  if (index < 0 || ahead === 0) return `Starting ${name}…`;
  return `Waiting for ${name}: ${queuedText(ahead).toLowerCase()}`;
}

function failureText(error: unknown, ai: Pick<Ai, 'name'>) {
  if (error instanceof ImportError || error instanceof MealError) return error.message;
  if (error instanceof AiError) {
    if (error.kind === 'timeout') return `${capitalised(ai.name)} took too long reading that page. Try again, or add it by hand.`;
    const unavailable = unavailableText(error, ai);
    if (unavailable) return unavailable;
    if (/not logged in|\/login/i.test(error.message)) return 'Claude isn’t logged in on the server, so only recipe pages with built-in recipe data can be imported.';
    return `${capitalised(ai.name)} couldn’t make a recipe from that page. Try again, or add it by hand.`;
  }
  return 'Something went wrong importing that link.';
}

export function mealImportRoutes(store: MealStore, importRecipe: RecipeImporter, { waitMs = 4000, ai = defaultAi, queueSnapshot = ai.queueSnapshot }: ImportJobOptions = {}) {
  const app = new Hono();
  const jobs = new Map<string, Entry>();
  let nextId = 1;

  const view = (entry: Entry): ImportJob =>
    entry.job.state === 'working' ? { ...entry.job, status: statusText(entry.phase, entry.label, queueSnapshot(), ai.name) } : entry.job;

  function start(url: string, run: (label: string, onPhase: (p: ImportPhase) => void) => Promise<ImportedRecipe>): Entry {
    const now = Date.now();
    for (const [id, e] of jobs) if (e.finishedAt && now - e.finishedAt > KEEP_FINISHED_MS) jobs.delete(id);
    const id = String(nextId++);
    let host = 'link';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      /* checked by the importer */
    }
    const label = `Recipe import #${id} (${host})`;
    const entry: Entry = { job: { id, state: 'working', status: '' }, phase: 'fetching', label, done: Promise.resolve() };
    entry.done = run(label, (phase) => (entry.phase = phase)).then(
      (draft) => {
        entry.job = { id, state: 'done', draft };
      },
      (error) => {
        if (!(error instanceof ImportError)) console.error('[meals] import failed:', error);
        entry.job = { id, state: 'failed', error: failureText(error, ai) };
      },
    ).finally(() => (entry.finishedAt = Date.now()));
    jobs.set(id, entry);
    return entry;
  }

  /** The job once it finishes or `waitMs` passes, whichever comes first. */
  async function answer(entry: Entry) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([entry.done, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    clearTimeout(timer);
    return view(entry);
  }

  app.onError(errorHandler('meals', 'Import request failed'));

  app.post('/meals/import', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { url?: unknown };
    if (typeof body.url !== 'string' || !body.url.trim()) throw new MealError('Paste a link to a recipe.');
    const url = body.url.trim();
    return c.json(await answer(start(url, (label, onPhase) => importRecipe(url, { label, onPhase }))));
  });

  app.get('/meals/import/:id', (c) => {
    const entry = jobs.get(c.req.param('id'));
    if (!entry) throw new MealError('That import has finished or expired. Try it again.', 404);
    return c.json(view(entry));
  });

  app.post('/meals/recipes/:id/reimport', async (c) => {
    const id = idParam(c.req.param('id'), 'Unknown recipe.');
    const saved = store.get(id);
    const url = saved.sourceUrl ?? saved.videoUrl;
    if (!url) throw new MealError('This recipe has no link to import from.');
    return c.json(await answer(start(url, async (label, onPhase) => mergeReimport(saved, await importRecipe(url, { label, onPhase })))));
  });

  return app;
}
