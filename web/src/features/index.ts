import { buildRegistry } from './registry.ts';
import type { FeatureDef } from './types.ts';

// Every features/<id>/feature.tsx is picked up automatically, and so is every custom/<id>/feature.tsx: a fork's own
// features (custom/README.md). Nothing else needs to list them.
const modules = import.meta.glob<FeatureDef>(['./*/feature.tsx', '../../../custom/*/feature.tsx'], { eager: true, import: 'default' });

export const registry = buildRegistry(Object.values(modules));
registry.problems.forEach((p) => console.error(`[features] ${p}`));

declare global {
  interface Window {
    /** Every view id, so `scripts/check-layout.ts` can visit each screen without a hand-kept list. */
    __tackboardViews?: string[];
    /** Every widget id, so it can see each one at each size. */
    __tackboardWidgets?: string[];
  }
}
if (typeof window !== 'undefined') {
  window.__tackboardViews = [...registry.views.keys()];
  window.__tackboardWidgets = registry.widgets.map((w) => w.id);
}
