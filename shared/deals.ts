// Grocery deal types shared by the server API and the web app. See docs/adding-a-grocery-store.md.

/** A store adapter's id (server/meals/deals/adapter.ts), like 'xstore'. */
export type DealStoreId = string;

/** A store as `GET /meals/deals/stores` describes it: its name, when it's checked and what it needs in data/.env. */
export type DealStoreInfo = {
  id: DealStoreId;
  name: string;
  /** Finishes "<name> is checked …": "Wednesday mornings". */
  schedule: string;
  /** False while a required value is missing from data/.env. */
  configured: boolean;
  config: { env: string; description: string; required: boolean; set: boolean }[];
};

/** Where a row came from: the store's own site, a flyer site such as Flipp, or Claude reading the deals page (a fallback). */
export type DealSource = 'api' | 'flipp' | 'claude';

/** How the last run for a store ended. `unchanged`: the store's ads were the same, so nothing was refetched. `stale`: the source still showed last week's ad. */
export type DealFetchOutcome = 'ok' | 'unchanged' | 'stale' | 'error' | 'blocked';

export type DealStoreStatus = {
  store: DealStoreId;
  label: string;
  lastRunAt?: string;
  lastOkAt?: string;
  outcome?: DealFetchOutcome;
  error?: string;
  /** Deals saved by the last good fetch. */
  itemCount: number;
};

export type DealsStatusResponse = {
  /** `deals.enabled`. Off by default; nothing fetches while it's off. */
  enabled: boolean;
  /** Stores being fetched right now. */
  running: DealStoreId[];
  stores: DealStoreStatus[];
};

/** A deal as the Catalogue and Shopping List show it. */
export type DealRef = { store: DealStoreId; title: string; priceText: string; loyaltyPriceText?: string };

/** Why a recipe is good this week: its main ingredients on sale, with the deals. */
export type RecipeDeals = { score: number; items: { item: string; deals: DealRef[] }[] };

export type DealMatchesResponse = {
  enabled: boolean;
  /** Canonical ingredient item → this week's deals for it. */
  items: Record<string, DealRef[]>;
  /** Recipe id → its main ingredients on sale. Only recipes with at least one. */
  recipes: Record<string, RecipeDeals>;
};
