# Adding a grocery store

Grocery deals (Settings → Grocery deals) come from **store adapters**. Tackboard includes none, so to use grocery deals you write one for your store: one file that implements the adapter interface, in your fork's `custom/` folder. The fetching schedule, saving, matching deals to recipes, the status in Settings and the badges in Meals all work from the list of adapters, so nothing else needs to change, and updates to Tackboard won't touch it.

**Check first that you're allowed to.** Many stores' terms of use forbid reading their site with a program, which is why no stores are included. Look for an official API or a feed, read the terms and `robots.txt`, and decide for yourself. Then find the smallest number of requests that does the job: often the store's own page loads its weekly ad as JSON in one request.

An adapter imports what it needs from `server/kit.ts`:

| From the kit | What it is |
|---|---|
| `StoreAdapter`, `storeEnv`, `notSetUp` | The interface, and helpers for the values it reads from `data/.env` |
| `FetchedDeal`, `FetcherDeps`, `FetchResult` | One normalised deal, what `fetch` gets and what it returns |
| `fetchJson`, `fetchText`, `DealFetchError` | Making requests |
| `str`, `num`, `isoDate`, `isObject`, `money` | Small readers for checking JSON |
| `dueDaily`, `centralParts` | Deciding when to fetch |

For tests, `server/meals/deals/testing.ts` has `fakeFetch` and `wednesdayAt`, so they never touch the network.

## The interface

```ts
export type StoreAdapter = {
  id: string;        // saved with every deal, so never change it: 'xstore'
  name: string;      // what the family sees: 'X Store'
  schedule: string;  // finishes "X Store is checked …": 'once a day'
  config: { env: string; description: string; required: boolean }[];  // values it needs in data/.env
  due(now: Date, log: { lastRunAt?: Date | null; outcome?: DealFetchOutcome | null }): string | null;
  fetch(deps: FetcherDeps): Promise<FetchResult>;
};
```

- **`config`** lists the values that say which store is yours (a postal code, a store number). Tackboard reads them from `data/.env`; your code gets them with `storeEnv('XSTORE_STORE_ID')`. While a `required` one is missing, Settings shows the store as "Not set up" with the variable's name and your `description`.
- **`due`** is called about once an hour while grocery deals are switched on, with the time and outcome of the store's last run. Return a short reason (`'daily'`) to fetch now, or `null` to wait. `dueDaily(now, log, 5)` means "once a day, from 5:00" in US Central time. If the store's ad changes on a known day, write your own rule with `centralParts(now)`, which gives the date, hour and weekday there. A run missed while the computer was off happens on the next hourly check.
- **`fetch`** returns this week's deals. It gets `deps`:
  - `deps.fetch`: use it for every request, through `fetchJson` / `fetchText`. They send an honest User-Agent, time out after 30 seconds, and turn a 401, 403, 429 or bot-check page into a `blocked` error, after which the store isn't tried again until its next scheduled run. Never call the global `fetch`: tests replace `deps.fetch`.
  - `deps.now()`: the current time. Use it rather than `new Date()`, so tests can set the clock.
  - `deps.previous`: `{ state, lastFullAt }` from the last good run (see "Skipping a fetch when nothing changed" below).
  - `deps.askJson`: asks the household's AI a question and checks the answer, for a last-resort fallback, such as reading a deals page that has no JSON. That's Claude or [another one](ai.md), or none at all, so always have a path that works without it.

`fetch` returns one of:

| Result | When | What Tackboard does |
|---|---|---|
| `{ outcome: 'ok', deals, warning?, state? }` | You have this week's deals | Saves them and matches them to recipes. `warning` shows beside the store (say when a fallback was used) |
| `{ outcome: 'unchanged', state? }` | Nothing new since the last run | Keeps the saved deals, fetches nothing more |
| `{ outcome: 'stale', message }` | The source still shows last week's ad, or the store isn't set up | Keeps last week's deals and shows `message` |
| throws `DealFetchError` | Anything went wrong | Keeps the saved deals and shows the error. `kind` is `'blocked'`, `'shape'` (the response changed), `'http'` or `'network'` |

Each deal is a `FetchedDeal`:

```ts
{
  sourceId: '48213',                 // the source's own id for the deal; with validFrom it identifies the row
  title: 'Boneless Beef Chuck Roast', // as printed; this is what gets matched to recipe ingredients
  priceText: '$5.99/lb',             // as the family should read it: "3 for $4", "$1.67/lb"
  unitPrice: 5.99,                   // optional: dollars for one item or one pound
  loyaltyPriceText: '$4.99 with card', // optional
  category: 'Meat',                  // optional
  imageUrl: 'https://…',             // optional
  validFrom: '2026-10-21T05:00:00.000Z', // ISO instants; a deal shows while validFrom <= now < validTo
  validTo: '2026-10-28T05:00:00.000Z',
  source: 'api',                     // 'api' (the store's own), 'flipp' (a flyer site) or 'claude' (read by the AI, whichever it is)
  raw: row,                          // the source's row, kept for debugging
}
```

Return food only. Fetching the same week again updates the saved rows instead of adding to them.

## A worked skeleton: "X Store"

`custom/xstore/xstore.ts`:

```ts
// X Store (XSTORE_STORE_ID): the weekly-ad JSON its own site loads.
import { DealFetchError, dueDaily, fetchJson, isObject, isoDate, money, notSetUp, num, storeEnv, str } from '../../server/kit.ts';
import type { FetchedDeal, FetcherDeps, FetchResult, Json, StoreAdapter } from '../../server/kit.ts';

/** One row of the ad, or null when it has no title, price or dates. */
export function mapXStoreDeal(row: Json): FetchedDeal | null {
  const id = str(row.id);
  const title = str(row.name);
  const price = num(row.salePrice);
  const validFrom = isoDate(row.startsAt);
  const validTo = isoDate(row.endsAt);
  if (!id || !title || price == null || !validFrom || !validTo) return null;
  return { sourceId: id, title, priceText: money(price), unitPrice: price, validFrom, validTo, source: 'api', raw: row };
}

export async function fetchXStore({ fetch }: FetcherDeps, storeId = storeEnv('XSTORE_STORE_ID')): Promise<FetchResult> {
  if (!storeId) return { outcome: 'stale', message: notSetUp('X Store', 'XSTORE_STORE_ID') };
  const data = await fetchJson(fetch, `https://www.xstore.example/api/weekly-ad?store=${encodeURIComponent(storeId)}`);
  // Check the shape before trusting it: a site redesign should say so, not save nonsense.
  if (!isObject(data) || !Array.isArray(data.items)) throw new DealFetchError('shape', "X Store's weekly ad changed shape");
  const deals = data.items.filter(isObject).flatMap((row) => mapXStoreDeal(row) ?? []);
  if (!deals.length) throw new DealFetchError('shape', 'X Store returned no deals');
  return { outcome: 'ok', deals };
}

export const xstore: StoreAdapter = {
  id: 'xstore',
  name: 'X Store',
  schedule: 'once a day',
  config: [{ env: 'XSTORE_STORE_ID', description: "your X Store's store number", required: true }],
  due: (now, log) => dueDaily(now, log, 5),
  fetch: (deps) => fetchXStore(deps),
};
```

Then list it in `custom/xstore/server.ts`, which the server finds by itself:

```ts
import type { ServerFeature } from '../../server/kit.ts';
import { xstore } from './xstore.ts';

export default { id: 'xstore', dealStores: [xstore] } satisfies ServerFeature;
```

That's the whole change. One folder can hold several stores: list them all. To drop a store, take it out of the list (its saved deals expire by themselves).

### Skipping a fetch when nothing changed

If one cheap request can tell you whether the ad is new (a list of the ads that are live), make it first and compare with what you returned last time:

```ts
const adIds = await currentAdIds(fetch, storeId);
const state = { adIds };
const fresh = previous?.lastFullAt && now().getTime() - previous.lastFullAt.getTime() < 3 * 86_400_000;
if (fresh && JSON.stringify(previous?.state?.adIds) === JSON.stringify(adIds)) return { outcome: 'unchanged', state };
// …fetch everything…
return { outcome: 'ok', deals, state };
```

`state` is any small JSON object; Tackboard saves it with the run and hands it back as `deps.previous.state`.

## Fixtures and a test

Tests must never reach the real site. Save a real response once, trim it, and replay it.

1. **Capture a fixture.** Save the response your adapter reads into `custom/xstore/weekly-ad.json`. Cut it down to a handful of rows that cover the cases you handle (a plain price, a multi-buy, a row with a missing price, a non-food row), and replace your store number and postal code with made-up ones.
2. **Write `custom/xstore/xstore.test.ts`** with the helpers from `testing.ts`. `fakeFetch` answers from a list of `[matches(url, body), answer]` routes, records every call, and throws on any URL you didn't list:

   ```ts
   import { describe, expect, it } from 'vitest';
   import { fakeFetch, wednesdayAt } from '../../server/meals/deals/testing.ts';
   import weeklyAd from './weekly-ad.json' with { type: 'json' };
   import { fetchXStore } from './xstore.ts';

   const now = () => wednesdayAt(7); // Wednesday 2026-10-21, 7:30 am Central

   describe('x store', () => {
     it('reads the weekly ad for the configured store', async () => {
       const { fetch, calls } = fakeFetch([[(url) => url.includes('/api/weekly-ad'), weeklyAd]]);
       const result = await fetchXStore({ fetch, now }, '42');
       if (result.outcome !== 'ok') throw new Error(result.outcome);
       expect(result.deals.map((d) => d.title)).toContain('Boneless Beef Chuck Roast');
       expect(result.deals[0]).toMatchObject({ source: 'api', priceText: '$5.99' });
       expect(calls).toHaveLength(1);
       expect(calls[0].url).toContain('store=42');
     });

     it('stops when the site blocks it', async () => {
       const { fetch } = fakeFetch([[() => true, new Response('Forbidden', { status: 403 })]]);
       await expect(fetchXStore({ fetch, now }, '42')).rejects.toMatchObject({ kind: 'blocked' });
     });

     it('says so when the response changes shape', async () => {
       const { fetch } = fakeFetch([[() => true, { somethingElse: true }]]);
       await expect(fetchXStore({ fetch, now }, '42')).rejects.toMatchObject({ kind: 'shape' });
     });

     it('asks for its store when none is set', async () => {
       const { fetch, calls } = fakeFetch([]);
       expect(await fetchXStore({ fetch, now }, null)).toMatchObject({ outcome: 'stale' });
       expect(calls).toHaveLength(0);
     });
   });
   ```

   `server/meals/deals/service.test.ts` runs made-up stores through the scheduler and the database.

3. Run `npm run check`. It runs your test with the rest.

## Getting its config into `data/.env`

A store's values go in the `.env` file in the data folder, next to the database. That's `data/.env` inside the project by default, the folder `DATA_DIR` points at if you set it, and `%USERPROFILE%\skylight\data\.env` on a Windows install made with the `ops` scripts. It's outside the repo, so a deploy never overwrites it.

```
XSTORE_STORE_ID=1234
```

Restart Tackboard after editing it (`Restart-Service Tackboard` on the Windows service). Then open **Settings → Grocery deals**, turn on **Fetch deals** and tap **Fetch now**. The store's row shows the result of its last fetch, or "Not set up" and the variable to add while a required value is missing.

You don't need to touch `server/config.ts`: `storeEnv` reads the file's values directly.
