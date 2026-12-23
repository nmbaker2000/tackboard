import type { DealSource } from '../../../shared/deals.ts';
import type { FetchFn } from './http.ts';

/** One deal as a fetcher returns it, before it's saved. */
export type FetchedDeal = {
  sourceId: string;
  title: string;
  priceText: string;
  unitPrice?: number;
  loyaltyPriceText?: string;
  category?: string;
  imageUrl?: string;
  validFrom: string;
  validTo: string;
  source: DealSource;
  raw: unknown;
};

/**
 * `ok`: save these deals. `unchanged`: nothing to do (the store's ad is the same one). `stale`: the source
 * still shows last week's ad, so keep last week's rows.
 * `warning` is recorded with an `ok` result that came from a fallback.
 */
export type FetchResult =
  | { outcome: 'ok'; deals: FetchedDeal[]; state?: Record<string, unknown>; warning?: string }
  | { outcome: 'unchanged'; state?: Record<string, unknown> }
  | { outcome: 'stale'; message: string };

/** The asker from server/claude (`askClaudeJson`), injected so tests never launch Claude. */
export type AskJson = <T>(prompt: string, validate: (value: unknown) => T, options?: { label?: string; timeoutMs?: number }) => Promise<T>;

export type FetcherDeps = {
  fetch: FetchFn;
  now: () => Date;
  /** What the store's last good run returned as `state`, and when it last saved deals. */
  previous?: { state?: Record<string, unknown> | null; lastFullAt?: Date | null };
  askJson?: AskJson;
};
