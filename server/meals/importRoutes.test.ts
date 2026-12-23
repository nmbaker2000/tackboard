import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recipe } from '../../shared/meals.ts';
import type { ImportedRecipe, ImportJob } from '../../shared/mealImport.ts';
import { createApp } from '../app.ts';
import { ClaudeError } from '../claude/index.ts';
import { CalendarService } from '../calendar/service.ts';
import { openDb } from '../db/index.ts';
import { ImportError, type ImportOptions, type RecipeImporter } from './import.ts';
import { mealImportRoutes, statusText } from './importRoutes.ts';
import { mealRoutes } from './routes.ts';
import { MealStore } from './store.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };

const imported: ImportedRecipe = {
  name: 'Tikka Masala',
  servings: 4,
  sourceUrl: 'https://example.com/tikka',
  ingredients: [{ raw: '1 cup plain yogurt', quantity: 237, unit: 'ml', item: 'plain yogurt', category: 'dairy' }],
  steps: ['Cook it.'],
  tags: ['indian'],
  parsedFrom: 'jsonld',
};

/** An import the test finishes by hand, to see the `working` state. */
function deferred() {
  let resolve!: (r: ImportedRecipe) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<ImportedRecipe>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

describe('meal import api', () => {
  let app: ReturnType<typeof createApp>;
  let importer: ReturnType<typeof vi.fn<RecipeImporter>>;
  let queue: { running: string | null; queued: string[] };

  beforeEach(() => {
    const { db } = openDb(':memory:');
    importer = vi.fn<RecipeImporter>(async () => imported);
    queue = { running: null, queued: [] };
    const routes = () => {
      const store = new MealStore(db);
      return mealRoutes(store).route('/', mealImportRoutes(store, importer, { waitMs: 20, queueSnapshot: () => queue }));
    };
    app = createApp({ db, calendar: new CalendarService(db, null), version, features: [{ id: 'meals', routes }] });
  });

  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    return { status: res.status, body: (await res.json()) as ImportJob & { error?: string } };
  };

  it('returns a finished draft straight away and saves nothing', async () => {
    const res = await send('POST', '/meals/import', { url: 'https://example.com/tikka' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: '1', state: 'done', draft: imported });
    expect(importer).toHaveBeenCalledWith('https://example.com/tikka', expect.objectContaining({ label: 'Recipe import #1 (example.com)' }));
    expect((await (await app.request('/api/meals/recipes')).json()) as Recipe[]).toEqual([]);
  });

  it('answers `working` with the queue status for a slow import, then the draft when polled', async () => {
    const slow = deferred();
    let options: ImportOptions = {};
    importer.mockImplementation((_url, o) => ((options = o ?? {}), slow.promise));

    const first = await send('POST', '/meals/import', { url: 'https://www.tiktok.com/@cook/video/1' });
    expect(first.body).toEqual({ id: '1', state: 'working', status: 'Loading the page…' });

    options.onPhase?.('claude');
    queue = { running: 'Feature request 3', queued: ['Something else', options.label!] };
    expect((await send('GET', '/meals/import/1')).body).toEqual({ id: '1', state: 'working', status: 'Waiting for Claude: queued behind 2 jobs' });

    queue = { running: options.label!, queued: [] };
    expect((await send('GET', '/meals/import/1')).body).toMatchObject({ status: 'Claude is reading the recipe. This can take a minute…' });

    slow.resolve({ ...imported, parsedFrom: 'claude', videoUrl: 'https://www.tiktok.com/@cook/video/1' });
    await slow.promise;
    await new Promise((r) => setTimeout(r, 0));
    expect((await send('GET', '/meals/import/1')).body).toMatchObject({ state: 'done', draft: { parsedFrom: 'claude' } });
  });

  it('reports a failed import on the job', async () => {
    importer.mockRejectedValue(new ImportError('No recipe found: just a dog.'));
    expect((await send('POST', '/meals/import', { url: 'https://example.com/dog' })).body).toEqual({ id: '1', state: 'failed', error: 'No recipe found: just a dog.' });
  });

  it('hides crash details from the family', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    importer.mockRejectedValue(new Error('ECONNRESET at socket 12'));
    expect((await send('POST', '/meals/import', { url: 'https://example.com/x' })).body).toEqual({ id: '1', state: 'failed', error: 'Something went wrong importing that link.' });
    quiet.mockRestore();
  });

  it('says when Claude needs logging in on the server', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    importer.mockRejectedValue(new ClaudeError('claude', 'Not logged in · Please run /login'));
    expect((await send('POST', '/meals/import', { url: 'https://www.tiktok.com/@a/video/1' })).body).toMatchObject({ state: 'failed', error: expect.stringContaining('isn’t logged in') });
    quiet.mockRestore();
  });

  it('needs a url, and 404s an unknown job', async () => {
    expect(await send('POST', '/meals/import', {})).toEqual({ status: 400, body: { error: 'Paste a link to a recipe.' } });
    expect((await send('GET', '/meals/import/99')).status).toBe(404);
  });

  it('re-imports a saved recipe from its link, keeping its notes and tags', async () => {
    const created = await app.request('/api/meals/recipes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Old tikka', sourceUrl: 'https://example.com/tikka', notes: 'Kids like it mild.', tags: ['favourite'] }),
    });
    const saved = (await created.json()) as Recipe;

    const res = await send('POST', `/meals/recipes/${saved.id}/reimport`);
    expect(importer).toHaveBeenCalledWith('https://example.com/tikka', expect.anything());
    expect(res.body).toEqual({ id: '1', state: 'done', draft: { ...imported, notes: 'Kids like it mild.', tags: ['favourite', 'indian'] } });
    // Still a draft: the saved recipe is untouched until the sheet saves it.
    expect((await (await app.request(`/api/meals/recipes/${saved.id}`)).json()) as Recipe).toMatchObject({ name: 'Old tikka' });
  });

  it('refuses to re-import a recipe with no link, or one that does not exist', async () => {
    const created = await app.request('/api/meals/recipes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Toast' }) });
    const saved = (await created.json()) as Recipe;
    expect(await send('POST', `/meals/recipes/${saved.id}/reimport`)).toEqual({ status: 400, body: { error: 'This recipe has no link to import from.' } });
    expect((await send('POST', '/meals/recipes/999/reimport')).status).toBe(404);
    expect(importer).not.toHaveBeenCalled();
  });
});

describe('statusText', () => {
  it('describes each phase', () => {
    const idle = { running: null, queued: [] };
    expect(statusText('fetching', 'a', idle)).toBe('Loading the page…');
    expect(statusText('reading', 'a', idle)).toBe('Reading the recipe…');
    expect(statusText('claude', 'a', { running: null, queued: ['a'] })).toBe('Starting Claude…');
    expect(statusText('claude', 'a', { running: 'b', queued: ['a'] })).toBe('Waiting for Claude: queued behind 1 job');
  });
});
