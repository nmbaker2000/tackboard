import type { Ingredient, IngredientCategory, NewRecipe, Recipe } from '../../../../shared/meals.ts';
import { useQuery } from '../../api.ts';
import { kitchenAmount } from './units.ts';

const RECIPE_POLL_MS = 5 * 60_000;

export function useRecipes() {
  const q = useQuery<Recipe[]>('/meals/recipes', RECIPE_POLL_MS);
  return { ...q, recipes: q.data ?? [] };
}

/** Recipes matching every word of `query`, in the name, ingredients, tags or notes. Order is kept. */
export function filterRecipes(recipes: Recipe[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return recipes;
  return recipes.filter((r) => {
    const text = [r.name, ...r.ingredients.map((i) => i.item), ...r.tags, r.notes ?? ''].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "6 ingredients · 4 steps · Serves 4". */
export function describeRecipe(r: Recipe) {
  return [
    r.ingredients.length ? plural(r.ingredients.length, 'ingredient') : 'No ingredients',
    r.steps.length ? plural(r.steps.length, 'step') : null,
    r.servings ? `Serves ${r.servings}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** An ingredient line being edited. Fields are strings so half-typed numbers survive. */
export type IngredientDraft = {
  /** The original line, kept only while the line is untouched (an imported recipe's wording). */
  raw?: string;
  quantity: string;
  unit: string;
  item: string;
  category: IngredientCategory;
};

export type RecipeDraft = {
  name: string;
  servings: string;
  ingredients: IngredientDraft[];
  steps: string[];
  sourceUrl: string;
  videoUrl: string;
  notes: string;
};

export const emptyIngredient = (): IngredientDraft => ({ quantity: '', unit: '', item: '', category: 'other' });

export function toDraft(r?: NewRecipe): RecipeDraft {
  return {
    name: r?.name ?? '',
    servings: r?.servings ? String(r.servings) : '',
    // Shown in kitchen units ("1 tsp"); the server stores them as ml/g again on save.
    ingredients: (r?.ingredients ?? []).map((i) => ({ raw: i.raw, ...kitchenAmount(i.quantity, i.unit), item: i.item, category: i.category })),
    steps: r?.steps ?? [],
    sourceUrl: r?.sourceUrl ?? '',
    videoUrl: r?.videoUrl ?? '',
    notes: r?.notes ?? '',
  };
}

/** The body for POST/PUT `/meals/recipes`. Blank ingredient lines and steps are dropped; the server validates the rest. */
export function fromDraft(d: RecipeDraft, base?: Pick<NewRecipe, 'imageUrl' | 'tags' | 'parsedFrom'>): NewRecipe {
  const ingredients: Ingredient[] = d.ingredients
    .filter((i) => i.item.trim())
    .map((i) => {
      const quantity = parseQuantity(i.quantity);
      const unit = i.unit.trim();
      const item = i.item.trim();
      const raw = i.raw ?? [i.quantity.trim(), unit, item].filter(Boolean).join(' ');
      return { raw, ...(quantity != null ? { quantity } : {}), ...(unit ? { unit } : {}), item, category: i.category };
    });
  const servings = d.servings.trim() ? Number(d.servings) : undefined;
  return {
    name: d.name.trim(),
    ingredients,
    steps: d.steps.map((s) => s.trim()).filter(Boolean),
    ...(servings != null ? { servings } : {}),
    ...(d.sourceUrl.trim() ? { sourceUrl: d.sourceUrl.trim() } : {}),
    ...(d.videoUrl.trim() ? { videoUrl: d.videoUrl.trim() } : {}),
    ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
    // Not editable here yet; keep what the saved recipe or an import set.
    ...(base?.imageUrl ? { imageUrl: base.imageUrl } : {}),
    ...(base ? { tags: base.tags, parsedFrom: base.parsedFrom } : {}),
  };
}

const VULGAR: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

/** "2", "1.5", "1,5", "1/2", "1 1/2", "1½" → a number. Blank → undefined. Anything else → NaN. */
export function parseQuantity(text: string): number | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return undefined;
  const m = /^(?:(\d+(?:\.\d+)?)\s*)?(?:(\d+)\/(\d+)|([½⅓⅔¼¾⅛]))?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[4])) return NaN;
  const whole = m[1] ? Number(m[1]) : 0;
  const fraction = m[2] ? Number(m[2]) / Number(m[3]) : m[4] ? VULGAR[m[4]] : 0;
  return Math.round((whole + fraction) * 1000) / 1000;
}

/** Why the draft can't be saved yet, or null. */
export function draftProblem(d: RecipeDraft) {
  if (!d.name.trim()) return 'Give it a name.';
  const bad = d.ingredients.find((i) => i.item.trim() && Number.isNaN(parseQuantity(i.quantity) ?? 0));
  if (bad) return `“${bad.quantity}” isn’t an amount for ${bad.item.trim()}. Try 2, 1.5 or 1 1/2.`;
  if (d.ingredients.some((i) => !i.item.trim() && (i.quantity.trim() || i.unit.trim()))) return 'Every ingredient needs an item.';
  if (d.servings.trim() && !/^\d+$/.test(d.servings.trim())) return 'Servings must be a whole number.';
  return null;
}

/** A link that's safe to open in a new tab (http or https), or null. */
export function openableUrl(text: string) {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
