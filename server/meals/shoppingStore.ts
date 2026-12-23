import { and, asc, eq } from 'drizzle-orm';
import { INGREDIENT_CATEGORIES, type IngredientCategory } from '../../shared/meals.ts';
import type { ShoppingExtra, ShoppingLine, ShoppingListResponse, ShoppingTrip } from '../../shared/shopping.ts';
import type { Db } from '../db/index.ts';
import { shoppingChecked, shoppingEdits, shoppingExtras, shoppingHave } from '../db/schema.ts';
import { getSetting, setSetting } from '../settings.ts';
import { guessCategory } from './ingredients.ts';
import { buildShoppingList, type ShoppingMeal } from './shopping.ts';
import { MealError, MealStore } from './store.ts';

type DrizzleDb = Db['db'];

const SERVINGS_KEY = 'meals.servings';
const TRIP_KEY = 'meals.trip';
const STAPLES_KEY = 'meals.staples';

/** A YYYY-MM-DD date plus `days`, as YYYY-MM-DD. */
export const addDaysYmd = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The Monday on or before a YYYY-MM-DD date. */
export function mondayOfYmd(ymd: string) {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return addDaysYmd(ymd, -((day + 6) % 7));
}

const extraColumns = { id: shoppingExtras.id, text: shoppingExtras.text, checked: shoppingExtras.checked, category: shoppingExtras.category };

/** An extra as the API shows it. One added before extras had an aisle gets a guess from its text. */
const toExtra = (row: { id: number; text: string; checked: boolean; category: IngredientCategory | null }): ShoppingExtra => ({
  ...row,
  category: row.category ?? guessCategory(row.text.toLowerCase()),
});

export class ShoppingStore {
  private meals: MealStore;

  constructor(private db: DrizzleDb) {
    this.meals = new MealStore(db);
  }

  servings(): number | null {
    return getSetting<number | null>(this.db, SERVINGS_KEY, null);
  }

  setServings(servings: number | null) {
    setSetting(this.db, SERVINGS_KEY, servings);
  }

  /** Items the house always has, by item key ("salt", "olive oil"), A–Z. They never show as something to buy. */
  staples(): string[] {
    return getSetting<string[]>(this.db, STAPLES_KEY, []);
  }

  /** Adds or removes a pantry staple. */
  setStaple(item: string, staple: boolean) {
    const rest = this.staples().filter((s) => s !== item);
    setSetting(this.db, STAPLES_KEY, staple ? [...rest, item].sort((a, b) => a.localeCompare(b)) : rest);
  }

  /**
   * The trip `today` falls in. A saved trip that has ended rolls on to the next one of the same length, so setting
   * "10 days from Thursday" once keeps working. Without one it's this week, Monday to Sunday.
   */
  trip(today: string): ShoppingTrip {
    const saved = getSetting<ShoppingTrip | null>(this.db, TRIP_KEY, null);
    if (!saved) return { start: mondayOfYmd(today), days: 7 };
    const behind = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${saved.start}T00:00:00Z`)) / 86_400_000);
    const trips = behind >= saved.days ? Math.floor(behind / saved.days) : 0;
    return { start: addDaysYmd(saved.start, trips * saved.days), days: saved.days };
  }

  /**
   * Saves the trip. When it starts on a different day from the current one, that list's ticks, extras, edits and
   * "have it"s move with it, so changing the dates doesn't lose what's already been ticked or added.
   */
  setTrip(trip: ShoppingTrip, today: string) {
    const from = this.trip(today).start;
    setSetting(this.db, TRIP_KEY, trip);
    if (from === trip.start) return;
    this.db.transaction((tx) => {
      tx.update(shoppingExtras).set({ weekStart: trip.start }).where(eq(shoppingExtras.weekStart, from)).run();
      for (const table of [shoppingChecked, shoppingHave]) {
        const keys = tx.select({ itemKey: table.itemKey }).from(table).where(eq(table.weekStart, from)).all();
        if (keys.length) tx.insert(table).values(keys.map((k) => ({ weekStart: trip.start, itemKey: k.itemKey }))).onConflictDoNothing().run();
        tx.delete(table).where(eq(table.weekStart, from)).run();
      }
      const edits = tx.select().from(shoppingEdits).where(eq(shoppingEdits.weekStart, from)).all();
      if (edits.length) tx.insert(shoppingEdits).values(edits.map((e) => ({ ...e, weekStart: trip.start }))).onConflictDoNothing().run();
      tx.delete(shoppingEdits).where(eq(shoppingEdits.weekStart, from)).run();
    });
  }

  /** The trip's planned dinners that use a recipe, with its ingredients. Free-text days ("leftovers") add nothing. */
  private plannedMeals({ start, days }: ShoppingTrip): ShoppingMeal[] {
    const recipes = new Map<number, ReturnType<MealStore['get']> | null>();
    const meals: ShoppingMeal[] = [];
    for (const planned of this.meals.plan(start, addDaysYmd(start, days))) {
      if (planned.recipeId == null) continue;
      if (!recipes.has(planned.recipeId)) {
        try {
          recipes.set(planned.recipeId, this.meals.get(planned.recipeId));
        } catch (err) {
          if (!(err instanceof MealError)) throw err;
          recipes.set(planned.recipeId, null);
        }
      }
      const recipe = recipes.get(planned.recipeId);
      if (!recipe) continue;
      meals.push({
        date: planned.date,
        recipeId: recipe.id,
        recipeName: recipe.name,
        ...(recipe.servings != null ? { recipeServings: recipe.servings } : {}),
        ingredients: recipe.ingredients,
      });
    }
    return meals;
  }

  list(trip: ShoppingTrip): ShoppingListResponse {
    const servings = this.servings();
    const keys = (table: typeof shoppingChecked | typeof shoppingHave) =>
      new Set(this.db.select({ key: table.itemKey }).from(table).where(eq(table.weekStart, trip.start)).all().map((r) => r.key));
    const checked = keys(shoppingChecked);
    const have = keys(shoppingHave);
    const staples = new Set(this.staples());
    const edits = new Map(this.db.select().from(shoppingEdits).where(eq(shoppingEdits.weekStart, trip.start)).all().map((e) => [e.itemKey, e]));
    // Lines the family moved to another aisle regroup there, staying A–Z within each group.
    const byCategory = new Map<IngredientCategory, ShoppingLine[]>();
    for (const l of buildShoppingList(this.plannedMeals(trip), servings).flatMap((g) => g.lines)) {
      const edit = edits.get(l.key);
      const category = edit?.category ?? l.category;
      const line = {
        ...l,
        category,
        checked: checked.has(l.key),
        have: have.has(l.key),
        staple: staples.has(l.key),
        custom: edit?.text ?? null,
        removed: edit?.removed ?? false,
      };
      byCategory.set(category, [...(byCategory.get(category) ?? []), line]);
    }
    const groups = INGREDIENT_CATEGORIES.filter((c) => byCategory.has(c)).map((category) => ({
      category,
      lines: byCategory.get(category)!.sort((a, b) => a.item.localeCompare(b.item)),
    }));
    return { ...trip, servings, groups, extras: this.extras(trip.start) };
  }

  extras(weekStart: string): ShoppingExtra[] {
    return this.db.select(extraColumns).from(shoppingExtras).where(eq(shoppingExtras.weekStart, weekStart)).orderBy(asc(shoppingExtras.id)).all().map(toExtra);
  }

  /** Adds an extra to an aisle; without one, the aisle is guessed from the text. */
  addExtra(weekStart: string, text: string, category?: IngredientCategory): ShoppingExtra {
    const row = this.db
      .insert(shoppingExtras)
      .values({ weekStart, text, category: category ?? guessCategory(text.toLowerCase()) })
      .returning(extraColumns)
      .get();
    return toExtra(row);
  }

  /** Ticks an extra on or off, renames it and/or moves it to another aisle. */
  updateExtra(id: number, changes: { checked?: boolean; text?: string; category?: IngredientCategory }): ShoppingExtra {
    const row = this.db.update(shoppingExtras).set(changes).where(eq(shoppingExtras.id, id)).returning(extraColumns).get();
    if (!row) throw new MealError('That item is no longer on the list.', 404);
    return toExtra(row);
  }

  removeExtra(id: number) {
    this.db.delete(shoppingExtras).where(eq(shoppingExtras.id, id)).run();
  }

  /** Ticks a generated line on or off for the trip starting `weekStart`, by its item key. */
  setChecked(weekStart: string, itemKey: string, checked: boolean) {
    this.mark(shoppingChecked, weekStart, itemKey, checked);
  }

  /** Takes a generated line off the trip's list because the house has it, or puts it back. */
  setHave(weekStart: string, itemKey: string, have: boolean) {
    this.mark(shoppingHave, weekStart, itemKey, have);
  }

  /**
   * Changes a generated line for the trip: `text` is the family's own wording (null goes back to the recipe's),
   * `removed` takes it off the list or puts it back, `category` moves it to another aisle (null goes back to the
   * recipes'). Fields left out stay as they were.
   */
  editLine(weekStart: string, itemKey: string, changes: { text?: string | null; removed?: boolean; category?: IngredientCategory | null }) {
    const where = and(eq(shoppingEdits.weekStart, weekStart), eq(shoppingEdits.itemKey, itemKey));
    const old = this.db.select().from(shoppingEdits).where(where).get();
    const next = {
      text: changes.text !== undefined ? changes.text : (old?.text ?? null),
      removed: changes.removed ?? old?.removed ?? false,
      category: changes.category !== undefined ? changes.category : (old?.category ?? null),
    };
    if (next.text == null && !next.removed && next.category == null) this.db.delete(shoppingEdits).where(where).run();
    else this.db.insert(shoppingEdits).values({ weekStart, itemKey, ...next }).onConflictDoUpdate({ target: [shoppingEdits.weekStart, shoppingEdits.itemKey], set: next }).run();
  }

  private mark(table: typeof shoppingChecked | typeof shoppingHave, weekStart: string, itemKey: string, on: boolean) {
    if (on) this.db.insert(table).values({ weekStart, itemKey }).onConflictDoNothing().run();
    else this.db.delete(table).where(and(eq(table.weekStart, weekStart), eq(table.itemKey, itemKey))).run();
  }
}
