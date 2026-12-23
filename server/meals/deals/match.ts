// Matching deals to recipe ingredients. Keyword matching against canonical `item` names first; the deals it
// can't place go to Claude in one batch per fetch, and the answers are cached (deal_matches). Pure, except the hash.
import { createHash } from 'node:crypto';
import type { DealRef, RecipeDeals } from '../../../shared/deals.ts';
import type { IngredientCategory, Recipe } from '../../../shared/meals.ts';
import { singularize } from '../ingredients.ts';
import { isObject, num, str } from './http.ts';

/** Lowercase words, singular, punctuation gone ("Welch's Red Seedless Grapes" → welchs red seedless grape). */
export function titleWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => singularize(w));
}

/** The cache key for a deal title. */
export const normaliseTitle = (title: string) => titleWords(title).join(' ');

/** Words in an item that don't have to be in the deal title ("boneless skinless chicken breast" ≈ "Chicken Breasts"). */
const OPTIONAL_WORDS = new Set(['fresh', 'boneless', 'skinless', 'organic', 'large', 'small', 'medium', 'extra', 'whole', 'raw', 'lean', 'and', 'or', 'of']);
/** Items too generic to say a recipe is "on sale". */
const NEVER = new Set(['salt', 'water', 'ice', 'black pepper', 'pepper', 'oil', 'sugar', 'flour']);

/** The words a deal title must contain for this item, or null when the item never keyword-matches. */
export function itemKeywords(item: string): string[] | null {
  if (NEVER.has(item)) return null;
  const words = titleWords(item).filter((w) => !OPTIONAL_WORDS.has(w));
  return words.length ? words : null;
}

/**
 * Words that make a title a different product from the bare item ("Peanut Butter" isn't butter, "Instant
 * Potatoes" aren't potatoes). A title with one of them only matches items that have it too. Claude gets the rest.
 */
const OTHER_PRODUCT = new Set([
  'peanut', 'almond', 'apple', 'cocoa', 'instant', 'chunk', 'canned', 'soup', 'sauce', 'broth', 'stock', 'juice', 'chip', 'cracker', 'powder',
  'seasoning', 'dressing', 'flavored', 'snack', 'cookie', 'candy', 'gravy', 'dip', 'pie', 'cake', 'pizza', 'treat', 'bar', 'patty', 'spread', 'drink',
]);

/** Items whose every keyword is a word of the deal title. */
export function keywordMatches(title: string, items: string[]): string[] {
  const list = titleWords(title);
  const words = new Set(list);
  return items.filter((item) => {
    const keys = itemKeywords(item);
    if (keys == null || !keys.every((k) => words.has(k))) return false;
    const own = new Set(titleWords(item));
    if (list.some((w) => OTHER_PRODUCT.has(w) && !own.has(w))) return false;
    // "Sweet Potatoes" aren't potatoes (but "Sweet Yellow Onions" are yellow onions).
    return !(` ${list.join(' ')} `.includes(' sweet potato ') && !own.has('sweet'));
  });
}

/** Every distinct canonical item in the catalogue, sorted. */
export const catalogueItems = (recipes: Pick<Recipe, 'ingredients'>[]) => [...new Set(recipes.flatMap((r) => r.ingredients.map((i) => i.item.trim().toLowerCase())).filter(Boolean))].sort();

/** Identifies the ingredient list Claude was asked about; a "matches none" answer is asked again when it changes. */
export const itemsKey = (items: string[]) => createHash('sha1').update(items.join('\n')).digest('hex').slice(0, 16);

export type CachedMatch = { title: string; item: string; itemsKey: string };

/** Deal titles (normalised, distinct) that keyword matching didn't place and Claude hasn't answered for this item list. */
export function unplacedTitles(titles: string[], items: string[], cache: CachedMatch[]): string[] {
  const key = itemsKey(items);
  const answered = new Set(cache.filter((c) => c.item !== '' || c.itemsKey === key).map((c) => c.title));
  const out = new Set<string>();
  for (const title of titles) {
    const t = normaliseTitle(title);
    if (!t || answered.has(t) || keywordMatches(title, items).length) continue;
    out.add(t);
  }
  return [...out];
}

export const MAX_CLAUDE_TITLES = 200;

export function matchPrompt(titles: string[], items: string[]) {
  return [
    'Match grocery deals to the ingredients our family recipes use.',
    'For each deal, list the ingredients it is the same product as (any brand or size counts; "Fresh Family Pack Chicken Breasts" is "chicken breast").',
    'Leave out deals that are none of them. Only use ingredient names exactly as listed.',
    'Answer {"matches": [{"deal": <deal number>, "items": ["<ingredient>", ...]}]}.',
    '',
    'Ingredients:',
    ...items.map((i) => `- ${i}`),
    '',
    'Deals:',
    ...titles.map((t, i) => `${i + 1}. ${t}`),
  ].join('\n');
}

/** Claude's answer as normalised title → items. Unknown ingredient names are dropped; a broken shape throws (and is asked again). */
export function validateMatchAnswer(value: unknown, titles: string[], items: string[]): Map<string, string[]> {
  const list = isObject(value) && Array.isArray(value.matches) ? value.matches : Array.isArray(value) ? value : null;
  if (!list) throw new Error('Expected {"matches": [...]}.');
  const known = new Set(items);
  const out = new Map<string, string[]>();
  for (const m of list) {
    if (!isObject(m)) throw new Error('Each match must be an object with "deal" and "items".');
    const n = num(m.deal);
    if (n == null || !Number.isInteger(n) || n < 1 || n > titles.length) throw new Error(`"deal" must be a number from 1 to ${titles.length}.`);
    if (!Array.isArray(m.items)) throw new Error('"items" must be an array of ingredient names.');
    const picked = m.items.map((i) => str(i)?.toLowerCase()).filter((i): i is string => Boolean(i && known.has(i)));
    if (picked.length) out.set(titles[n - 1], [...new Set([...(out.get(titles[n - 1]) ?? []), ...picked])]);
  }
  return out;
}

/** How much an ingredient on sale says about a recipe. Pantry staples and "other" don't make it a deal. */
const MAIN_WEIGHT: Record<IngredientCategory, number> = { meat: 3, produce: 1, dairy: 1, frozen: 1, bakery: 1, pantry: 0, other: 0 };

export type CurrentDeal = DealRef & { unitPrice?: number };

/** Item → its deals this week, from keyword matches plus Claude's cached ones. Cheapest first. */
export function dealsByItem(deals: CurrentDeal[], items: string[], cache: CachedMatch[]): Map<string, CurrentDeal[]> {
  const claude = new Map<string, string[]>();
  for (const c of cache) if (c.item) claude.set(c.title, [...(claude.get(c.title) ?? []), c.item]);
  const known = new Set(items);
  const out = new Map<string, CurrentDeal[]>();
  for (const deal of deals) {
    const matched = new Set([...keywordMatches(deal.title, items), ...(claude.get(normaliseTitle(deal.title)) ?? []).filter((i) => known.has(i))]);
    for (const item of matched) out.set(item, [...(out.get(item) ?? []), deal]);
  }
  for (const list of out.values()) list.sort((a, b) => (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity));
  return out;
}

const ref = ({ store, title, priceText, loyaltyPriceText }: CurrentDeal): DealRef => ({ store, title, priceText, ...(loyaltyPriceText ? { loyaltyPriceText } : {}) });

/** A recipe's main ingredients on sale, and a score for the "Good this week" sort. Null when none are. */
export function recipeDeals(recipe: Pick<Recipe, 'ingredients'>, byItem: Map<string, CurrentDeal[]>): RecipeDeals | null {
  const seen = new Set<string>();
  const items: RecipeDeals['items'] = [];
  let score = 0;
  for (const ing of recipe.ingredients) {
    const item = ing.item.trim().toLowerCase();
    const weight = MAIN_WEIGHT[ing.category] ?? 0;
    const deals = byItem.get(item);
    if (seen.has(item) || !weight || !deals?.length) continue;
    seen.add(item);
    score += weight;
    items.push({ item, deals: deals.slice(0, 2).map(ref) });
  }
  return items.length ? { score, items } : null;
}

/** Item → up to two deals, for the Shopping List. */
export const itemRefs = (byItem: Map<string, CurrentDeal[]>) => Object.fromEntries([...byItem].map(([item, deals]) => [item, deals.slice(0, 2).map(ref)]));
