import { Hono } from 'hono';
import { INGREDIENT_CATEGORIES, type IngredientCategory } from '../../shared/meals.ts';
import { MAX_TRIP_DAYS, type ShoppingTrip } from '../../shared/shopping.ts';
import { isCalendarDay, ymd } from '../../shared/dates.ts';
import { dateParam as date, errorHandler, idParam as id, jsonObject } from '../http.ts';
import { exportLines } from './shopping.ts';
import type { ShoppingStore } from './shoppingStore.ts';
import { MealError } from './store.ts';

const MAX_EXTRA = 120;
const MAX_KEY = 120;

const dateParam = (raw: unknown, name: string) => date(raw, name, isCalendarDay);

function daysParam(raw: unknown) {
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > MAX_TRIP_DAYS) throw new MealError(`A trip is 1–${MAX_TRIP_DAYS} days.`);
  return days;
}

/** `?start=&days=`, or the current trip when left out. */
function tripParams(start: unknown, days: unknown, current: () => ShoppingTrip): ShoppingTrip {
  if (start == null || start === '') return current();
  return { start: dateParam(start, 'start'), days: days == null || days === '' ? 7 : daysParam(days) };
}

/** Which list a write is for: `start`, or the current trip's. */
const startParam = (raw: unknown, current: () => ShoppingTrip) => (raw == null || raw === '' ? current().start : dateParam(raw, 'start'));

const idParam = (raw: string) => id(raw, 'That item is no longer on the list.');

/** Item wording typed by the family, tidied: "  2  bags   onions " → "2 bags onions". */
function itemText(raw: unknown) {
  const text = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!text) throw new MealError('Type something to add.');
  if (text.length > MAX_EXTRA) throw new MealError('That is too long.');
  return text;
}

function categoryBody(raw: unknown): IngredientCategory {
  if (typeof raw !== 'string' || !(INGREDIENT_CATEGORIES as readonly string[]).includes(raw)) throw new MealError('That aisle is unknown.');
  return raw as IngredientCategory;
}

function checkedBody(raw: unknown) {
  if (typeof raw !== 'boolean') throw new MealError('checked must be true or false.');
  return raw;
}

/** Shopping list routes. Errors use the same `{ error }` shape as the other meal routes. */
export function shoppingRoutes(store: ShoppingStore, now: () => Date = () => new Date()) {
  const app = new Hono();

  app.onError(errorHandler('shopping', 'Shopping list request failed'));

  // Today on the server's clock (the household PC, so the household's time zone).
  const current = () => store.trip(ymd(now()));
  const listFor = (q: (name: string) => string | undefined) => store.list(tripParams(q('start'), q('days'), current));

  // The saved shopping trip both the plan and the list follow: { start, days }.
  app.get('/meals/trip', (c) => c.json(current()));
  app.put('/meals/trip', async (c) => {
    const b = await jsonObject(c);
    const trip = { start: dateParam(b.start, 'start'), days: daysParam(b.days) };
    store.setTrip(trip, ymd(now()));
    return c.json(current());
  });

  app.get('/meals/shopping', (c) => c.json(listFor((n) => c.req.query(n))));

  // For the "Groceries" Apple Shortcut (docs/shortcut.md): the current trip, one item per line, ticked and had items left out.
  app.get('/meals/shopping/export.txt', (c) => {
    const list = listFor((n) => c.req.query(n));
    const lines = exportLines(list.groups, list.extras);
    c.header('Cache-Control', 'no-store');
    return c.text(lines.length ? `${lines.join('\n')}\n` : '');
  });

  const lineKey = (raw: unknown) => {
    const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!key || key.length > MAX_KEY) throw new MealError('key is required.');
    return key;
  };

  // Tick a generated line on or off: { start, key, checked }.
  app.put('/meals/shopping/checked', async (c) => {
    const b = await jsonObject(c);
    store.setChecked(startParam(b.start, current), lineKey(b.key), checkedBody(b.checked));
    return c.body(null, 204);
  });

  // Take a generated line off the list because the house has it, or put it back: { start, key, have }.
  app.put('/meals/shopping/have', async (c) => {
    const b = await jsonObject(c);
    if (typeof b.have !== 'boolean') throw new MealError('have must be true or false.');
    store.setHave(startParam(b.start, current), lineKey(b.key), b.have);
    return c.body(null, 204);
  });

  // Pantry staples the house always has: never on the list. PUT { item, staple } adds or removes one.
  app.get('/meals/staples', (c) => c.json({ staples: store.staples() }));
  app.put('/meals/staples', async (c) => {
    const b = await jsonObject(c);
    if (typeof b.staple !== 'boolean') throw new MealError('staple must be true or false.');
    const item = typeof b.item === 'string' ? b.item.trim().replace(/\s+/g, ' ').toLowerCase() : '';
    if (!item) throw new MealError('Type something to add.');
    if (item.length > MAX_KEY) throw new MealError('That is too long.');
    store.setStaple(item, b.staple);
    return c.json({ staples: store.staples() });
  });

  // Reword a generated line, move it to another aisle or take it off the list:
  // { start, key, text?: string | null, category?: string | null, removed?: boolean }.
  // An empty `text`, or null, goes back to the recipe's wording; a null `category` to the recipes' aisle.
  app.put('/meals/shopping/edit', async (c) => {
    const b = await jsonObject(c);
    const changes: { text?: string | null; removed?: boolean; category?: IngredientCategory | null } = {};
    if (b.text !== undefined) changes.text = b.text == null || (typeof b.text === 'string' && !b.text.trim()) ? null : itemText(b.text);
    if (b.category !== undefined) changes.category = b.category == null ? null : categoryBody(b.category);
    if (b.removed !== undefined) {
      if (typeof b.removed !== 'boolean') throw new MealError('removed must be true or false.');
      changes.removed = b.removed;
    }
    store.editLine(startParam(b.start, current), lineKey(b.key), changes);
    return c.body(null, 204);
  });

  // Household "cooking for" servings: { servings: 1–20 | null }.
  app.put('/meals/shopping/servings', async (c) => {
    const b = await jsonObject(c);
    let servings: number | null = null;
    if (b.servings != null) {
      servings = Number(b.servings);
      if (!Number.isInteger(servings) || servings < 1 || servings > 20) throw new MealError('Servings must be 1–20.');
    }
    store.setServings(servings);
    return c.json({ servings });
  });

  // Something to buy that isn't in a recipe: { start, text, category? }. Without a category the aisle is guessed.
  app.post('/meals/shopping/extras', async (c) => {
    const b = await jsonObject(c);
    const week = startParam(b.start, current);
    const category = b.category == null || b.category === '' ? undefined : categoryBody(b.category);
    return c.json(store.addExtra(week, itemText(b.text), category), 201);
  });

  // Tick an extra on or off, rename it and/or move it to another aisle: { checked?, text?, category? }.
  app.put('/meals/shopping/extras/:id', async (c) => {
    const b = await jsonObject(c);
    const changes: { checked?: boolean; text?: string; category?: IngredientCategory } = {};
    if (b.checked !== undefined) changes.checked = checkedBody(b.checked);
    if (b.text !== undefined) changes.text = itemText(b.text);
    if (b.category !== undefined) changes.category = categoryBody(b.category);
    if (!Object.keys(changes).length) throw new MealError('Nothing to change.');
    return c.json(store.updateExtra(idParam(c.req.param('id')), changes));
  });

  app.delete('/meals/shopping/extras/:id', (c) => {
    store.removeExtra(idParam(c.req.param('id')));
    return c.body(null, 204);
  });

  return app;
}
