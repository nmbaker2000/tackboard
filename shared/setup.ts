import type { Person } from './calendar.ts';

/** `GET /api/setup`: whether this is a new install that hasn't been set up, and the people entered so far. */
export type SetupStatus = { needed: boolean; people: Person[] };
