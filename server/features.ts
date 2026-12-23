import type { Hono } from 'hono';
import { calendarRoutes } from './calendar/routes.ts';
import type { CalendarService } from './calendar/service.ts';
import { choreRoutes } from './chores/routes.ts';
import { ChoreStore } from './chores/store.ts';
import type { config } from './config.ts';
import { loadCustomFeatures } from './custom.ts';
import type { Db } from './db/index.ts';
import type { StoreAdapter } from './meals/deals/adapter.ts';
import { dealRoutes } from './meals/deals/routes.ts';
import { DealService } from './meals/deals/service.ts';
import { createRecipeImporter } from './meals/import.ts';
import { mealImportRoutes } from './meals/importRoutes.ts';
import { mealRoutes } from './meals/routes.ts';
import { createRecipeSearch } from './meals/search.ts';
import { mealSearchRoutes } from './meals/searchRoutes.ts';
import { shoppingRoutes } from './meals/shoppingRoutes.ts';
import { ShoppingStore } from './meals/shoppingStore.ts';
import { MealStore } from './meals/store.ts';
import { PushService } from './notifications/push.ts';
import { notificationRoutes } from './notifications/routes.ts';
import { getPeople } from './people.ts';
import { weatherRoutes, type WeatherService } from './weather.ts';

/** Shared things a feature's routes may need. Services with background work are made once in index.ts and passed in. */
export type FeatureContext = {
  db: Db['db'];
  calendar: CalendarService;
  weather: WeatherService;
  /** Grocery deals, made once in index.ts with its scheduler. Tests and other callers get a plain one. */
  deals?: DealService;
  /** Web push, made once in index.ts. Tests and other callers get one that never sends. */
  push?: PushService;
};

/** What a feature's `start` gets: everything its routes do, plus what background work tends to need. */
export type StartContext = FeatureContext & {
  /** Check `config.preview` first: a preview must not touch real things or start timers. */
  config: typeof config;
  /** The open database itself, for a backup or plain SQL. */
  sqlite: Db['sqlite'];
};

export type ServerFeature = {
  /** Same id as the web feature (web/src/features/<id>/), when there is one. */
  id: string;
  /** Mounted under /api. Prefix paths with the feature id (`/chores/...`) so features don't collide. */
  routes?: (ctx: FeatureContext) => Hono;
  /**
   * The feature's own tables, for features in custom/: SQL scripts, each run once, in order, before anything else.
   * To change a table later, add another script to the end; never edit one that has run. (Features in the main repo
   * use server/db/schema.ts instead.) See server/featureTables.ts.
   */
  tables?: string[];
  /** Grocery stores to read deals from, for features in custom/. See docs/adding-a-grocery-store.md. */
  dealStores?: StoreAdapter[];
  /** Background work, started once with the server (not in tests). Returns how to stop it, if it needs stopping. */
  start?: (ctx: StartContext) => void | (() => void | Promise<void>);
  /**
   * Someone was removed in Settings → People. Clear what this feature stores about them that would otherwise
   * act on a person who's gone (an assignment, a reminder). History of what they did can keep the id:
   * the web app shows an id it doesn't know without a name. See server/people.ts.
   */
  personRemoved?: (ctx: FeatureContext, personId: string) => void;
};

// Each feature's API. Add a line here for a new one in the main repo (see docs/features.md); a fork's own go in custom/.
const builtIn: ServerFeature[] = [
  { id: 'calendar', routes: ({ calendar }) => calendarRoutes(calendar), personRemoved: ({ calendar }, personId) => calendar.forgetPerson(personId) },
  { id: 'chores', routes: ({ db }) => choreRoutes(new ChoreStore(db)), personRemoved: ({ db }, personId) => new ChoreStore(db).unassign(personId) },
  { id: 'weather', routes: ({ weather }) => weatherRoutes(weather) },
  {
    id: 'meals',
    routes: ({ db, deals }) => {
      const meals = new MealStore(db);
      return mealRoutes(meals)
        .route('/', mealImportRoutes(meals, createRecipeImporter()))
        .route('/', mealSearchRoutes(meals, createRecipeSearch()))
        .route('/', shoppingRoutes(new ShoppingStore(db)))
        .route('/', dealRoutes(deals ?? new DealService({ db })));
    },
    personRemoved: ({ db }, personId) => new MealStore(db).clearCook(personId),
  },
  {
    id: 'notifications',
    routes: ({ db, push }) => notificationRoutes(push ?? new PushService({ db }), () => getPeople(db).map((p) => p.id)),
    personRemoved: ({ db, push }, personId) => (push ?? new PushService({ db })).forgetPerson(personId),
  },
];

const custom = await loadCustomFeatures(builtIn.map((f) => f.id));
/** What's wrong with the features in custom/. The server runs without the broken ones; `npm run check` fails. */
export const customProblems = custom.problems;
custom.problems.forEach((p) => console.error(`[custom] ${p}`));

export const serverFeatures: ServerFeature[] = [...builtIn, ...custom.features];

/** Starts every feature's background work. One that fails is logged and doesn't stop the rest. Returns how to stop it all. */
export function startFeatures(features: ServerFeature[], ctx: StartContext): () => Promise<void> {
  const stops: [string, () => void | Promise<void>][] = [];
  for (const { id, start } of features) {
    try {
      const stop = start?.(ctx);
      if (stop) stops.push([id, stop]);
    } catch (err) {
      console.error(`[${id}] couldn't start`, err);
    }
  }
  return async () => {
    await Promise.all(stops.map(async ([id, stop]) => {
      try {
        await stop();
      } catch (err) {
        console.error(`[${id}] couldn't stop`, err);
      }
    }));
  };
}
