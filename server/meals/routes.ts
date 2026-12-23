import { Hono } from 'hono';
import { INGREDIENT_CATEGORIES, type Ingredient, type IngredientCategory, type NewPlannedMeal, type NewRecipe, type RecipeSource } from '../../shared/meals.ts';
import { isCalendarDay } from '../../shared/dates.ts';
import { dateParam as date, errorHandler, idParam as id } from '../http.ts';
import { normaliseAmount } from './ingredients.ts';
import { MealError, type MealStore } from './store.ts';

const SOURCES: RecipeSource[] = ['manual', 'jsonld', 'claude'];
const MAX_RANGE_DAYS = 62;
const MAX_INGREDIENTS = 100;
const MAX_STEPS = 100;

function optionalText(raw: unknown, name: string, max: number) {
  if (raw == null || raw === '') return undefined;
  if (typeof raw !== 'string') throw new MealError(`${name} must be text.`);
  const text = raw.trim();
  if (text.length > max) throw new MealError(`${name} is too long.`);
  return text || undefined;
}

/** Only http(s) links: the video link opens in a new tab, so nothing like `javascript:`. */
function optionalUrl(raw: unknown, name: string) {
  const text = optionalText(raw, name, 2000);
  if (!text) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new MealError(`${name} must be a link (https://…).`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new MealError(`${name} must be a link (https://…).`);
  return url.toString();
}

function textList(raw: unknown, name: string, maxItems: number, maxLength: number) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new MealError(`${name} must be a list.`);
  const list = raw.map((x) => optionalText(x, name, maxLength)).filter((x): x is string => Boolean(x));
  if (list.length > maxItems) throw new MealError(`Too many ${name.toLowerCase()}.`);
  return list;
}

function parseIngredient(raw: unknown, index: number): Ingredient {
  const i = (raw ?? {}) as Record<string, unknown>;
  const line = `Ingredient ${index + 1}`;
  const item = optionalText(i.item, `${line}'s item`, 120)?.toLowerCase().replace(/\s+/g, ' ');
  if (!item) throw new MealError(`${line} needs an item.`);
  let quantity: number | undefined;
  if (i.quantity != null && i.quantity !== '') {
    quantity = Number(i.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) throw new MealError(`${line}'s quantity must be a positive number.`);
  }
  const unit = optionalText(i.unit, `${line}'s unit`, 30);
  const category = (i.category ?? 'other') as IngredientCategory;
  if (!INGREDIENT_CATEGORIES.includes(category)) throw new MealError(`${line}'s category is unknown.`);
  const written = [quantity, unit, item].filter((x) => x != null && x !== '').join(' ');
  const rawLine = optionalText(i.raw, `${line}'s text`, 300) ?? written;
  // Stored in ml/g (or the unit as written) whatever the sheet showed, so the shopping list can add amounts up.
  const amount = normaliseAmount(quantity, unit);
  return { raw: rawLine, ...amount, item, category };
}

export function parseNewRecipe(body: unknown): NewRecipe {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = optionalText(b.name, 'Name', 120);
  if (!name) throw new MealError('Name is required.');

  let servings: number | undefined;
  if (b.servings != null && b.servings !== '') {
    servings = Number(b.servings);
    if (!Number.isInteger(servings) || servings < 1 || servings > 100) throw new MealError('Servings must be 1–100.');
  }

  if (b.ingredients != null && !Array.isArray(b.ingredients)) throw new MealError('Ingredients must be a list.');
  const ingredients = ((b.ingredients as unknown[] | undefined) ?? []).map(parseIngredient);
  if (ingredients.length > MAX_INGREDIENTS) throw new MealError('Too many ingredients.');

  const parsedFrom = (b.parsedFrom ?? 'manual') as RecipeSource;
  if (!SOURCES.includes(parsedFrom)) throw new MealError('Unknown recipe source.');

  const sourceUrl = optionalUrl(b.sourceUrl, 'Source link');
  const videoUrl = optionalUrl(b.videoUrl, 'Video link');
  const imageUrl = optionalUrl(b.imageUrl, 'Image link');
  const notes = optionalText(b.notes, 'Notes', 5000);

  return {
    name,
    ingredients,
    steps: textList(b.steps, 'Steps', MAX_STEPS, 2000),
    tags: textList(b.tags, 'Tags', 30, 40),
    parsedFrom,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(videoUrl ? { videoUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(servings != null ? { servings } : {}),
    ...(notes ? { notes } : {}),
  };
}

export function parsePlannedMeal(body: unknown): NewPlannedMeal {
  const b = (body ?? {}) as Record<string, unknown>;
  let recipeId: number | undefined;
  if (b.recipeId != null) {
    recipeId = Number(b.recipeId);
    if (!Number.isInteger(recipeId) || recipeId < 1) throw new MealError('Unknown recipe.');
  }
  const freeText = optionalText(b.freeText, 'Text', 120);
  const cookPersonId = optionalText(b.cookPersonId, 'Cook', 50);
  return { ...(recipeId != null ? { recipeId } : {}), ...(freeText ? { freeText } : {}), ...(cookPersonId ? { cookPersonId } : {}) };
}

const idParam = (raw: string) => id(raw, 'Unknown recipe.');
const dateParam = (raw: string | undefined, name: string) => date(raw, name, isCalendarDay);

const daysBetween = (start: string, end: string) => (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;

export function mealRoutes(store: MealStore) {
  const app = new Hono();

  app.onError(errorHandler('meals', 'Meal request failed'));

  app.get('/meals/recipes', (c) => c.json(store.list()));

  app.get('/meals/recipes/:id', (c) => c.json(store.get(idParam(c.req.param('id')))));

  app.post('/meals/recipes', async (c) => c.json(store.create(parseNewRecipe(await c.req.json())), 201));

  app.put('/meals/recipes/:id', async (c) => c.json(store.update(idParam(c.req.param('id')), parseNewRecipe(await c.req.json()))));

  app.delete('/meals/recipes/:id', (c) => {
    store.remove(idParam(c.req.param('id')));
    return c.body(null, 204);
  });

  app.get('/meals/plan', (c) => {
    const start = dateParam(c.req.query('start'), 'start');
    const end = dateParam(c.req.query('end'), 'end');
    const days = daysBetween(start, end);
    if (days <= 0 || days > MAX_RANGE_DAYS) throw new MealError(`end must be after start, at most ${MAX_RANGE_DAYS} days.`);
    return c.json({ meals: store.plan(start, end) });
  });

  // Set one day's dinner. Neither a recipe nor text clears the day (204).
  app.put('/meals/plan/:date', async (c) => {
    const date = dateParam(c.req.param('date'), 'date');
    const meal = store.setPlan(date, parsePlannedMeal(await c.req.json().catch(() => ({}))));
    return meal ? c.json(meal) : c.body(null, 204);
  });

  app.delete('/meals/plan/:date', (c) => {
    store.clearPlan(dateParam(c.req.param('date'), 'date'));
    return c.body(null, 204);
  });

  return app;
}
