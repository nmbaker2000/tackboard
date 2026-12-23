// Asking Claude to find recipes online (POST /api/meals/search). The options are only links:
// "Add" on one runs the normal import (POST /api/meals/import) to make a draft.

export type RecipeOption = { name: string; url: string; why: string };

/** A search in progress. Poll GET /api/meals/search/:id while `working`; `status` says where it is in Claude's queue. */
export type SearchJob =
  | { id: string; state: 'working'; status: string; /** Jobs ahead in Claude's queue: 0 once it's running. */ ahead: number }
  | { id: string; state: 'done'; query: string; options: RecipeOption[] }
  | { id: string; state: 'failed'; error: string };
