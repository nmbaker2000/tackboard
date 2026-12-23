import { Hono } from 'hono';
import { errorHandler, jsonObject } from '../../http.ts';
import type { DealService } from './service.ts';

/** Grocery deals: Settings (on/off, status, Fetch now) and the matches the Catalogue and Shopping List show. */
export function dealRoutes(deals: DealService) {
  const app = new Hono();

  app.onError(errorHandler('deals', 'Grocery deals request failed'));

  app.get('/meals/deals/status', (c) => c.json(deals.status()));

  // Every store there's an adapter for: its name, schedule and whether data/.env has what it needs.
  app.get('/meals/deals/stores', (c) => c.json(deals.storeInfos()));

  app.put('/meals/deals/enabled', async (c) => {
    const b = await jsonObject(c);
    if (typeof b.enabled !== 'boolean') return c.json({ error: 'enabled must be true or false.' }, 400);
    deals.setEnabled(b.enabled);
    return c.json(deals.status());
  });

  // Starts every store in the background; Settings polls the status.
  app.post('/meals/deals/fetch', (c) => {
    if (!deals.enabled()) return c.json({ error: 'Turn on grocery deals first.' }, 409);
    if (!deals.isRunning()) void deals.fetchNow().catch((err) => console.error('[deals] fetch now failed', err));
    return c.json(deals.status(), 202);
  });

  app.get('/meals/deals/matches', (c) => c.json(deals.matches()));

  return app;
}
