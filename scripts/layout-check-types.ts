import type Database from 'better-sqlite3';
import type { Page } from 'playwright-core';

/** What custom/<id>/layout-check.ts default-exports: sample data and extra screens for `npm run check:layout`. */
export type LayoutCheck = {
  /** Same as the folder. `--only=` matches against it. */
  id: string;
  /** Fills the feature with sample data. Make it awkward: long names, many rows. `db` is for what the API can't do. */
  seed?: (ctx: { api: (method: string, path: string, body?: unknown) => Promise<unknown>; db: Database.Database; today: Date }) => Promise<void> | void;
  /** Opens things the check doesn't find by itself (views, tabs and + sheets it does), then calls `audit` on each. */
  steps?: (ctx: { page: Page; open: (hash: string) => Promise<void>; audit: (state: string) => Promise<void> }) => Promise<void>;
};
