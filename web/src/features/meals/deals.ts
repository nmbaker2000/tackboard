// Grocery deals in the Meals screen: the "On sale this week" badge, the "Good this week" sort and the
// deal under a Shopping List line. A failed or switched-off deals fetch just means no badges.
import type { DealMatchesResponse, DealRef, DealStoreInfo, RecipeDeals } from '../../../../shared/deals.ts';
import type { Recipe } from '../../../../shared/meals.ts';
import { useMemo } from 'react';
import { useQuery } from '../../api.ts';

const DEALS_POLL_MS = 10 * 60_000;

export function useDealMatches() {
  const q = useQuery<DealMatchesResponse>('/meals/deals/matches', DEALS_POLL_MS);
  return q.data?.enabled ? q.data : null;
}

/** Store id → the name to show ("xstore" → "X Store"), from the server's list of stores. */
export type StoreNames = Record<string, string>;

export const storeNames = (stores: DealStoreInfo[] | undefined): StoreNames => Object.fromEntries((stores ?? []).map((s) => [s.id, s.name]));

export function useDealStores() {
  return useQuery<DealStoreInfo[]>('/meals/deals/stores', DEALS_POLL_MS).data;
}

/** This week's matches (null while deals are off) and the stores' names for showing them. */
export function useDeals() {
  const matches = useDealMatches();
  const stores = useDealStores();
  return { deals: matches, names: useMemo(() => storeNames(stores), [stores]) };
}

const nameOf = (names: StoreNames, store: string) => names[store] ?? store;

export type RecipeSort = 'name' | 'deals';

/** "Good this week": recipes with the most main ingredients on sale first (meat counts most), then by name. */
export function sortRecipes(recipes: Recipe[], sort: RecipeSort, deals: Pick<DealMatchesResponse, 'recipes'> | null) {
  if (sort === 'name' || !deals) return recipes;
  const score = (r: Recipe) => deals.recipes[r.id]?.score ?? 0;
  return [...recipes].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

/** "Chicken breast (X Store) · Carrot (X Store, Corner Market)". */
export function badgeText(deals: RecipeDeals, names: StoreNames) {
  return deals.items
    .map(({ item, deals: refs }) => {
      const stores = [...new Set(refs.map((d) => nameOf(names, d.store)))].join(', ');
      return `${item.charAt(0).toUpperCase()}${item.slice(1)} (${stores})`;
    })
    .join(' · ');
}

/** "X Store: PRICE DROPS $1.99 Per Lb., Fresh Family Pack Chicken Breasts", with the store's loyalty price when there is one. */
export function dealText(deal: DealRef, names: StoreNames) {
  const perks = deal.loyaltyPriceText ? ` (${deal.loyaltyPriceText})` : '';
  return `${nameOf(names, deal.store)}: ${deal.priceText}${perks}, ${deal.title}`;
}

const list = (parts: string[]) => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** Settings' footer: "This week’s deals at your X Store and Corner Market, matched to your recipes. X Store is checked Wednesday mornings and Corner Market once a day." */
export function dealsFooter(stores: DealStoreInfo[] | undefined) {
  if (stores && !stores.length) return 'Tackboard doesn’t come with any stores. The guide to adding yours is docs/adding-a-grocery-store.md.';
  if (!stores) return 'This week’s deals at your grocery stores, matched to your recipes.';
  const checked = stores.map((s, i) => (i === 0 ? `${s.name} is checked ${s.schedule}` : `${s.name} ${s.schedule}`));
  return `This week’s deals at your ${list(stores.map((s) => s.name))}, matched to your recipes. ${list(checked)}.`;
}

/** "Add XSTORE_STORE_ID (your X Store's store number) to data/.env on the server, then restart it.", or null when the store is set up. */
export function missingConfigText(store: DealStoreInfo | undefined) {
  if (!store || store.configured) return null;
  const missing = store.config.filter((c) => c.required && !c.set).map((c) => `${c.env} (${c.description})`);
  return `Add ${list(missing)} to data/.env on the server, then restart it.`;
}
