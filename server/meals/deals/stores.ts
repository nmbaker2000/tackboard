// The grocery stores Tackboard can read deals from, in the order Settings lists them and "Fetch now" runs them.
// None come with it: a store's prices are the store's, and most don't allow reading them automatically.
// To add one to your fork, see docs/adding-a-grocery-store.md.
import type { ServerFeature } from '../../features.ts';
import type { StoreAdapter } from './adapter.ts';

/** Stores that are part of Tackboard itself. */
export const dealStores: StoreAdapter[] = [];

/** Those, then the ones features in custom/ bring (`dealStores`). An id that's already taken is left out: deals are saved under it. */
export function allDealStores(features: Pick<ServerFeature, 'id' | 'dealStores'>[], builtIn = dealStores): StoreAdapter[] {
  const stores = [...builtIn];
  for (const { id, dealStores: own = [] } of features) {
    for (const store of own) {
      if (stores.some((s) => s.id === store.id)) console.error(`[deals] ${id} adds a store called "${store.id}", which there already is one of`);
      else stores.push(store);
    }
  }
  return stores;
}
