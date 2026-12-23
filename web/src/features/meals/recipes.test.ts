import { describe, expect, it } from 'vitest';
import type { Recipe } from '../../../../shared/meals.ts';
import { describeRecipe, draftProblem, filterRecipes, fromDraft, openableUrl, parseQuantity, toDraft } from './recipes.ts';

const recipe = (over: Partial<Recipe>): Recipe => ({
  id: 1,
  name: 'Tacos',
  ingredients: [],
  steps: [],
  tags: [],
  parsedFrom: 'manual',
  createdAt: '2026-10-20T00:00:00.000Z',
  updatedAt: '2026-10-20T00:00:00.000Z',
  ...over,
});

const tacos = recipe({
  id: 1,
  name: 'Beef Tacos',
  servings: 4,
  ingredients: [
    { raw: '1 lb ground beef', quantity: 1, unit: 'lb', item: 'ground beef', category: 'meat' },
    { raw: '1 yellow onion, diced', quantity: 1, unit: 'count', item: 'yellow onion', category: 'produce' },
  ],
  steps: ['Brown the beef.'],
  tags: ['mexican'],
});
const soup = recipe({ id: 2, name: 'Tomato Soup', notes: 'Good with grilled cheese', ingredients: [{ raw: 'tomatoes', item: 'tomato', category: 'produce' }] });

describe('filterRecipes', () => {
  it('matches every word in the name, ingredients, tags or notes', () => {
    expect(filterRecipes([tacos, soup], '')).toEqual([tacos, soup]);
    expect(filterRecipes([tacos, soup], 'taco')).toEqual([tacos]);
    expect(filterRecipes([tacos, soup], 'ONION beef')).toEqual([tacos]);
    expect(filterRecipes([tacos, soup], 'mexican')).toEqual([tacos]);
    expect(filterRecipes([tacos, soup], 'grilled')).toEqual([soup]);
    expect(filterRecipes([tacos, soup], 'beef soup')).toEqual([]);
  });
});

describe('describeRecipe', () => {
  it('counts ingredients and steps', () => {
    expect(describeRecipe(tacos)).toBe('2 ingredients · 1 step · Serves 4');
    expect(describeRecipe(recipe({}))).toBe('No ingredients');
  });
});

// The sheet leaves the unit blank for "count" (3 eggs); the server stores it as "count" again.
const { unit: _count, ...onion } = tacos.ingredients[1];

describe('drafts', () => {
  it('round-trips a recipe unchanged, apart from the hidden "count" unit', () => {
    const body = fromDraft(toDraft(tacos), tacos);
    expect(body).toEqual({
      name: 'Beef Tacos',
      servings: 4,
      ingredients: [tacos.ingredients[0], onion],
      steps: ['Brown the beef.'],
      tags: ['mexican'],
      parsedFrom: 'manual',
    });
  });

  it('rewrites the line from the fields once it is edited, and drops blanks', () => {
    const draft = toDraft(tacos);
    draft.ingredients[0] = { quantity: '1,5', unit: 'lb', item: ' ground turkey ', category: 'meat' };
    draft.ingredients.push({ quantity: '2', unit: '', item: '  ', category: 'other' });
    draft.steps = ['  ', 'Cook it. '];
    draft.videoUrl = ' https://www.tiktok.com/@cook/video/1 ';
    const body = fromDraft(draft);
    expect(body.ingredients).toEqual([
      { raw: '1,5 lb ground turkey', quantity: 1.5, unit: 'lb', item: 'ground turkey', category: 'meat' },
      onion,
    ]);
    expect(body.steps).toEqual(['Cook it.']);
    expect(body.videoUrl).toBe('https://www.tiktok.com/@cook/video/1');
    expect(body.tags).toBeUndefined();
  });
});

describe('toDraft', () => {
  it('shows stored ml and g in kitchen units', () => {
    const draft = toDraft(recipe({ ingredients: [{ raw: '1 tsp cumin', quantity: 4.93, unit: 'ml', item: 'cumin', category: 'pantry' }] }));
    expect(draft.ingredients[0]).toMatchObject({ quantity: '1', unit: 'tsp', item: 'cumin' });
  });
});

describe('openableUrl', () => {
  it('only allows http and https links', () => {
    expect(openableUrl(' https://example.com/a ')).toBe('https://example.com/a');
    expect(openableUrl('javascript:alert(1)')).toBeNull();
    expect(openableUrl('example.com')).toBeNull();
  });
});

describe('parseQuantity', () => {
  it('reads whole numbers, decimals and fractions', () => {
    expect(parseQuantity('')).toBeUndefined();
    expect(parseQuantity(' 2 ')).toBe(2);
    expect(parseQuantity('1.5')).toBe(1.5);
    expect(parseQuantity('1,5')).toBe(1.5);
    expect(parseQuantity('1/2')).toBe(0.5);
    expect(parseQuantity('1 1/2')).toBe(1.5);
    expect(parseQuantity('1½')).toBe(1.5);
    expect(parseQuantity('⅓')).toBe(0.333);
    expect(parseQuantity('a pinch')).toBeNaN();
    expect(parseQuantity('1/')).toBeNaN();
  });
});

describe('draftProblem', () => {
  it('asks for a name, real amounts and items', () => {
    const draft = toDraft(tacos);
    expect(draftProblem(draft)).toBeNull();
    expect(draftProblem({ ...draft, name: ' ' })).toBe('Give it a name.');
    expect(draftProblem({ ...draft, ingredients: [{ quantity: 'some', unit: '', item: 'salt', category: 'pantry' }] })).toMatch(/isn’t an amount for salt/);
    expect(draftProblem({ ...draft, ingredients: [{ quantity: '2', unit: 'cup', item: '', category: 'other' }] })).toBe('Every ingredient needs an item.');
    expect(draftProblem({ ...draft, servings: '2.5' })).toBe('Servings must be a whole number.');
  });
});
