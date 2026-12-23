import { Hono } from 'hono';
import { EMPTY_LAYOUT, PLACES, WIDGET_ID, type OverviewLayout, type Place } from '../shared/overview.ts';
import type { Db } from './db/index.ts';
import { getSetting, setSetting } from './settings.ts';

const SETTING = 'overview.layout';
const MAX_WIDGETS = 50;

/** A list of widget ids: short strings, no duplicates. The web app decides which ids exist. */
function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const clean = value.filter((v): v is string => typeof v === 'string' && WIDGET_ID.test(v));
  return [...new Set(clean)].slice(0, MAX_WIDGETS);
}

/** Widget id → quadrant(s), keeping only valid ids and places. */
function places(value: unknown): Record<string, Place> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const entries = Object.entries(value).filter(([id, place]) => WIDGET_ID.test(id) && PLACES.includes(place));
  return Object.fromEntries(entries.slice(0, MAX_WIDGETS));
}

export function parseLayout(body: unknown): OverviewLayout {
  const b = (body ?? {}) as Record<string, unknown>;
  return { order: ids(b.order), enabled: ids(b.enabled), disabled: ids(b.disabled), places: places(b.places) };
}

/** Which Overview widgets are on, and which quadrants they sit in (arranged in Edit Widgets). */
export function overviewRoutes(db: Db['db']) {
  const app = new Hono();
  app.get('/overview/layout', (c) => c.json(getSetting<OverviewLayout>(db, SETTING, EMPTY_LAYOUT)));
  app.put('/overview/layout', async (c) => {
    const layout = parseLayout(await c.req.json().catch(() => null));
    setSetting(db, SETTING, layout);
    return c.json(layout);
  });
  return app;
}
