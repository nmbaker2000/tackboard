import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ServerFeature } from './features.ts';

const customDir = resolve(import.meta.dirname, '..', 'custom');

/**
 * Loads the server half of a fork's own features: every custom/<id>/server.ts, which default-exports a ServerFeature
 * (see custom/README.md). One that can't be loaded is left out and described in `problems`, so a mistake in it
 * doesn't take the calendar down with it.
 */
export async function loadCustomFeatures(taken: string[], dir = customDir): Promise<{ features: ServerFeature[]; problems: string[] }> {
  const features: ServerFeature[] = [];
  const problems: string[] = [];
  const folders = existsSync(dir) ? readdirSync(dir).sort() : [];
  for (const id of folders) {
    const file = join(dir, id, 'server.ts');
    if (!existsSync(file)) continue;
    try {
      const { default: feature } = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default?: ServerFeature };
      if (feature?.id !== id) problems.push(`custom/${id}/server.ts must default-export a feature with the id "${id}"`);
      else if (taken.includes(id)) problems.push(`custom/${id} has the same id as a built-in feature`);
      else features.push(feature);
    } catch (err) {
      problems.push(`custom/${id}/server.ts couldn't be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { features, problems };
}
