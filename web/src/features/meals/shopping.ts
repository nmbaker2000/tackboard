import { format } from 'date-fns';
import type { IngredientCategory } from '../../../../shared/meals.ts';
import type { ShoppingLine, ShoppingListResponse, ShoppingSource } from '../../../../shared/shopping.ts';
import { useQuery } from '../../api.ts';
import { parseYmd, ymd } from '../../dates.ts';

const SHOPPING_POLL_MS = 60_000;

/** Runs the "Groceries" Apple Shortcut, which downloads the export and appends it to the shared note (docs/shortcut.md). */
export const NOTES_SHORTCUT_URL = 'shortcuts://run-shortcut?name=Groceries';

export function useShoppingList(start: Date, days: number) {
  return useQuery<ShoppingListResponse>(`/meals/shopping?start=${ymd(start)}&days=${days}`, SHOPPING_POLL_MS);
}

/** Aisle names, in store order (INGREDIENT_CATEGORIES). The ids are saved with recipes, so they keep their old names. */
export const CATEGORY_LABELS: Record<IngredientCategory, string> = {
  produce: 'Produce',
  bakery: 'Bakery',
  pantry: 'Grocery',
  meat: 'Meat & Fish',
  dairy: 'Dairy & Eggs',
  frozen: 'Freezer',
  other: 'Other',
};

/** "Ground beef": the item with a capital, for the big row title. */
export const itemTitle = (item: string) => item.charAt(0).toUpperCase() + item.slice(1);

/** Which dinners need it: "Tacos (Mon, Sat) · Chili (Thu)". */
export function sourcesText(sources: ShoppingSource[]) {
  const days = new Map<string, string[]>();
  for (const s of sources) days.set(s.recipeName, [...(days.get(s.recipeName) ?? []), format(parseYmd(s.date), 'EEE')]);
  return [...days].map(([name, d]) => `${name} (${d.join(', ')})`).join(' · ');
}

/** Whether the house has a line: taken off this list, or a pantry staple. Taps on their way to the server count. */
export const hasLine = (l: Pick<ShoppingLine, 'key' | 'have' | 'staple'>, overrides: ReadonlyMap<string, boolean> = new Map()) =>
  (overrides.get(haveKey(l.key)) ?? l.have) || (overrides.get(stapleKey(l.key)) ?? l.staple);

/** Whether a line was removed from this list (and the house doesn't have it). Taps on their way to the server count. */
export const isRemovedLine = (l: Pick<ShoppingLine, 'key' | 'have' | 'staple' | 'removed'>, overrides: ReadonlyMap<string, boolean> = new Map()) =>
  !hasLine(l, overrides) && (overrides.get(removedKey(l.key)) ?? l.removed);

/** Lines and extras still to buy, out of all of them. Lines the house already has, or removed, don't count. */
export function remaining(list: Pick<ShoppingListResponse, 'groups' | 'extras'>, overrides: ReadonlyMap<string, boolean> = new Map()) {
  const lines = list.groups.flatMap((g) => g.lines).filter((l) => !hasLine(l, overrides) && !isRemovedLine(l, overrides));
  const all = [...lines.map((l) => overrides.get(lineKey(l.key)) ?? l.checked), ...list.extras.map((e) => overrides.get(extraKey(e.id)) ?? e.checked)];
  return { left: all.filter((c) => !c).length, total: all.length };
}

/** Keys for ticks waiting on the server, so a tap shows at once. */
export const lineKey = (key: string) => `line:${key}`;
export const extraKey = (id: number) => `extra:${id}`;
export const haveKey = (key: string) => `have:${key}`;
export const stapleKey = (key: string) => `staple:${key}`;
export const removedKey = (key: string) => `removed:${key}`;

/** "Cooking for 4", or the amounts as the recipes wrote them. */
export const servingsLabel = (servings: number | null) => (servings ? `Cooking for ${servings}` : 'Amounts as written');
