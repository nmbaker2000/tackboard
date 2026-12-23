// Meal types shared by the server API and the web app. Dinner only. Dates are 'YYYY-MM-DD' in the household's time zone.

export const INGREDIENT_CATEGORIES = ['produce', 'bakery', 'pantry', 'meat', 'dairy', 'frozen', 'other'] as const;
export type IngredientCategory = (typeof INGREDIENT_CATEGORIES)[number];

/** How a recipe got into the catalogue. */
export type RecipeSource = 'manual' | 'jsonld' | 'claude';

export type Ingredient = {
  /** The line as written ("1 1/2 cups diced yellow onion"). */
  raw: string;
  quantity?: number;
  /** Normalised (`g`, `ml`, `count`), or as written when the unit is unknown. */
  unit?: string;
  /** Canonical: lowercase, singular ("yellow onion"). Lines with the same item merge on the shopping list. */
  item: string;
  category: IngredientCategory;
};

export type Recipe = {
  id: number;
  name: string;
  sourceUrl?: string;
  /** A link to a video (TikTok etc.). Never a stored file. */
  videoUrl?: string;
  imageUrl?: string;
  servings?: number;
  ingredients: Ingredient[];
  steps: string[];
  notes?: string;
  tags: string[];
  parsedFrom: RecipeSource;
  createdAt: string;
  updatedAt: string;
};

export type NewRecipe = Omit<Recipe, 'id' | 'createdAt' | 'updatedAt' | 'tags' | 'parsedFrom'> & {
  tags?: string[];
  parsedFrom?: RecipeSource;
};

/** One day's dinner: a recipe from the catalogue or free text ("leftovers", "out"). */
export type PlannedMeal = {
  date: string;
  recipeId?: number;
  /** Filled in by the server from `recipeId`, for display. */
  recipeName?: string;
  freeText?: string;
  cookPersonId?: string;
};

export type NewPlannedMeal = Pick<PlannedMeal, 'recipeId' | 'freeText' | 'cookPersonId'>;

export type MealPlanResponse = { meals: PlannedMeal[] };
