// Builds the week's shopping list from planned dinners. Pure: the routes load the recipes and add ticks and extras.
// Lines with the same canonical item merge. Amounts of one kind (volume in ml, weight in g, a count, or the same
// kept unit such as "can") add up; kinds that can't convert sit side by side ("2 cups + 1 can").
import { INGREDIENT_CATEGORIES, type Ingredient, type IngredientCategory } from '../../shared/meals.ts';
import type { ShoppingGroup, ShoppingLine, ShoppingSource } from '../../shared/shopping.ts';

/** One planned dinner with its recipe. */
export type ShoppingMeal = {
  date: string;
  recipeId: number;
  recipeName: string;
  /** How many the recipe serves, when it says. */
  recipeServings?: number;
  /** How many this dinner should serve, when the plan says. Wins over the household setting. */
  servings?: number;
  ingredients: Ingredient[];
};

export type MergedLine = Omit<ShoppingLine, 'checked' | 'have' | 'staple' | 'custom' | 'removed'>;
export type MergedGroup = { category: ShoppingGroup['category']; lines: MergedLine[] };

/** How much to multiply a recipe by: target servings over the recipe's, when both are known. */
export function scaleFactor(meal: Pick<ShoppingMeal, 'recipeServings' | 'servings'>, householdServings?: number | null) {
  const target = meal.servings ?? householdServings ?? undefined;
  return target && meal.recipeServings ? target / meal.recipeServings : 1;
}

type Kind = 'ml' | 'g' | 'count' | `unit:${string}`;
type Amount = { kind: Kind; total: number; metric: number; imperial: number };
type Acc = { item: string; categories: IngredientCategory[]; amounts: Map<Kind, Amount>; sources: ShoppingSource[] };

const METRIC = /\d\s*(ml|millilit(?:er|re)s?|cl|l|lit(?:er|re)s?|g|grams?|kg|kilos?|kilograms?)\b/i;

function kindOf(unit: string | undefined): Kind {
  if (!unit || unit === 'count') return 'count';
  if (unit === 'ml' || unit === 'g') return unit;
  return `unit:${unit.toLowerCase()}`;
}

/** Merges every planned dinner's ingredients into one list, grouped by category in aisle order. */
export function buildShoppingList(meals: ShoppingMeal[], householdServings?: number | null): MergedGroup[] {
  const byItem = new Map<string, Acc>();
  for (const meal of meals) {
    const factor = scaleFactor(meal, householdServings);
    const source = { date: meal.date, recipeId: meal.recipeId, recipeName: meal.recipeName };
    for (const ing of meal.ingredients) {
      const key = ing.item.trim().toLowerCase();
      if (!key) continue;
      let acc = byItem.get(key);
      if (!acc) byItem.set(key, (acc = { item: key, categories: [], amounts: new Map(), sources: [] }));
      acc.categories.push(ing.category);
      if (!acc.sources.some((s) => s.date === source.date && s.recipeId === source.recipeId)) acc.sources.push(source);
      if (ing.quantity == null || !(ing.quantity > 0)) continue;
      const kind = kindOf(ing.unit);
      let amount = acc.amounts.get(kind);
      if (!amount) acc.amounts.set(kind, (amount = { kind, total: 0, metric: 0, imperial: 0 }));
      amount.total += ing.quantity * factor;
      if (METRIC.test(ing.raw)) amount.metric++;
      else amount.imperial++;
    }
  }

  const groups = new Map<IngredientCategory, MergedLine[]>();
  for (const acc of byItem.values()) {
    const category = mostCommon(acc.categories);
    const amounts = [...acc.amounts.values()];
    const line: MergedLine = {
      key: acc.item,
      item: acc.item,
      category,
      amounts: amounts.map((a) => formatAmount(a, amounts.length > 1)),
      text: lineText(acc.item, amounts),
      sources: acc.sources.sort((a, b) => a.date.localeCompare(b.date)),
    };
    groups.set(category, [...(groups.get(category) ?? []), line]);
  }
  return INGREDIENT_CATEGORIES.filter((c) => groups.has(c)).map((category) => ({
    category,
    lines: groups.get(category)!.sort((a, b) => a.item.localeCompare(b.item)),
  }));
}

/** The category most lines gave the item; the first one seen wins a tie. */
function mostCommon(categories: IngredientCategory[]): IngredientCategory {
  const counts = new Map<IngredientCategory, number>();
  for (const c of categories) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best = categories[0] ?? 'other';
  for (const [c, n] of counts) if (n > counts.get(best)!) best = c;
  return best;
}

function lineText(item: string, amounts: Amount[]) {
  if (!amounts.length) return item;
  if (amounts.length === 1 && amounts[0].kind === 'count') {
    const n = roundUp(amounts[0].total, 4);
    return `${fraction(n)} ${n > 1 ? pluralize(item) : item}`;
  }
  return `${amounts.map((a) => formatAmount(a, true)).join(' + ')} ${item}`;
}

/** "3 cups", "1½ lb", "750 ml", "2 cans". A count reads as a bare number ("3"), or "3 whole" next to other amounts. */
export function formatAmount(a: Pick<Amount, 'kind' | 'total' | 'metric' | 'imperial'>, mixed = false): string {
  const metric = a.metric > 0 && a.imperial === 0;
  if (a.kind === 'ml') return metric ? metricVolume(a.total) : usVolume(a.total);
  if (a.kind === 'g') return metric ? metricWeight(a.total) : usWeight(a.total);
  const n = roundUp(a.total, 4);
  if (a.kind === 'count') return mixed ? `${fraction(n)} whole` : fraction(n);
  const unit = a.kind.slice('unit:'.length);
  return `${fraction(n)} ${n > 1 ? pluralize(unit) : unit}`;
}

const ML = { tsp: 4.929, tbsp: 14.787, cup: 236.588 };

function usVolume(ml: number) {
  if (ml < ML.tbsp - 0.5) return `${fraction(nearest(ml / ML.tsp, QUARTERS))} tsp`;
  if (ml < ML.cup / 4 - 0.5) return `${fraction(nearest(ml / ML.tbsp, HALVES))} tbsp`;
  const cups = ml / ML.cup;
  const n = cups < 2 ? nearest(cups, KITCHEN) : nearest(cups, HALVES);
  return `${fraction(n)} ${n > 1 ? 'cups' : 'cup'}`;
}

function usWeight(g: number) {
  const oz = g / 28.3495;
  if (oz < 15.5) return `${fraction(Math.max(1, Math.round(oz)))} oz`;
  return `${fraction(nearest(g / 453.592, QUARTERS))} lb`;
}

function metricVolume(ml: number) {
  if (ml < 1000) return `${ml < 50 ? Math.max(1, Math.round(ml)) : Math.round(ml / 10) * 10} ml`;
  return `${decimal(ml / 1000)} l`;
}

function metricWeight(g: number) {
  if (g < 1000) return `${g < 50 ? Math.max(1, Math.round(g)) : Math.round(g / 10) * 10} g`;
  return `${decimal(g / 1000)} kg`;
}

const decimal = (n: number) => String(Math.round(n * 10) / 10);

const QUARTERS = [0, 1 / 4, 1 / 2, 3 / 4, 1];
const HALVES = [0, 1 / 2, 1];
const KITCHEN = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];

/** Rounds to the nearest whole plus a step from `steps`, never down to zero. */
function nearest(n: number, steps: number[]) {
  const whole = Math.floor(n);
  let best = whole;
  for (const s of steps) if (Math.abs(whole + s - n) < Math.abs(best - n)) best = whole + s;
  return best > 0 ? best : steps[1];
}

/** Rounds up to the next 1/`parts`, so there's enough to buy (1.1 onions → 1¼). */
const roundUp = (n: number, parts: number) => Math.ceil(n * parts - 1e-9) / parts;

const GLYPHS: [number, string][] = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];

/** 1.5 → "1½", 0.25 → "¼", 2 → "2". Other fractions show as decimals. */
export function fraction(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 1e-6) return String(whole);
  const glyph = GLYPHS.find(([v]) => Math.abs(v - rest) < 0.01)?.[1];
  if (!glyph) return String(Math.round(n * 100) / 100);
  return whole ? `${whole}${glyph}` : glyph;
}

const PLURAL_IRREGULAR: Record<string, string> = { leaf: 'leaves', loaf: 'loaves', knife: 'knives', half: 'halves', tomato: 'tomatoes', potato: 'potatoes', mango: 'mangoes' };

/** The last word in plural ("yellow onion" → "yellow onions"). Words already ending in s are left alone. */
export function pluralize(text: string) {
  const words = text.split(' ');
  const w = words[words.length - 1];
  words[words.length - 1] =
    PLURAL_IRREGULAR[w] ??
    (w.endsWith('s')
      ? w
      : /(ch|sh|x|z)$/.test(w)
        ? `${w}es`
        : /[^aeiou]y$/.test(w)
          ? `${w.slice(0, -1)}ies`
          : `${w}s`);
  return words.join(' ');
}

/**
 * Plain lines for Apple Notes: unticked items in aisle order (leaving out what the house has, its staples and what
 * was removed, in the family's wording where they changed it). Unticked extras follow their aisle's lines; any
 * without an aisle go last.
 */
export function exportLines(
  groups: { category?: IngredientCategory; lines: (Pick<ShoppingLine, 'text' | 'checked' | 'have' | 'staple'> & Partial<Pick<ShoppingLine, 'custom' | 'removed'>>)[] }[],
  extras: { text: string; checked: boolean; category?: IngredientCategory }[],
) {
  const left = extras.filter((e) => !e.checked);
  const lines = (category?: IngredientCategory) => left.filter((e) => e.category === category).map((e) => e.text);
  const aisles = INGREDIENT_CATEGORIES.map((category) => ({ category, lines: groups.find((g) => g.category === category)?.lines ?? [] }));
  const unknown = groups.filter((g) => !g.category);
  return [
    ...[...aisles, ...unknown].flatMap((g) => [
      ...g.lines.filter((l) => !l.checked && !l.have && !l.staple && !l.removed).map((l) => l.custom ?? l.text),
      ...(g.category ? lines(g.category) : []),
    ]),
    ...lines(undefined),
  ];
}
