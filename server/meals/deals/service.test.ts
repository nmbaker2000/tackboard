import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DealMatchesResponse, DealsStatusResponse, DealStoreInfo } from '../../../shared/deals.ts';
import type { NewRecipe } from '../../../shared/meals.ts';
import { createApp } from '../../app.ts';
import { CalendarService } from '../../calendar/service.ts';
import { openDb } from '../../db/index.ts';
import { serverFeatures } from '../../features.ts';
import { MealStore } from '../store.ts';
import { missingConfig, type StoreAdapter } from './adapter.ts';
import { DealFetchError } from './http.ts';
import { centralParts, dueDaily } from './schedule.ts';
import { DealService, startDealScheduler, type Fetcher } from './service.ts';
import { allDealStores, dealStores } from './stores.ts';
import { fakeFetch, wednesdayAt } from './testing.ts';
import type { AskJson, FetchedDeal } from './types.ts';

const deal = (sourceId: string, title: string, priceText: string, week = '2026-10-21'): FetchedDeal => ({
  sourceId,
  title,
  priceText,
  validFrom: `${week}T04:00:00.000Z`,
  validTo: new Date(Date.parse(`${week}T04:00:00.000Z`) + 7 * 86_400_000 - 1000).toISOString(),
  source: 'flipp',
  raw: { sourceId },
});

/** Two made-up stores: one checked on Wednesdays with a retry at noon, one every day from 5:00. Tests give them their deals. */
const store = (id: string, name: string, schedule: string, due: StoreAdapter['due'], config: StoreAdapter['config'] = []): StoreAdapter => ({ id, name, schedule, config, due, fetch: async () => ({ outcome: 'ok', deals: [] }) });
const stores = [
  store('xstore', 'X Store', 'Wednesday mornings', (now, log) => {
    const { weekday, hour } = centralParts(now);
    if (weekday !== 3 || hour < 6) return null;
    const last = log.lastRunAt?.getTime() ?? 0;
    if (now.getTime() - last > 24 * 3_600_000) return 'weekly';
    return hour >= 12 && log.outcome === 'stale' && centralParts(log.lastRunAt!).hour < 12 ? 'retry' : null;
  }),
  store('market', 'Corner Market', 'once a day', (now, log) => dueDaily(now, log, 5)),
];

const potRoast: NewRecipe = {
  name: 'Pot roast',
  ingredients: [
    { raw: '3 lb beef chuck roast', quantity: 1360, unit: 'g', item: 'beef chuck roast', category: 'meat' },
    { raw: '4 carrots', quantity: 4, unit: 'count', item: 'carrot', category: 'produce' },
    { raw: 'salt', item: 'salt', category: 'pantry' },
  ],
  steps: [],
};
const stuffedPeppers: NewRecipe = {
  name: 'Stuffed peppers',
  ingredients: [
    { raw: '4 red bell peppers', quantity: 4, unit: 'count', item: 'red bell pepper', category: 'produce' },
    { raw: '1 cup rice', quantity: 236, unit: 'ml', item: 'rice', category: 'pantry' },
  ],
  steps: [],
};

function setup(opts: { fetchers?: Partial<Record<'xstore' | 'market', Fetcher>>; askJson?: AskJson; now?: () => Date } = {}) {
  const { db } = openDb(':memory:');
  let clock = wednesdayAt(7);
  const now = opts.now ?? (() => clock);
  const unused = fakeFetch([]);
  const service = new DealService({ db, fetch: unused.fetch, askJson: opts.askJson, now, stores, fetchers: opts.fetchers });
  return { db, service, meals: new MealStore(db), setClock: (d: Date) => (clock = d), unusedCalls: unused.calls };
}

describe('deal service', () => {
  it('fetches nothing while the setting is off (the default)', async () => {
    const xstore = vi.fn<Fetcher>(async () => ({ outcome: 'ok', deals: [] }));
    const market = vi.fn<Fetcher>(async () => ({ outcome: 'ok', deals: [] }));
    const { service } = setup({ fetchers: { xstore, market } });
    expect(service.enabled()).toBe(false);
    await service.fetchNow();
    await service.tick();
    await service.run('xstore');
    expect(xstore).not.toHaveBeenCalled();
    expect(market).not.toHaveBeenCalled();
    expect(service.matches()).toEqual({ enabled: false, items: {}, recipes: {} });
  });

  it('upserts: re-fetching the same week updates rows instead of adding them', async () => {
    let price = '$1.99 Per Lb.';
    const xstore: Fetcher = async () => ({ outcome: 'ok', deals: [deal('1', 'Fresh Family Pack Chicken Breasts', price), deal('2', 'Organic Baby Peeled Carrots', '$1.39')] });
    const { service } = setup({ fetchers: { xstore } });
    service.setEnabled(true);
    await service.run('xstore');
    price = '$1.89 Per Lb.';
    await service.run('xstore');
    const rows = service.store.all('xstore');
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.sourceId === '1')?.priceText).toBe('$1.89 Per Lb.');
    expect(service.status().stores[0]).toMatchObject({ store: 'xstore', outcome: 'ok', itemCount: 2, lastOkAt: wednesdayAt(7).toISOString() });
  });

  it('on a 403 records the error, keeps last week’s deals and fetches nothing more', async () => {
    let blocked = false;
    const xstore: Fetcher = async () => {
      if (blocked) throw new DealFetchError('blocked', 'xstore.example answered 403; stopped until the next scheduled run');
      return { outcome: 'ok', deals: [deal('1', 'Fresh Half Pork Loin', '$2.09 Per Lb.', '2026-10-14')] };
    };
    const { service, setClock } = setup({ fetchers: { xstore } });
    service.setEnabled(true);
    setClock(wednesdayAt(7, 14));
    await service.run('xstore');
    blocked = true;
    setClock(wednesdayAt(7));
    await service.run('xstore');
    expect(service.store.all('xstore')).toHaveLength(1);
    const status = service.status().stores[0];
    expect(status).toMatchObject({ outcome: 'blocked', itemCount: 1, lastOkAt: wednesdayAt(7, 14).toISOString(), lastRunAt: wednesdayAt(7).toISOString() });
    expect(status.error).toMatch(/403/);
  });

  it('runs each store when its own rule says so, handing it how the last run went', async () => {
    const outcomes = ['stale', 'stale'];
    const xstore = vi.fn<Fetcher>(async () => {
      const next = outcomes.shift();
      return next === 'stale' ? { outcome: 'stale', message: "The site still shows last week's ad" } : { outcome: 'ok', deals: [deal('1', 'Fresh Half Pork Loin', '$2.09')] };
    });
    const market = vi.fn<Fetcher>(async () => ({ outcome: 'unchanged' }));
    const { service, setClock } = setup({ fetchers: { xstore, market } });
    service.setEnabled(true);
    // Last week's run went fine.
    service.store.writeLog('xstore', { lastRunAt: wednesdayAt(6, 14), lastOkAt: wednesdayAt(6, 14), outcome: 'ok' });

    setClock(wednesdayAt(5));
    await service.tick();
    expect(xstore).toHaveBeenCalledTimes(0);
    expect(market).toHaveBeenCalledTimes(1); // the daily store's 5:00 run

    for (const hour of [6, 7, 8, 11]) {
      setClock(wednesdayAt(hour));
      await service.tick();
    }
    expect(xstore).toHaveBeenCalledTimes(1);
    expect(service.status().stores[0]).toMatchObject({ outcome: 'stale', error: "The site still shows last week's ad" });

    for (const hour of [12, 13, 20]) {
      setClock(wednesdayAt(hour));
      await service.tick();
    }
    expect(xstore).toHaveBeenCalledTimes(2);
    // Still stale after the noon retry: nothing more until next Wednesday.
    setClock(wednesdayAt(9, 24));
    await service.tick();
    expect(xstore).toHaveBeenCalledTimes(2);
    setClock(wednesdayAt(6, 28));
    await service.tick();
    expect(xstore).toHaveBeenCalledTimes(3);
    // The daily store ran once a day: Wed 21, Sat 24, Wed 28.
    expect(market).toHaveBeenCalledTimes(3);
  });

  it('the scheduler never starts in a preview', () => {
    const { service } = setup();
    const tick = vi.spyOn(service, 'tick');
    expect(startDealScheduler(service, { preview: true })).toBeNull();
    expect(tick).not.toHaveBeenCalled();
  });

  it('matches with one batched Claude call per fetch and caches the answers', async () => {
    const prompts: string[] = [];
    const askJson: AskJson = async (prompt, validate) => {
      prompts.push(prompt);
      return validate({ matches: [{ deal: 1, items: ['red bell pepper'] }] });
    };
    const xstore: Fetcher = async () => ({
      outcome: 'ok',
      deals: [deal('1', 'Hot House Red, Orange or Yellow Peppers', '3 for $4'), deal('2', 'Corner Market Choice Reserve Boneless Beef Chuck Roast', '$6.98/lb'), deal('3', 'Coca-Cola Soda', '$5')],
    });
    const { service, meals } = setup({ fetchers: { xstore }, askJson });
    meals.create(potRoast);
    meals.create(stuffedPeppers);
    service.setEnabled(true);

    await service.run('xstore');
    expect(prompts).toHaveLength(1);
    // Only what keyword matching couldn't place, in one prompt.
    expect(prompts[0]).toContain('1. hot house red orange or yellow pepper');
    expect(prompts[0]).toContain('2. coca cola soda');
    expect(prompts[0]).not.toMatch(/\d\. .*chuck/);

    // The same deals again: nothing is asked twice.
    await service.run('xstore');
    expect(prompts).toHaveLength(1);

    const matches = service.matches();
    expect(Object.keys(matches.items).sort()).toEqual(['beef chuck roast', 'red bell pepper']);
    const byName = (name: string) => matches.recipes[meals.list().find((r) => r.name === name)!.id];
    expect(byName('Pot roast')).toEqual({ score: 3, items: [{ item: 'beef chuck roast', deals: [{ store: 'xstore', title: 'Corner Market Choice Reserve Boneless Beef Chuck Roast', priceText: '$6.98/lb' }] }] });
    expect(byName('Stuffed peppers')?.items[0].item).toBe('red bell pepper');
  });

  it('a Claude matching failure keeps the fetched deals and notes the error', async () => {
    const askJson: AskJson = async () => {
      throw new Error('Claude timed out after 180s');
    };
    const xstore: Fetcher = async () => ({ outcome: 'ok', deals: [deal('1', 'Coca-Cola Soda', '$5')] });
    const { service, meals } = setup({ fetchers: { xstore }, askJson });
    meals.create(potRoast);
    service.setEnabled(true);
    await service.run('xstore');
    expect(service.store.all('xstore')).toHaveLength(1);
    expect(service.status().stores[0]).toMatchObject({ outcome: 'ok', error: 'Matching with Claude failed: Claude timed out after 180s' });
  });

  it('only shows deals on sale now', async () => {
    const xstore: Fetcher = async () => ({ outcome: 'ok', deals: [deal('1', 'Beef Chuck Roast', '$5', '2026-10-14')] });
    const { service, meals } = setup({ fetchers: { xstore } });
    meals.create(potRoast);
    service.setEnabled(true);
    await service.run('xstore');
    expect(service.matches().recipes).toEqual({});
  });
});

describe('deal routes', () => {
  let service: DealService;
  let app: ReturnType<typeof createApp>;
  const fetched: string[] = [];

  beforeEach(() => {
    const { db } = openDb(':memory:');
    fetched.length = 0;
    const fetchers = {
      xstore: async () => (fetched.push('xstore'), { outcome: 'ok' as const, deals: [deal('1', 'Organic Baby Peeled Carrots', '$1.39')] }),
      market: async () => (fetched.push('market'), { outcome: 'unchanged' as const }),
    };
    service = new DealService({ db, fetch: fakeFetch([]).fetch, now: () => wednesdayAt(7), stores, fetchers });
    app = createApp({ db, calendar: new CalendarService(db, null), version: { commit: 'x', describe: 'x' }, deals: service });
    new MealStore(db).create(potRoast);
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

  it('shows the setting off by default and the stores never fetched', async () => {
    const status = (await (await send('GET', '/meals/deals/status')).json()) as DealsStatusResponse;
    expect(status).toEqual({
      enabled: false,
      running: [],
      stores: [
        { store: 'xstore', label: 'X Store', itemCount: 0 },
        { store: 'market', label: 'Corner Market', itemCount: 0 },
      ],
    });
  });

  it('refuses Fetch now while off, and fetches both stores once on', async () => {
    expect((await send('POST', '/meals/deals/fetch')).status).toBe(409);
    expect(fetched).toEqual([]);
    expect((await send('PUT', '/meals/deals/enabled', { enabled: 'yes' })).status).toBe(400);
    expect(((await (await send('PUT', '/meals/deals/enabled', { enabled: true })).json()) as DealsStatusResponse).enabled).toBe(true);
    expect((await send('POST', '/meals/deals/fetch')).status).toBe(202);
    await vi.waitFor(() => expect(service.isRunning()).toBe(false));
    expect(fetched).toEqual(['xstore', 'market']);
    const matches = (await (await send('GET', '/meals/deals/matches')).json()) as DealMatchesResponse;
    expect(matches.enabled).toBe(true);
    expect(matches.items.carrot).toEqual([{ store: 'xstore', title: 'Organic Baby Peeled Carrots', priceText: '$1.39' }]);
    expect(Object.values(matches.recipes)).toHaveLength(1);
  });
});

describe('store adapters', () => {
  // A store as docs/adding-a-grocery-store.md describes one.
  const corner: StoreAdapter = {
    id: 'corner',
    name: 'Corner Shop',
    schedule: 'on Sundays',
    config: [{ env: 'CORNER_STORE_ID', description: 'your store number', required: true }],
    due: (now, log) => dueDaily(now, log, 7),
    fetch: async ({ previous }) => ({ outcome: 'ok', deals: [deal('c1', 'Whole Carrots', '$0.99')], state: { runs: (Number(previous?.state?.runs) || 0) + 1 } }),
  };

  it('a store added to the list is fetched, scheduled, saved and shown', async () => {
    const { db } = openDb(':memory:');
    let clock = wednesdayAt(6);
    const service = new DealService({ db, fetch: fakeFetch([]).fetch, now: () => clock, stores: [corner] });
    new MealStore(db).create(potRoast);
    service.setEnabled(true);

    service.store.writeLog('corner', { lastRunAt: wednesdayAt(7, 20), outcome: 'ok' }); // yesterday's run
    await service.tick(); // before today's 7:00
    expect(service.store.all('corner')).toHaveLength(0);
    clock = wednesdayAt(7);
    await service.tick();
    await service.tick(); // not due twice
    expect(service.status().stores).toEqual([{ store: 'corner', label: 'Corner Shop', outcome: 'ok', itemCount: 1, lastRunAt: clock.toISOString(), lastOkAt: clock.toISOString() }]);
    expect(service.store.log('corner')?.state).toEqual({ runs: 1 });
    expect(service.matches().items.carrot).toEqual([{ store: 'corner', title: 'Whole Carrots', priceText: '$0.99' }]);

    // Its state comes back on the next run.
    await service.run('corner');
    expect(service.store.log('corner')?.state).toEqual({ runs: 2 });
    // A store nobody registered is ignored.
    await service.run('nowhere');
    expect(service.status().stores).toHaveLength(1);
  });

  it('describes each store and whether data/.env has what it needs', async () => {
    const { db } = openDb(':memory:');
    const service = new DealService({ db, stores: [...stores, corner] });
    const app = createApp({ db, calendar: new CalendarService(db, null), version: { commit: 'x', describe: 'x' }, deals: service });
    const infos = (await (await app.request('/api/meals/deals/stores')).json()) as DealStoreInfo[];
    expect(infos.map((s) => [s.id, s.name, s.schedule, s.configured])).toEqual([
      ['xstore', 'X Store', 'Wednesday mornings', true],
      ['market', 'Corner Market', 'once a day', true],
      ['corner', 'Corner Shop', 'on Sundays', false],
    ]);
    expect(infos[2].config).toEqual([{ env: 'CORNER_STORE_ID', description: 'your store number', required: true, set: false }]);
    expect(missingConfig(corner).map((c) => c.env)).toEqual(['CORNER_STORE_ID']);
  });

  it('come from the features in custom/, each id once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const again = { ...corner, name: 'Another Corner' };
    expect(allDealStores([{ id: 'calendar' }, { id: 'shops', dealStores: [corner] }, { id: 'more', dealStores: [again, stores[0]] }], [])).toEqual([corner, stores[0]]);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/more adds a store called "corner"/));
    error.mockRestore();
  });

  it('none come with Tackboard, and with none everything still answers', async () => {
    expect(dealStores).toEqual([]);
    const { db } = openDb(':memory:');
    const service = new DealService({ db, fetch: fakeFetch([]).fetch });
    service.setEnabled(true);
    await service.tick();
    await service.fetchNow();
    expect(service.status()).toEqual({ enabled: true, running: [], stores: [] });
    expect(service.matches()).toEqual({ enabled: true, items: {}, recipes: {} });
  });

  it('this copy’s stores have ids that can be saved, each used once', () => {
    const ids = [...dealStores, ...serverFeatures.flatMap((f) => f.dealStores ?? [])].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });
});
