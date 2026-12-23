import { and, eq, gt, inArray, lt, lte } from 'drizzle-orm';
import type { DealFetchOutcome, DealStoreId } from '../../../shared/deals.ts';
import type { Db } from '../../db/index.ts';
import { dealMatches, groceryDealFetches, groceryDeals } from '../../db/schema.ts';
import { getSetting, setSetting } from '../../settings.ts';
import type { CachedMatch, CurrentDeal } from './match.ts';
import type { FetchedDeal } from './types.ts';

type DrizzleDb = Db['db'];

export const ENABLED_KEY = 'deals.enabled';

/** Rows this much past their end are pruned after a good fetch. Last week's are never touched. */
const KEEP_MS = 35 * 86_400_000;

export type FetchLogRow = typeof groceryDealFetches.$inferSelect;
export type FetchLogUpdate = Partial<Omit<FetchLogRow, 'store'>> & { outcome: DealFetchOutcome };

export class DealStore {
  constructor(private db: DrizzleDb) {}

  enabled() {
    return getSetting<boolean>(this.db, ENABLED_KEY, false) === true;
  }

  setEnabled(on: boolean) {
    setSetting(this.db, ENABLED_KEY, on);
  }

  /** Upserts on (store, sourceId, validFrom), so re-fetching the same week updates rows instead of adding them. */
  save(store: DealStoreId, deals: FetchedDeal[], now: Date) {
    this.db.transaction((tx) => {
      for (const d of deals) {
        const values = {
          title: d.title,
          priceText: d.priceText,
          unitPrice: d.unitPrice ?? null,
          loyaltyPriceText: d.loyaltyPriceText ?? null,
          category: d.category ?? null,
          imageUrl: d.imageUrl ?? null,
          validTo: d.validTo,
          source: d.source,
          fetchedAt: now,
          raw: d.raw ?? {},
        };
        tx.insert(groceryDeals)
          .values({ store, sourceId: d.sourceId, validFrom: d.validFrom, ...values })
          .onConflictDoUpdate({ target: [groceryDeals.store, groceryDeals.sourceId, groceryDeals.validFrom], set: values })
          .run();
      }
      tx.delete(groceryDeals)
        .where(and(eq(groceryDeals.store, store), lt(groceryDeals.validTo, new Date(now.getTime() - KEEP_MS).toISOString())))
        .run();
    });
  }

  all(store?: DealStoreId) {
    return this.db.select().from(groceryDeals).where(store ? eq(groceryDeals.store, store) : undefined).all();
  }

  /** Deals on sale at `now`, every store's. */
  current(now: Date): CurrentDeal[] {
    const iso = now.toISOString();
    return this.db
      .select()
      .from(groceryDeals)
      .where(and(lte(groceryDeals.validFrom, iso), gt(groceryDeals.validTo, iso)))
      .all()
      .map((r) => ({
        store: r.store,
        title: r.title,
        priceText: r.priceText,
        ...(r.loyaltyPriceText ? { loyaltyPriceText: r.loyaltyPriceText } : {}),
        ...(r.unitPrice != null ? { unitPrice: r.unitPrice } : {}),
      }));
  }

  log(store: DealStoreId): FetchLogRow | undefined {
    return this.db.select().from(groceryDealFetches).where(eq(groceryDealFetches.store, store)).get();
  }

  writeLog(store: DealStoreId, update: FetchLogUpdate) {
    this.db
      .insert(groceryDealFetches)
      .values({ store, ...update })
      .onConflictDoUpdate({ target: groceryDealFetches.store, set: update })
      .run();
  }

  cachedMatches(titles?: string[]): CachedMatch[] {
    const q = this.db.select({ title: dealMatches.title, item: dealMatches.item, itemsKey: dealMatches.itemsKey }).from(dealMatches);
    if (!titles) return q.all();
    if (!titles.length) return [];
    return q.where(inArray(dealMatches.title, titles)).all();
  }

  /** Claude's answers: each title's items, or '' for none. A title's earlier answer is replaced. */
  saveMatches(answers: Map<string, string[]>, asked: string[], itemsKey: string) {
    this.db.transaction((tx) => {
      for (const title of asked) {
        tx.delete(dealMatches).where(eq(dealMatches.title, title)).run();
        const items = answers.get(title) ?? [];
        const rows = (items.length ? items : ['']).map((item) => ({ title, item, itemsKey }));
        tx.insert(dealMatches).values(rows).run();
      }
    });
  }
}
