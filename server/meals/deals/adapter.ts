// What a grocery store has to provide for its deals to show up in Tackboard. One store is one adapter,
// listed by a feature in custom/ (or in stores.ts); the service, the scheduler, the status and Settings all work from that list.
// docs/adding-a-grocery-store.md walks through writing one.
import '../../config.ts'; // loads data/.env into process.env before any adapter reads it
import type { DealStoreInfo } from '../../../shared/deals.ts';
import type { FetchLog } from './schedule.ts';
import type { FetcherDeps, FetchResult } from './types.ts';

/** A value the store needs from data/.env (which store is yours: a postal code, a store number). */
export type StoreConfigValue = {
  /** The variable's name in data/.env, like `XSTORE_STORE_ID`. */
  env: string;
  /** What to put there, shown in Settings and the docs: "your X Store's store number". */
  description: string;
  /** False for a value only a fallback needs. The store counts as set up once every required value is there. */
  required: boolean;
};

export type StoreAdapter = {
  /** Saved with every deal and fetch log, so never change it. Lower case, no spaces: `xstore`. */
  id: string;
  /** What the family sees: "X Store". */
  name: string;
  /** When it's checked, to finish the sentence "<name> is checked …": "Wednesday mornings". */
  schedule: string;
  /** The values it reads from data/.env. Read them with `storeEnv`, when `fetch` runs. */
  config: StoreConfigValue[];
  /**
   * Whether to fetch now. Called about once an hour while grocery deals are on, with the last run's time
   * and outcome. Return a short reason ('weekly', 'daily', 'retry') to run, or null to wait.
   * `dueDaily` in schedule.ts covers a store checked once a day.
   */
  due(now: Date, log: FetchLog): string | null;
  /**
   * This week's deals, normalised (see `FetchedDeal`), using `deps.fetch` through the helpers in http.ts.
   *
   * - `{ outcome: 'ok', deals }`: saved, replacing this week's rows for the store. `warning` is shown beside the
   *   store when a fallback was used. `state` is kept and handed back next time as `deps.previous.state`.
   * - `{ outcome: 'unchanged' }`: nothing new since `deps.previous` (the store's ad is the same one), so nothing is refetched.
   * - `{ outcome: 'stale', message }`: the source still shows last week's ad, or the store isn't set up; last week's rows stay.
   * - Throw a `DealFetchError` for anything else. A `blocked` one (401/403/429, a bot-check page) is never retried that day.
   */
  fetch(deps: FetcherDeps): Promise<FetchResult>;
};

/** A value from data/.env (or the environment), or null when it's missing or blank. */
export function storeEnv(name: string): string | null {
  return process.env[name]?.trim() || null;
}

/** The required values that are missing. Empty when the store is set up. */
export function missingConfig(adapter: StoreAdapter): StoreConfigValue[] {
  return adapter.config.filter((c) => c.required && !storeEnv(c.env));
}

/** The message a store's `fetch` returns (as `stale`) when it isn't set up. */
export function notSetUp(name: string, env: string) {
  return `No ${name} store set: add ${env} to data\\.env`;
}

/** The store as Settings describes it. */
export function storeInfo(adapter: StoreAdapter): DealStoreInfo {
  return {
    id: adapter.id,
    name: adapter.name,
    schedule: adapter.schedule,
    configured: missingConfig(adapter).length === 0,
    config: adapter.config.map((c) => ({ ...c, set: storeEnv(c.env) != null })),
  };
}
