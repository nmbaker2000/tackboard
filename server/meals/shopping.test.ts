import { describe, expect, it } from 'vitest';
import type { Ingredient, IngredientCategory } from '../../shared/meals.ts';
import { buildShoppingList, exportLines, formatAmount, fraction, pluralize, scaleFactor, type ShoppingMeal } from './shopping.ts';

const ing = (raw: string, item: string, quantity?: number, unit?: string, category: IngredientCategory = 'pantry'): Ingredient => ({
  raw,
  item,
  category,
  ...(quantity != null ? { quantity } : {}),
  ...(unit ? { unit } : {}),
});

let nextId = 1;
const meal = (date: string, recipeName: string, ingredients: Ingredient[], extra: Partial<ShoppingMeal> = {}): ShoppingMeal => ({
  date,
  recipeId: nextId++,
  recipeName,
  ingredients,
  ...extra,
});

const lines = (meals: ShoppingMeal[], servings?: number | null) => buildShoppingList(meals, servings).flatMap((g) => g.lines);
const line = (meals: ShoppingMeal[], item: string, servings?: number | null) => lines(meals, servings).find((l) => l.item === item)!;

describe('buildShoppingList', () => {
  it('adds lines with the same item and unit', () => {
    const l = line(
      [meal('2026-10-19', 'Chili', [ing('1 cup broth', 'chicken broth', 236.588, 'ml')]), meal('2026-10-21', 'Soup', [ing('2 cups broth', 'chicken broth', 473.176, 'ml')])],
      'chicken broth',
    );
    expect(l.amounts).toEqual(['3 cups']);
    expect(l.text).toBe('3 cups chicken broth');
  });

  it('converts within one kind before adding', () => {
    // 1 cup + 8 tbsp = 1½ cups
    const broth = line([meal('2026-10-19', 'A', [ing('1 cup broth', 'broth', 236.588, 'ml'), ing('8 tbsp broth', 'broth', 8 * 14.787, 'ml')])], 'broth');
    expect(broth.text).toBe('1½ cups broth');
    // 1 lb + 8 oz = 1½ lb
    const beef = line([meal('2026-10-19', 'A', [ing('1 lb beef', 'ground beef', 453.592, 'g')]), meal('2026-10-20', 'B', [ing('8 oz beef', 'ground beef', 226.796, 'g')])], 'ground beef');
    expect(beef.text).toBe('1½ lb ground beef');
  });

  it('shows the total in a sensible unit', () => {
    const show = (raw: string, total: number, kind: 'ml' | 'g') => formatAmount({ kind, total, metric: /ml|\bg\b|kg|\bl\b/.test(raw) ? 1 : 0, imperial: /ml|\bg\b|kg|\bl\b/.test(raw) ? 0 : 1 });
    expect(show('cups', 750, 'ml')).toBe('3 cups');
    expect(show('tsp', 4.929, 'ml')).toBe('1 tsp');
    expect(show('tsp', 2.4, 'ml')).toBe('½ tsp');
    expect(show('tbsp', 29.574, 'ml')).toBe('2 tbsp');
    expect(show('cup', 236.588 / 3, 'ml')).toBe('⅓ cup');
    expect(show('oz', 340, 'g')).toBe('12 oz');
    expect(show('lb', 907.184, 'g')).toBe('2 lb');
    expect(show('750 ml', 750, 'ml')).toBe('750 ml');
    expect(show('1.5 l', 1500, 'ml')).toBe('1.5 l');
    expect(show('500 g', 1500, 'g')).toBe('1.5 kg');
    expect(show('250 g', 250, 'g')).toBe('250 g');
  });

  it('stays metric only when every line was metric', () => {
    const mixed = line([meal('2026-10-19', 'A', [ing('500 g flour', 'flour', 500, 'g'), ing('1 lb flour', 'flour', 453.592, 'g')])], 'flour');
    expect(mixed.text).toBe('2 lb flour');
    const metric = line([meal('2026-10-19', 'A', [ing('500 g flour', 'flour', 500, 'g'), ing('1 kg flour', 'flour', 1000, 'g')])], 'flour');
    expect(metric.text).toBe('1.5 kg flour');
  });

  it('keeps amounts that cannot convert side by side', () => {
    const l = line(
      [meal('2026-10-19', 'Chili', [ing('2 cups tomatoes', 'tomato', 473.176, 'ml', 'produce'), ing('1 can tomatoes', 'tomato', 1, 'can', 'pantry'), ing('2 tomatoes', 'tomato', 2, 'count', 'produce')])],
      'tomato',
    );
    expect(l.amounts).toEqual(['2 cups', '1 can', '2 whole']);
    expect(l.text).toBe('2 cups + 1 can + 2 whole tomato');
    expect(l.category).toBe('produce');
  });

  it('adds kept units of the same name and counts', () => {
    const meals = [
      meal('2026-10-19', 'A', [ing('1 can beans', 'black beans', 1, 'can'), ing('2 cloves garlic', 'garlic', 2, 'clove', 'produce'), ing('1 onion', 'yellow onion', 1, 'count', 'produce')]),
      meal('2026-10-20', 'B', [ing('2 cans beans', 'black beans', 2, 'can'), ing('3 cloves garlic', 'garlic', 3, 'clove', 'produce'), ing('2 onions', 'yellow onion', 2, undefined, 'produce')]),
    ];
    expect(line(meals, 'black beans').text).toBe('3 cans black beans');
    expect(line(meals, 'garlic').text).toBe('5 cloves garlic');
    expect(line(meals, 'yellow onion').text).toBe('3 yellow onions');
  });

  it('keeps a line with no amount as just the item', () => {
    const l = line([meal('2026-10-19', 'A', [ing('salt to taste', 'salt')]), meal('2026-10-20', 'B', [ing('pinch of salt', 'salt')])], 'salt');
    expect(l.amounts).toEqual([]);
    expect(l.text).toBe('salt');
    expect(l.sources.map((s) => s.recipeName)).toEqual(['A', 'B']);
  });

  it('scales recipes to the household servings when the recipe says how many it serves', () => {
    const tacos = meal('2026-10-19', 'Tacos', [ing('1 lb beef', 'ground beef', 453.592, 'g', 'meat'), ing('1 onion', 'onion', 1, 'count', 'produce')], { recipeServings: 4 });
    const salad = meal('2026-10-20', 'Salad', [ing('1 cucumber', 'cucumber', 1, 'count', 'produce')]);
    expect(line([tacos, salad], 'ground beef', 2).text).toBe('8 oz ground beef');
    expect(line([tacos, salad], 'onion', 2).text).toBe('½ onion');
    expect(line([tacos, salad], 'onion', 6).text).toBe('1½ onions');
    // No servings on the recipe: as written.
    expect(line([tacos, salad], 'cucumber', 2).text).toBe('1 cucumber');
    // No household setting: as written.
    expect(line([tacos, salad], 'ground beef').text).toBe('1 lb ground beef');
  });

  it("lets a plan's servings win over the household's", () => {
    expect(scaleFactor({ recipeServings: 4, servings: 8 }, 2)).toBe(2);
    expect(scaleFactor({ recipeServings: 4 }, 2)).toBe(0.5);
    expect(scaleFactor({ servings: 8 }, 2)).toBe(1);
    expect(scaleFactor({ recipeServings: 4 }, null)).toBe(1);
  });

  it('rounds counts up so there is enough to buy', () => {
    const m = meal('2026-10-19', 'A', [ing('1 lemon', 'lemon', 1, 'count', 'produce')], { recipeServings: 3 });
    expect(line([m], 'lemon', 4).text).toBe('1½ lemons'); // 1.33 → 1½
  });

  it('groups by category in aisle order, items alphabetical', () => {
    const groups = buildShoppingList([
      meal('2026-10-19', 'A', [ing('x', 'ice cream', 1, 'count', 'frozen'), ing('x', 'onion', 1, 'count', 'produce'), ing('x', 'milk', 1, 'count', 'dairy'), ing('x', 'carrot', 1, 'count', 'produce')]),
      meal('2026-10-20', 'B', [ing('x', 'bun', 1, 'count', 'bakery'), ing('x', 'chicken thigh', 1, 'count', 'meat'), ing('x', 'rice', 1, 'count', 'pantry'), ing('x', 'foil', 1, 'count', 'other')]),
    ]);
    expect(groups.map((g) => g.category)).toEqual(['produce', 'bakery', 'pantry', 'meat', 'dairy', 'frozen', 'other']);
    expect(groups[0].lines.map((l) => l.item)).toEqual(['carrot', 'onion']);
  });

  it('remembers which dinners each line came from, once per dinner, by date', () => {
    const chili = meal('2026-10-23', 'Chili', [ing('1 onion', 'onion', 1, 'count', 'produce'), ing('1 onion', 'onion', 1, 'count', 'produce')]);
    const tacos = meal('2026-10-19', 'Tacos', [ing('1 onion', 'onion', 1, 'count', 'produce')]);
    const l = line([chili, tacos], 'onion');
    expect(l.sources).toEqual([
      { date: '2026-10-19', recipeId: tacos.recipeId, recipeName: 'Tacos' },
      { date: '2026-10-23', recipeId: chili.recipeId, recipeName: 'Chili' },
    ]);
    expect(l.text).toBe('3 onions');
    expect(l.key).toBe('onion');
  });

  it('counts a recipe planned twice twice', () => {
    const ings = [ing('1 lb beef', 'ground beef', 453.592, 'g', 'meat')];
    const l = line([meal('2026-10-19', 'Tacos', ings, { recipeId: 7 }), meal('2026-10-24', 'Tacos', ings, { recipeId: 7 })], 'ground beef');
    expect(l.text).toBe('2 lb ground beef');
    expect(l.sources.map((s) => s.date)).toEqual(['2026-10-19', '2026-10-24']);
  });

  it('picks the category most lines gave', () => {
    const l = line([meal('2026-10-19', 'A', [ing('x', 'corn', 1, 'can', 'pantry'), ing('x', 'corn', 1, 'count', 'produce'), ing('x', 'corn', 2, 'count', 'produce')])], 'corn');
    expect(l.category).toBe('produce');
  });

  it('is empty for an empty week', () => {
    expect(buildShoppingList([])).toEqual([]);
  });
});

describe('formatting helpers', () => {
  it('writes fractions with glyphs', () => {
    expect(fraction(1.5)).toBe('1½');
    expect(fraction(0.25)).toBe('¼');
    expect(fraction(2 / 3)).toBe('⅔');
    expect(fraction(3)).toBe('3');
    expect(fraction(1.1)).toBe('1.1');
  });

  it('pluralizes the last word', () => {
    expect(pluralize('yellow onion')).toBe('yellow onions');
    expect(pluralize('tomato')).toBe('tomatoes');
    expect(pluralize('peach')).toBe('peaches');
    expect(pluralize('berry')).toBe('berries');
    expect(pluralize('bay leaf')).toBe('bay leaves');
    expect(pluralize('peas')).toBe('peas');
  });
});

describe('exportLines', () => {
  it('lists unticked items then unticked extras', () => {
    const groups = [
      { lines: [{ text: '3 onions', checked: false, have: false, staple: false }, { text: 'salt', checked: true, have: false, staple: false }, { text: 'pepper', checked: false, have: true, staple: false }, { text: 'oil', checked: false, have: false, staple: true }] },
      { lines: [{ text: '1 lb beef', checked: false, have: false, staple: false }] },
    ];
    expect(exportLines(groups, [{ text: 'Paper towels', checked: false }, { text: 'Coffee', checked: true }])).toEqual(['3 onions', '1 lb beef', 'Paper towels']);
  });
});
