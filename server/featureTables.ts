import type { Db } from './db/index.ts';
import type { ServerFeature } from './features.ts';
import { getSetting, setSetting } from './settings.ts';

/**
 * Creates and updates the tables of features that keep their own (`tables` in features.ts), apart from the numbered
 * migrations in db/migrations: a fork's tables there would clash with, or hide, the ones that come with an update.
 * How many of a feature's scripts have run is kept in the settings table. Returns the features that are good to go;
 * one whose script fails is logged and left out, with its database changes undone.
 */
export function createFeatureTables(db: Db['db'], features: ServerFeature[]): ServerFeature[] {
  return features.filter(({ id, tables = [] }) => {
    const key = `tables.${id}`;
    try {
      tables.slice(getSetting(db, key, 0)).forEach((script) =>
        db.$client.transaction(() => {
          db.$client.exec(script);
          setSetting(db, key, getSetting(db, key, 0) + 1);
        })(),
      );
      return true;
    } catch (err) {
      console.error(`[${id}] couldn't set up its tables, so it's off`, err);
      return false;
    }
  });
}
