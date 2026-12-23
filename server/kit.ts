// What a feature in custom/ needs from the server, in one place. Import from here rather than from the files
// themselves: those can move in an update, this list is kept working.
export type { FeatureContext, ServerFeature, StartContext } from './features.ts';
export { errorHandler, HttpError, dateParam, idParam, jsonObject } from './http.ts';
export { getPeople } from './people.ts';
export { deleteSetting, getSetting, setSetting } from './settings.ts';
export { parseYmd, ymd } from '../shared/dates.ts';
// For reading a grocery store's deals (docs/adding-a-grocery-store.md).
export { notSetUp, storeEnv, type StoreAdapter } from './meals/deals/adapter.ts';
export { DealFetchError, fetchJson, fetchText, isObject, isoDate, money, num, str, type FetchFn, type Json } from './meals/deals/http.ts';
export { centralParts, dueDaily, type FetchLog } from './meals/deals/schedule.ts';
export type { AskJson, FetchedDeal, FetcherDeps, FetchResult } from './meals/deals/types.ts';
