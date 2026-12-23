import { beforeEach, describe, expect, it } from 'vitest';
import type { MealPlanResponse, PlannedMeal, Recipe } from '../../shared/meals.ts';
import { createApp } from '../app.ts';
import { CalendarService } from '../calendar/service.ts';
import { openDb } from '../db/index.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };

const tacos = {
  name: ' Tacos ',
  servings: 4,
  sourceUrl: 'https://example.com/tacos',
  videoUrl: 'https://www.tiktok.com/@cook/video/123',
  ingredients: [
    { quantity: 500, unit: 'g', item: ' Ground  Beef ', category: 'meat' },
    { raw: '1 yellow onion, diced', quantity: 1, unit: 'count', item: 'yellow onion', category: 'produce' },
    { item: 'taco shells' },
  ],
  steps: ['Brown the beef.', '  ', 'Add the onion.'],
  notes: 'Kids like extra cheese.',
};

describe('meals api', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const { db } = openDb(':memory:');
    app = createApp({ db, calendar: new CalendarService(db, null), version });
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

  const create = async (body: unknown) => {
    const res = await send('POST', '/meals/recipes', body);
    expect(res.status).toBe(201);
    return (await res.json()) as Recipe;
  };

  const plan = async (start: string, end: string) => ((await (await send('GET', `/meals/plan?start=${start}&end=${end}`)).json()) as MealPlanResponse).meals;

  it('creates a recipe with its ingredients in order', async () => {
    const recipe = await create(tacos);
    expect(recipe).toMatchObject({
      name: 'Tacos',
      servings: 4,
      sourceUrl: 'https://example.com/tacos',
      videoUrl: 'https://www.tiktok.com/@cook/video/123',
      steps: ['Brown the beef.', 'Add the onion.'],
      notes: 'Kids like extra cheese.',
      tags: [],
      parsedFrom: 'manual',
    });
    expect(recipe.ingredients).toEqual([
      { raw: '500 g ground beef', quantity: 500, unit: 'g', item: 'ground beef', category: 'meat' },
      { raw: '1 yellow onion, diced', quantity: 1, unit: 'count', item: 'yellow onion', category: 'produce' },
      { raw: 'taco shells', item: 'taco shells', category: 'other' },
    ]);
    expect(await (await send('GET', `/meals/recipes/${recipe.id}`)).json()).toEqual(recipe);
  });

  it('lists recipes by name, updates and deletes them', async () => {
    const tacoRecipe = await create(tacos);
    await create({ name: 'Chili', ingredients: [{ item: 'beans', category: 'pantry' }] });
    expect(((await (await send('GET', '/meals/recipes')).json()) as Recipe[]).map((r) => r.name)).toEqual(['Chili', 'Tacos']);

    const res = await send('PUT', `/meals/recipes/${tacoRecipe.id}`, { name: 'Fish tacos', ingredients: [{ item: 'cod', category: 'meat' }], steps: ['Fry.'] });
    const updated = (await res.json()) as Recipe;
    expect(res.status).toBe(200);
    expect(updated).toMatchObject({ id: tacoRecipe.id, name: 'Fish tacos', steps: ['Fry.'], ingredients: [{ item: 'cod', category: 'meat', raw: 'cod' }] });
    expect(updated.videoUrl).toBeUndefined();
    expect(updated.createdAt).toBe(tacoRecipe.createdAt);

    expect((await send('DELETE', `/meals/recipes/${tacoRecipe.id}`)).status).toBe(204);
    expect((await send('GET', `/meals/recipes/${tacoRecipe.id}`)).status).toBe(404);
    expect(((await (await send('GET', '/meals/recipes')).json()) as Recipe[]).map((r) => r.name)).toEqual(['Chili']);
  });

  it('stores kitchen units as ml and g, so the shopping list can add them up', async () => {
    const r = await create({
      name: 'Gyros',
      ingredients: [
        { quantity: 1, unit: 'tsp', item: 'cumin', category: 'pantry' },
        { quantity: 1, unit: 'lb', item: 'ground lamb', category: 'meat' },
        { quantity: 2, item: 'pita' },
        { quantity: 1, unit: 'cans', item: 'chickpeas' },
      ],
    });
    expect(r.ingredients.map((i) => [i.quantity, i.unit])).toEqual([
      [4.93, 'ml'],
      [454, 'g'],
      [2, 'count'],
      [1, 'can'],
    ]);
  });

  it('rejects bad recipes', async () => {
    const bad = [
      {},
      { name: '   ' },
      { name: 'x', videoUrl: 'javascript:alert(1)' },
      { name: 'x', sourceUrl: 'not a link' },
      { name: 'x', servings: 0 },
      { name: 'x', ingredients: [{ item: '' }] },
      { name: 'x', ingredients: [{ item: 'salt', quantity: -1 }] },
      { name: 'x', ingredients: [{ item: 'salt', category: 'candy' }] },
      { name: 'x', ingredients: 'salt' },
      { name: 'x', parsedFrom: 'magic' },
    ];
    for (const body of bad) expect((await send('POST', '/meals/recipes', body)).status, JSON.stringify(body)).toBe(400);
    expect((await send('PUT', '/meals/recipes/999', { name: 'x' })).status).toBe(404);
    expect((await send('GET', '/meals/recipes/abc')).status).toBe(404);
  });

  it('plans dinners by day, replaces and clears them', async () => {
    const recipe = await create(tacos);
    const res = await send('PUT', '/meals/plan/2026-10-20', { recipeId: recipe.id, cookPersonId: 'sam' });
    expect(await res.json()).toEqual({ date: '2026-10-20', recipeId: recipe.id, recipeName: 'Tacos', cookPersonId: 'sam' } satisfies PlannedMeal);
    await send('PUT', '/meals/plan/2026-10-21', { freeText: 'Leftovers' });
    await send('PUT', '/meals/plan/2026-10-27', { freeText: 'Out' });

    expect(await plan('2026-10-19', '2026-10-26')).toEqual([
      { date: '2026-10-20', recipeId: recipe.id, recipeName: 'Tacos', cookPersonId: 'sam' },
      { date: '2026-10-21', freeText: 'Leftovers' },
    ]);

    await send('PUT', '/meals/plan/2026-10-21', { freeText: 'Pizza night', cookPersonId: 'alex' });
    expect((await send('PUT', '/meals/plan/2026-10-20', {})).status).toBe(204);
    expect(await plan('2026-10-19', '2026-10-26')).toEqual([{ date: '2026-10-21', freeText: 'Pizza night', cookPersonId: 'alex' }]);

    expect((await send('DELETE', '/meals/plan/2026-10-21')).status).toBe(204);
    expect(await plan('2026-10-19', '2026-10-26')).toEqual([]);
  });

  it('keeps a planned day when its recipe is deleted, without the recipe', async () => {
    const recipe = await create(tacos);
    await send('PUT', '/meals/plan/2026-10-20', { recipeId: recipe.id, freeText: 'Tacos' });
    await send('DELETE', `/meals/recipes/${recipe.id}`);
    expect(await plan('2026-10-20', '2026-10-21')).toEqual([{ date: '2026-10-20', freeText: 'Tacos' }]);
  });

  it('validates plan dates, ranges and recipes', async () => {
    expect((await send('PUT', '/meals/plan/tomorrow', { freeText: 'x' })).status).toBe(400);
    expect((await send('PUT', '/meals/plan/2026-10-20', { recipeId: 999 })).status).toBe(404);
    expect((await send('GET', '/meals/plan?start=2026-10-20&end=2026-10-20')).status).toBe(400);
    expect((await send('GET', '/meals/plan?start=2026-10-20&end=2027-10-20')).status).toBe(400);
    expect((await send('GET', '/meals/plan?start=2026-10-20')).status).toBe(400);
  });
});
