import { and, asc, eq, gte, inArray, lt, type SQL } from 'drizzle-orm';
import type { Ingredient, NewPlannedMeal, NewRecipe, PlannedMeal, Recipe } from '../../shared/meals.ts';
import type { Db } from '../db/index.ts';
import { mealPlan, recipeIngredients, recipes } from '../db/schema.ts';
import { HttpError } from '../http.ts';

type DrizzleDb = Db['db'];

export class MealError extends HttpError<400 | 404> {}

function toIngredient(row: typeof recipeIngredients.$inferSelect): Ingredient {
  return {
    raw: row.raw,
    ...(row.quantity != null ? { quantity: row.quantity } : {}),
    ...(row.unit ? { unit: row.unit } : {}),
    item: row.item,
    category: row.category,
  };
}

function toRecipe(row: typeof recipes.$inferSelect, ingredients: Ingredient[]): Recipe {
  return {
    id: row.id,
    name: row.name,
    ...(row.sourceUrl ? { sourceUrl: row.sourceUrl } : {}),
    ...(row.videoUrl ? { videoUrl: row.videoUrl } : {}),
    ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
    ...(row.servings != null ? { servings: row.servings } : {}),
    ingredients,
    steps: row.steps,
    ...(row.notes ? { notes: row.notes } : {}),
    tags: row.tags,
    parsedFrom: row.parsedFrom,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function recipeColumns(r: NewRecipe) {
  return {
    name: r.name,
    sourceUrl: r.sourceUrl ?? null,
    videoUrl: r.videoUrl ?? null,
    imageUrl: r.imageUrl ?? null,
    servings: r.servings ?? null,
    steps: r.steps,
    notes: r.notes ?? null,
    tags: r.tags ?? [],
    parsedFrom: r.parsedFrom ?? 'manual',
  };
}

export class MealStore {
  constructor(private db: DrizzleDb) {}

  private ingredientsFor(ids: number[]) {
    const byRecipe = new Map<number, Ingredient[]>();
    if (!ids.length) return byRecipe;
    const rows = this.db
      .select()
      .from(recipeIngredients)
      .where(inArray(recipeIngredients.recipeId, ids))
      .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.position))
      .all();
    for (const row of rows) {
      const list = byRecipe.get(row.recipeId) ?? [];
      list.push(toIngredient(row));
      byRecipe.set(row.recipeId, list);
    }
    return byRecipe;
  }

  private writeIngredients(tx: Pick<DrizzleDb, 'insert' | 'delete'>, recipeId: number, ingredients: Ingredient[]) {
    tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId)).run();
    if (!ingredients.length) return;
    tx.insert(recipeIngredients)
      .values(
        ingredients.map((i, position) => ({
          recipeId,
          position,
          raw: i.raw,
          quantity: i.quantity ?? null,
          unit: i.unit ?? null,
          item: i.item,
          category: i.category,
        })),
      )
      .run();
  }

  list(): Recipe[] {
    const rows = this.db.select().from(recipes).orderBy(recipes.name).all();
    const ingredients = this.ingredientsFor(rows.map((r) => r.id));
    return rows.map((r) => toRecipe(r, ingredients.get(r.id) ?? []));
  }

  get(id: number): Recipe {
    const row = this.db.select().from(recipes).where(eq(recipes.id, id)).get();
    if (!row) throw new MealError('That recipe no longer exists.', 404);
    return toRecipe(row, this.ingredientsFor([id]).get(id) ?? []);
  }

  create(recipe: NewRecipe): Recipe {
    const id = this.db.transaction((tx) => {
      const row = tx.insert(recipes).values(recipeColumns(recipe)).returning({ id: recipes.id }).get();
      this.writeIngredients(tx, row.id, recipe.ingredients);
      return row.id;
    });
    return this.get(id);
  }

  update(id: number, recipe: NewRecipe): Recipe {
    this.db.transaction((tx) => {
      const row = tx
        .update(recipes)
        .set({ ...recipeColumns(recipe), updatedAt: new Date() })
        .where(eq(recipes.id, id))
        .returning({ id: recipes.id })
        .get();
      if (!row) throw new MealError('That recipe no longer exists.', 404);
      this.writeIngredients(tx, id, recipe.ingredients);
    });
    return this.get(id);
  }

  remove(id: number) {
    this.db.delete(recipes).where(eq(recipes.id, id)).run();
  }

  /** Planned dinners from `start` (inclusive) to `end` (exclusive), by date. */
  plan(start: string, end: string): PlannedMeal[] {
    return this.planWhere(and(gte(mealPlan.date, start), lt(mealPlan.date, end)));
  }

  private planWhere(where: SQL | undefined): PlannedMeal[] {
    return this.db
      .select({ plan: mealPlan, recipeName: recipes.name })
      .from(mealPlan)
      .leftJoin(recipes, eq(mealPlan.recipeId, recipes.id))
      .where(where)
      .orderBy(mealPlan.date)
      .all()
      .map(({ plan, recipeName }) => ({
        date: plan.date,
        ...(plan.recipeId != null ? { recipeId: plan.recipeId } : {}),
        ...(recipeName ? { recipeName } : {}),
        ...(plan.freeText ? { freeText: plan.freeText } : {}),
        ...(plan.cookPersonId ? { cookPersonId: plan.cookPersonId } : {}),
      }));
  }

  /** Someone was removed: planned dinners keep the meal, without a cook. */
  clearCook(personId: string) {
    this.db.update(mealPlan).set({ cookPersonId: null }).where(eq(mealPlan.cookPersonId, personId)).run();
  }

  /** Sets one day's dinner. A meal with neither a recipe nor text clears the day. Returns the day, or null when cleared. */
  setPlan(date: string, meal: NewPlannedMeal): PlannedMeal | null {
    if (meal.recipeId == null && !meal.freeText) {
      this.clearPlan(date);
      return null;
    }
    if (meal.recipeId != null) this.get(meal.recipeId);
    const values = { recipeId: meal.recipeId ?? null, freeText: meal.freeText ?? null, cookPersonId: meal.cookPersonId ?? null };
    this.db
      .insert(mealPlan)
      .values({ date, ...values })
      .onConflictDoUpdate({ target: mealPlan.date, set: values })
      .run();
    return this.planWhere(eq(mealPlan.date, date))[0] ?? null;
  }

  clearPlan(date: string) {
    this.db.delete(mealPlan).where(eq(mealPlan.date, date)).run();
  }
}
