// Shopping list types shared by the server API and the web app. A list covers one shopping trip: `days` days from `start`.
import type { IngredientCategory } from './meals.ts';

/** One planned dinner a shopping line came from. */
export type ShoppingSource = { date: string; recipeId: number; recipeName: string };

export type ShoppingLine = {
  /** Stable per item ("yellow onion"): ticks are saved under it, so they survive the plan changing. */
  key: string;
  /** Canonical item name, lowercase. */
  item: string;
  /** The aisle it's grouped under: the family's pick for this trip, or else the recipes' category. */
  category: IngredientCategory;
  /** Amounts that couldn't be added together, each already formatted ("2 cups", "1 can"). Empty when no line gave one. */
  amounts: string[];
  /** The whole line, as exported: "2 cups + 1 can chicken broth", "3 yellow onions", "salt". */
  text: string;
  sources: ShoppingSource[];
  checked: boolean;
  /** Taken off this list because the house already has it. Left out of the export and the count. */
  have: boolean;
  /** A pantry staple the house always has (salt, olive oil): off every list, like `have`. */
  staple: boolean;
  /** The family's own wording for the line ("1 big bag of onions"), shown and exported instead of `text`. Null: `text`. */
  custom: string | null;
  /** Taken off the list for this trip without being bought or already had. Left out of the export and the count. */
  removed: boolean;
};

export type ShoppingGroup = { category: IngredientCategory; lines: ShoppingLine[] };

/** Something to buy that isn't in a recipe. It shows in its aisle's group, alongside the recipe lines. */
export type ShoppingExtra = { id: number; text: string; checked: boolean; category: IngredientCategory };

/**
 * The days one shop covers, which both the dinner plan and the shopping list follow. When a trip ends the next one
 * starts the day after, the same length. Without a saved trip it's Monday to Sunday.
 */
export type ShoppingTrip = { start: string; days: number };

export const MAX_TRIP_DAYS = 31;

export type ShoppingListResponse = ShoppingTrip & {
  /** Household "cooking for" servings; recipes that say how many they serve are scaled to it. Null: amounts as written. */
  servings: number | null;
  groups: ShoppingGroup[];
  extras: ShoppingExtra[];
};
