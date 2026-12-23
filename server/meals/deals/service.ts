// Runs the deal fetchers, records each run, and matches new deals to recipes. Nothing fetches while the
// `deals.enabled` setting is off. A failed run keeps the rows already saved and waits for the next scheduled run.
import type { DealMatchesResponse, DealStoreId, DealStoreInfo, DealsStatusResponse } from '../../../shared/deals.ts';
import type { Db } from '../../db/index.ts';
import { MealStore } from '../store.ts';
import { storeInfo, type StoreAdapter } from './adapter.ts';
import { DealFetchError, type FetchFn } from './http.ts';
import { catalogueItems, dealsByItem, itemRefs, itemsKey, matchPrompt, MAX_CLAUDE_TITLES, normaliseTitle, recipeDeals, unplacedTitles, validateMatchAnswer } from './match.ts';
import { DealStore } from './store.ts';
import { dealStores } from './stores.ts';
import type { AskJson, FetcherDeps, FetchResult } from './types.ts';

export type Fetcher = (deps: FetcherDeps) => Promise<FetchResult>;

export type DealServiceOptions = {
  db: Db['db'];
  fetch?: FetchFn;
  /** `ai.askJson` from server/ai. Without it no store can fall back to the AI and there's no AI matching. */
  askJson?: AskJson;
  now?: () => Date;
  /** The stores to fetch. Defaults to every adapter in stores.ts. */
  stores?: StoreAdapter[];
  /** Replaces a store's `fetch`, by store id (tests). */
  fetchers?: Partial<Record<DealStoreId, Fetcher>>;
};

export class DealService {
  readonly store: DealStore;
  private meals: MealStore;
  private fetchFn: FetchFn;
  private askJson?: AskJson;
  private now: () => Date;
  private stores: StoreAdapter[];
  private running = new Set<DealStoreId>();

  constructor({ db, fetch: fetchFn = (url, init) => fetch(url, init), askJson, now = () => new Date(), stores = dealStores, fetchers = {} }: DealServiceOptions) {
    this.store = new DealStore(db);
    this.meals = new MealStore(db);
    this.fetchFn = fetchFn;
    this.askJson = askJson;
    this.now = now;
    this.stores = stores.map((s) => {
      const fetch = fetchers[s.id];
      return fetch ? { ...s, fetch } : s;
    });
  }

  enabled() {
    return this.store.enabled();
  }

  setEnabled(on: boolean) {
    this.store.setEnabled(on);
  }

  isRunning() {
    return this.running.size > 0;
  }

  status(): DealsStatusResponse {
    return {
      enabled: this.enabled(),
      running: [...this.running],
      stores: this.stores.map(({ id: store, name }) => {
        const log = this.store.log(store);
        return {
          store,
          label: name,
          ...(log?.lastRunAt ? { lastRunAt: log.lastRunAt.toISOString() } : {}),
          ...(log?.lastOkAt ? { lastOkAt: log.lastOkAt.toISOString() } : {}),
          ...(log?.outcome ? { outcome: log.outcome } : {}),
          ...(log?.error ? { error: log.error } : {}),
          itemCount: log?.itemCount ?? 0,
        };
      }),
    };
  }

  /** Each store's name, schedule and what it needs in data/.env, for Settings and for naming a deal's store. */
  storeInfos(): DealStoreInfo[] {
    return this.stores.map(storeInfo);
  }

  /** One store, once. Does nothing while the setting is off or that store is already running. */
  async run(store: DealStoreId): Promise<void> {
    const adapter = this.stores.find((s) => s.id === store);
    if (!adapter || !this.enabled() || this.running.has(store)) return;
    this.running.add(store);
    const startedAt = this.now();
    try {
      const log = this.store.log(store);
      let result: FetchResult;
      try {
        result = await adapter.fetch({ fetch: this.fetchFn, now: this.now, askJson: this.askJson, previous: { state: log?.state, lastFullAt: log?.lastFullAt } });
      } catch (err) {
        const blocked = err instanceof DealFetchError && err.kind === 'blocked';
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[deals] ${store} failed:`, message);
        this.store.writeLog(store, { lastRunAt: startedAt, outcome: blocked ? 'blocked' : 'error', error: message });
        return;
      }
      if (result.outcome === 'stale') {
        this.store.writeLog(store, { lastRunAt: startedAt, outcome: 'stale', error: result.message });
        return;
      }
      if (result.outcome === 'unchanged') {
        this.store.writeLog(store, { lastRunAt: startedAt, lastOkAt: startedAt, outcome: 'unchanged', error: null, ...(result.state ? { state: result.state } : {}) });
        return;
      }
      this.store.save(store, result.deals, startedAt);
      this.store.writeLog(store, {
        lastRunAt: startedAt,
        lastOkAt: startedAt,
        lastFullAt: startedAt,
        outcome: 'ok',
        error: result.warning ?? null,
        itemCount: result.deals.length,
        ...(result.state ? { state: result.state } : {}),
      });
      console.log(`[deals] ${store}: ${result.deals.length} deals${result.warning ? ` (${result.warning})` : ''}`);
      try {
        await this.matchWithClaude();
      } catch (err) {
        const message = `Matching with AI failed: ${err instanceof Error ? err.message : String(err)}`;
        console.error(`[deals] ${message}`);
        this.store.writeLog(store, { outcome: 'ok', error: result.warning ? `${result.warning}; ${message}` : message });
      }
    } finally {
      this.running.delete(store);
    }
  }

  /** "Fetch now": every store, one after the other. */
  async fetchNow() {
    for (const store of this.stores) await this.run(store.id);
  }

  /** The scheduler's hourly check: each store that's due. */
  async tick() {
    if (!this.enabled()) return;
    const now = this.now();
    for (const store of this.stores) {
      if (store.due(now, this.store.log(store.id) ?? {})) await this.run(store.id);
    }
  }

  /** One batched Claude call for the current deals keyword matching can't place. Answers are cached, so a title is never asked twice. */
  async matchWithClaude() {
    if (!this.askJson) return;
    const items = catalogueItems(this.meals.list());
    if (!items.length) return;
    const deals = this.store.current(this.now());
    const titles = [...new Set(deals.map((d) => d.title))];
    const cache = this.store.cachedMatches(titles.map(normaliseTitle));
    const asked = unplacedTitles(titles, items, cache).slice(0, MAX_CLAUDE_TITLES);
    if (!asked.length) return;
    const answers = await this.askJson(matchPrompt(asked, items), (v) => validateMatchAnswer(v, asked, items), { label: 'Match deals', timeoutMs: 180_000 });
    this.store.saveMatches(answers, asked, itemsKey(items));
  }

  /** This week's deals for each item and each recipe. Empty while the setting is off. */
  matches(): DealMatchesResponse {
    if (!this.enabled()) return { enabled: false, items: {}, recipes: {} };
    const recipes = this.meals.list();
    const items = catalogueItems(recipes);
    const deals = this.store.current(this.now());
    const byItem = dealsByItem(deals, items, this.store.cachedMatches());
    const byRecipe: DealMatchesResponse['recipes'] = {};
    for (const r of recipes) {
      const found = recipeDeals(r, byItem);
      if (found) byRecipe[r.id] = found;
    }
    return { enabled: true, items: itemRefs(byItem), recipes: byRecipe };
  }
}

/** Checks hourly (so a sleeping PC catches up). Never in a preview: it runs on a copy of the live DB. */
export function startDealScheduler(service: DealService, { preview, intervalMs = 60 * 60 * 1000 }: { preview: boolean; intervalMs?: number }) {
  if (preview) {
    console.log('[deals] preview: the deals scheduler is off');
    return null;
  }
  const tick = () => void service.tick().catch((err) => console.error('[deals] tick failed', err));
  tick();
  return setInterval(tick, intervalMs);
}
