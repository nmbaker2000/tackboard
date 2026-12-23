// Asking the AI to find recipes online (POST /api/meals/search). The options are only links:
// "Add" on one runs the normal import (POST /api/meals/import) to make a draft.

export type RecipeOption = { name: string; url: string; why: string };

/** GET /api/meals/search. Not every AI can search the web (docs/ai.md). */
export type SearchAvailability = { available: boolean };

/** A search in progress. Poll GET /api/meals/search/:id while `working`; `status` says where it is in the AI's queue. */
export type SearchJob =
  | { id: string; state: 'working'; status: string; /** Jobs ahead in the AI's queue: 0 once it's running. */ ahead: number }
  | { id: string; state: 'done'; query: string; options: RecipeOption[] }
  | { id: string; state: 'failed'; error: string };
