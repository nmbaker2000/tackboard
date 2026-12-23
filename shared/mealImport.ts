// Importing a recipe from a link (POST /api/meals/import). The result is a draft: nothing is saved
// until it's reviewed in the recipe sheet and saved with POST/PUT /api/meals/recipes.
import type { NewRecipe } from './meals.ts';

export type ImportedRecipe = NewRecipe & { tags: string[]; parsedFrom: 'jsonld' | 'claude' };

/** An import in progress. Poll GET /api/meals/import/:id while `working`; `status` says what it's waiting on. */
export type ImportJob =
  | { id: string; state: 'working'; status: string }
  | { id: string; state: 'done'; draft: ImportedRecipe }
  | { id: string; state: 'failed'; error: string };
