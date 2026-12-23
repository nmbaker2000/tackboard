import { beforeEach, describe, expect, it } from 'vitest';
import type { Recipe } from '../../shared/meals.ts';
import type { ShoppingExtra, ShoppingListResponse } from '../../shared/shopping.ts';
import { createApp } from '../app.ts';
import { CalendarService } from '../calendar/service.ts';
import { openDb } from '../db/index.ts';
import { serverFeatures } from '../features.ts';
import { mealRoutes } from './routes.ts';
import { shoppingRoutes } from './shoppingRoutes.ts';
import { ShoppingStore } from './shoppingStore.ts';
import { MealStore } from './store.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };

const tacos = {
  name: 'Tacos',
  servings: 4,
  ingredients: [
    { raw: '1 lb ground beef', quantity: 453.592, unit: 'g', item: 'ground beef', category: 'meat' },
    { raw: '1 yellow onion, diced', quantity: 1, unit: 'count', item: 'yellow onion', category: 'produce' },
    { raw: '1 cup shredded cheddar', quantity: 236.588, unit: 'ml', item: 'cheddar', category: 'dairy' },
    { raw: '8 taco shells', quantity: 8, item: 'taco shell', category: 'bakery' },
  ],
  steps: [],
};

const chili = {
  name: 'Chili',
  ingredients: [
    { raw: '8 oz ground beef', quantity: 226.796, unit: 'g', item: 'ground beef', category: 'meat' },
    { raw: '2 onions', quantity: 2, unit: 'count', item: 'yellow onion', category: 'produce' },
    { raw: '1 can tomatoes', quantity: 1, unit: 'can', item: 'tomato', category: 'pantry' },
    { raw: '2 cups chopped tomatoes', quantity: 473.176, unit: 'ml', item: 'tomato', category: 'pantry' },
    { raw: 'salt to taste', item: 'salt', category: 'pantry' },
  ],
  steps: [],
};

describe('shopping api', () => {
  let app: ReturnType<typeof createApp>;
  let tacosId: number;
  let chiliId: number;

  beforeEach(async () => {
    const { db } = openDb(':memory:');
    // The clock says Wednesday 2026-10-21, so this week starts Monday 2026-10-19.
    const meals = { id: 'meals', routes: () => mealRoutes(new MealStore(db)).route('/', shoppingRoutes(new ShoppingStore(db), () => new Date(2026, 9, 21, 18))) };
    const features = [...serverFeatures.filter((f) => f.id !== 'meals'), meals];
    app = createApp({ db, calendar: new CalendarService(db, null), version, features });
    tacosId = ((await (await send('POST', '/meals/recipes', tacos)).json()) as Recipe).id;
    chiliId = ((await (await send('POST', '/meals/recipes', chili)).json()) as Recipe).id;
    await send('PUT', '/meals/plan/2026-10-19', { recipeId: tacosId });
    await send('PUT', '/meals/plan/2026-10-22', { recipeId: chiliId });
    await send('PUT', '/meals/plan/2026-10-23', { freeText: 'leftovers' });
    await send('PUT', '/meals/plan/2026-10-26', { recipeId: chiliId }); // next week
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

  const list = async (start = '2026-10-19', days = 7) => {
    const res = await send('GET', `/meals/shopping?start=${start}&days=${days}`);
    expect(res.status).toBe(200);
    return (await res.json()) as ShoppingListResponse;
  };
  const texts = (l: ShoppingListResponse) => l.groups.flatMap((g) => g.lines.map((x) => x.text));
  const exported = async (query = '?start=2026-10-19') => (await send('GET', `/meals/shopping/export.txt${query}`)).text();

  it("merges the week's planned dinners into one list grouped by category", async () => {
    const l = await list();
    expect(l.start).toBe('2026-10-19');
    expect(l.days).toBe(7);
    expect(l.servings).toBeNull();
    expect(l.groups.map((g) => g.category)).toEqual(['produce', 'bakery', 'pantry', 'meat', 'dairy']);
    expect(texts(l)).toEqual(['3 yellow onions', '8 taco shells', 'salt', '1 can + 2 cups tomato', '1½ lb ground beef', '1 cup cheddar']);
    const beef = l.groups[3].lines[0];
    expect(beef.key).toBe('ground beef');
    expect(beef.checked).toBe(false);
    expect(beef.have).toBe(false);
    expect(beef.staple).toBe(false);
    expect(beef.sources).toEqual([
      { date: '2026-10-19', recipeId: tacosId, recipeName: 'Tacos' },
      { date: '2026-10-22', recipeId: chiliId, recipeName: 'Chili' },
    ]);
    expect(l.extras).toEqual([]);
  });

  it('covers any run of days, and defaults to the current trip', async () => {
    const res = await send('GET', '/meals/shopping');
    expect(((await res.json()) as ShoppingListResponse).start).toBe('2026-10-19');
    expect(texts(await list('2026-10-26'))).toEqual(['2 yellow onions', 'salt', '1 can + 2 cups tomato', '8 oz ground beef']);
    expect(texts(await list('2026-11-02'))).toEqual([]);
    // Thursday for 11 days takes in Chili twice and leaves out Monday's Tacos.
    const l = await list('2026-10-22', 11);
    expect(l.days).toBe(11);
    expect(texts(l)).toEqual(['4 yellow onions', 'salt', '2 cans + 4 cups tomato', '1 lb ground beef']);
  });

  it('rejects a bad start or length', async () => {
    const res = await send('GET', '/meals/shopping?start=next');
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/start/);
    expect((await send('GET', '/meals/shopping?start=2026-10-19&days=0')).status).toBe(400);
    expect((await send('GET', '/meals/shopping?start=2026-10-19&days=32')).status).toBe(400);
  });

  it('saves a trip, rolls it on when it ends, and moves the list with it', async () => {
    const trip = async () => (await (await send('GET', '/meals/trip')).json()) as { start: string; days: number };
    expect(await trip()).toEqual({ start: '2026-10-19', days: 7 });

    // Ticks and extras on this week's list follow it to the new dates.
    await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'salt', checked: true });
    await send('PUT', '/meals/shopping/have', { start: '2026-10-19', key: 'cheddar', have: true });
    await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Coffee' });
    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'ground beef', text: '2 lb ground beef' });

    const res = await send('PUT', '/meals/trip', { start: '2026-10-15', days: 10 });
    expect(await res.json()).toEqual({ start: '2026-10-15', days: 10 });
    expect(await trip()).toEqual({ start: '2026-10-15', days: 10 });
    const l = (await (await send('GET', '/meals/shopping')).json()) as ShoppingListResponse;
    expect(l.start).toBe('2026-10-15');
    expect(l.days).toBe(10);
    expect(l.extras.map((e) => e.text)).toEqual(['Coffee']);
    const lines = l.groups.flatMap((g) => g.lines);
    expect(lines.filter((x) => x.checked).map((x) => x.key)).toEqual(['salt']);
    expect(lines.filter((x) => x.have).map((x) => x.key)).toEqual(['cheddar']);
    expect(lines.filter((x) => x.custom).map((x) => x.custom)).toEqual(['2 lb ground beef']);
    expect((await list()).extras).toEqual([]);

    // A trip that has ended rolls on: Oct 5 + 10 days ends Oct 14, so today (Oct 21) is in the Oct 15 one.
    await send('PUT', '/meals/trip', { start: '2026-10-05', days: 10 });
    expect(await trip()).toEqual({ start: '2026-10-15', days: 10 });
    await send('PUT', '/meals/trip', { start: '2026-09-01', days: 7 });
    expect(await trip()).toEqual({ start: '2026-10-20', days: 7 });

    expect((await send('PUT', '/meals/trip', { start: '2026-10-19', days: 40 })).status).toBe(400);
    expect((await send('PUT', '/meals/trip', { start: 'soon', days: 7 })).status).toBe(400);
  });

  it('takes lines the house already has off the list and the export', async () => {
    expect((await send('PUT', '/meals/shopping/have', { start: '2026-10-19', key: 'Salt', have: true })).status).toBe(204);
    expect((await list()).groups.flatMap((g) => g.lines).filter((x) => x.have).map((x) => x.key)).toEqual(['salt']);
    expect(await exported()).not.toMatch(/salt/);
    // Only this trip's list.
    expect((await list('2026-10-26')).groups.flatMap((g) => g.lines).some((x) => x.have)).toBe(false);

    await send('PUT', '/meals/shopping/have', { start: '2026-10-19', key: 'salt', have: false });
    expect(await exported()).toMatch(/salt/);
    expect((await send('PUT', '/meals/shopping/have', { start: '2026-10-19', key: 'salt', have: 'yes' })).status).toBe(400);
  });

  it('rewords and removes lines for one trip, in the list and the export', async () => {
    const salt = async (start?: string) => (await list(start)).groups.flatMap((g) => g.lines).find((x) => x.key === 'salt')!;
    expect(await salt()).toMatchObject({ custom: null, removed: false });

    expect((await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'Salt', text: '  Sea   salt flakes ' })).status).toBe(204);
    expect(await salt()).toMatchObject({ custom: 'Sea salt flakes', removed: false });
    expect(await exported()).toMatch(/^Sea salt flakes$/m);
    expect((await salt('2026-10-26')).custom).toBeNull();

    // Removing keeps the wording, so putting it back brings it back as it was.
    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'salt', removed: true });
    expect(await salt()).toMatchObject({ custom: 'Sea salt flakes', removed: true });
    expect(await exported()).not.toMatch(/salt/i);
    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'salt', removed: false });
    expect(await exported()).toMatch(/Sea salt flakes/);

    // An empty wording goes back to the recipe's.
    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'salt', text: '' });
    expect(await salt()).toMatchObject({ custom: null, removed: false });

    expect((await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'salt', removed: 'yes' })).status).toBe(400);
    expect((await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'salt', text: 'x'.repeat(200) })).status).toBe(400);
  });

  it('renames extras', async () => {
    const added = (await (await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Cofee' })).json()) as { id: number };
    const res = await send('PUT', `/meals/shopping/extras/${added.id}`, { text: 'Coffee beans' });
    expect(await res.json()).toMatchObject({ id: added.id, text: 'Coffee beans', checked: false });
    expect((await send('PUT', `/meals/shopping/extras/${added.id}`, { text: '  ' })).status).toBe(400);
    expect((await send('PUT', `/meals/shopping/extras/${added.id}`, {})).status).toBe(400);
  });

  it('ticks lines on and off per week, under the item key', async () => {
    expect((await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'ground beef', checked: true })).status).toBe(204);
    await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'ground beef', checked: true }); // twice is fine
    let l = await list();
    expect(l.groups.flatMap((g) => g.lines).filter((x) => x.checked).map((x) => x.key)).toEqual(['ground beef']);
    // Another week isn't ticked.
    expect((await list('2026-10-26')).groups.flatMap((g) => g.lines).some((x) => x.checked)).toBe(false);

    await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'ground beef', checked: false });
    l = await list();
    expect(l.groups.flatMap((g) => g.lines).some((x) => x.checked)).toBe(false);

    expect((await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: '', checked: true })).status).toBe(400);
    expect((await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'salt', checked: 'yes' })).status).toBe(400);
  });

  it('adds, ticks and removes extras', async () => {
    const res = await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: '  Paper   towels ' });
    expect(res.status).toBe(201);
    const towels = (await res.json()) as ShoppingExtra;
    expect(towels).toEqual({ id: towels.id, text: 'Paper towels', checked: false, category: 'other' });
    await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Coffee' });
    expect((await list()).extras.map((e) => e.text)).toEqual(['Paper towels', 'Coffee']);
    expect((await list('2026-10-26')).extras).toEqual([]);

    const ticked = await send('PUT', `/meals/shopping/extras/${towels.id}`, { checked: true });
    expect(((await ticked.json()) as ShoppingExtra).checked).toBe(true);

    expect((await send('DELETE', `/meals/shopping/extras/${towels.id}`)).status).toBe(204);
    expect((await list()).extras.map((e) => e.text)).toEqual(['Coffee']);

    expect((await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: '   ' })).status).toBe(400);
    expect((await send('PUT', `/meals/shopping/extras/${towels.id}`, { checked: true })).status).toBe(404);
    expect((await send('DELETE', '/meals/shopping/extras/abc')).status).toBe(404);
  });

  it('takes extras with no dinners planned, on the current trip when no start is given', async () => {
    expect(texts(await list('2026-11-02'))).toEqual([]);
    await send('POST', '/meals/shopping/extras', { start: '2026-11-02', text: 'Coffee' });
    expect((await list('2026-11-02')).extras.map((e) => e.text)).toEqual(['Coffee']);
    expect(await exported('?start=2026-11-02')).toBe('Coffee\n');

    expect((await send('POST', '/meals/shopping/extras', { text: 'Milk' })).status).toBe(201);
    expect((await list()).extras.map((e) => e.text)).toEqual(['Milk']);
  });

  it('files extras and lines under the aisle the family picks', async () => {
    const towels = (await (await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Paper towels' })).json()) as ShoppingExtra;
    expect(towels.category).toBe('other');
    const bread = (await (await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Sourdough', category: 'bakery' })).json()) as ShoppingExtra;
    expect(bread.category).toBe('bakery');
    expect((await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Gum', category: 'candy' })).status).toBe(400);

    const moved = await send('PUT', `/meals/shopping/extras/${towels.id}`, { category: 'pantry' });
    expect(((await moved.json()) as ShoppingExtra).category).toBe('pantry');

    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'cheddar', category: 'frozen' });
    let l = await list();
    expect(l.groups.map((g) => g.category)).toEqual(['produce', 'bakery', 'pantry', 'meat', 'frozen']);
    expect(l.groups.find((g) => g.category === 'frozen')!.lines.map((x) => x.key)).toEqual(['cheddar']);
    expect(await exported()).toBe(['3 yellow onions', '8 taco shells', 'Sourdough', 'salt', '1 can + 2 cups tomato', 'Paper towels', '1½ lb ground beef', '1 cup cheddar', ''].join('\n'));
    // Only this trip.
    expect((await list('2026-10-26')).groups.map((g) => g.category)).toEqual(['produce', 'pantry', 'meat']);

    await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'cheddar', category: null });
    l = await list();
    expect(l.groups.map((g) => g.category)).toEqual(['produce', 'bakery', 'pantry', 'meat', 'dairy']);
    expect((await send('PUT', '/meals/shopping/edit', { start: '2026-10-19', key: 'cheddar', category: 'candy' })).status).toBe(400);
  });

  it('scales recipes that say how many they serve to the household servings', async () => {
    const res = await send('PUT', '/meals/shopping/servings', { servings: 8 });
    expect(await res.json()).toEqual({ servings: 8 });
    const l = await list();
    expect(l.servings).toBe(8);
    // Tacos serve 4, so they double; Chili says nothing, so it stays as written.
    expect(texts(l)).toEqual(['4 yellow onions', '16 taco shells', 'salt', '1 can + 2 cups tomato', '2½ lb ground beef', '2 cups cheddar']);

    await send('PUT', '/meals/shopping/servings', { servings: null });
    expect((await list()).servings).toBeNull();
    expect((await send('PUT', '/meals/shopping/servings', { servings: 0 })).status).toBe(400);
  });

  it('exports plain lines: unticked items and extras, in aisle order', async () => {
    await send('PUT', '/meals/shopping/checked', { start: '2026-10-19', key: 'salt', checked: true });
    await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Paper towels' });
    const coffee = (await (await send('POST', '/meals/shopping/extras', { start: '2026-10-19', text: 'Coffee' })).json()) as ShoppingExtra;
    await send('PUT', `/meals/shopping/extras/${coffee.id}`, { checked: true });

    const res = await send('GET', '/meals/shopping/export.txt?start=2026-10-19');
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await res.text()).toBe(['3 yellow onions', '8 taco shells', '1 can + 2 cups tomato', '1½ lb ground beef', '1 cup cheddar', 'Paper towels', ''].join('\n'));
    // The Shortcut sends no dates: the current trip.
    expect(await exported('')).toBe(await exported());
    expect(await exported('?start=2026-11-02')).toBe('');
  });

  it('keeps pantry staples off every list and the export', async () => {
    const res = await send('PUT', '/meals/staples', { item: '  Salt ', staple: true });
    expect(await res.json()).toEqual({ staples: ['salt'] });
    await send('PUT', '/meals/staples', { item: 'cumin', staple: true });
    expect(await (await send('GET', '/meals/staples')).json()).toEqual({ staples: ['cumin', 'salt'] });

    const salt = (l: ShoppingListResponse) => l.groups.flatMap((g) => g.lines).find((x) => x.key === 'salt');
    expect(salt(await list())?.staple).toBe(true);
    expect(salt(await list('2026-10-26'))?.staple).toBe(true);
    expect(await exported()).not.toMatch(/salt/);

    expect(await (await send('PUT', '/meals/staples', { item: 'salt', staple: false })).json()).toEqual({ staples: ['cumin'] });
    expect(await exported()).toMatch(/salt/);
    expect((await send('PUT', '/meals/staples', { item: ' ', staple: true })).status).toBe(400);
    expect((await send('PUT', '/meals/staples', { item: 'salt', staple: 'yes' })).status).toBe(400);
  });

  it('drops a recipe deleted from the catalogue', async () => {
    await send('DELETE', `/meals/recipes/${tacosId}`);
    expect(texts(await list())).toEqual(['2 yellow onions', 'salt', '1 can + 2 cups tomato', '8 oz ground beef']);
  });
});
