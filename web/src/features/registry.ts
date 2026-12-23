import { WIDGET_ID } from '../../../shared/overview.ts';
import type { AddActionDef, FeatureDef, NavDef, SetupStepDef, ViewDef, WidgetDef } from './types.ts';

/** Views the app shell owns itself; features can't use these ids. */
export const CORE_VIEWS = ['overview', 'settings'];

export type Registry = {
  features: FeatureDef[];
  views: Map<string, ViewDef>;
  nav: NavDef[];
  widgets: WidgetDef[];
  addActions: AddActionDef[];
  headers: NonNullable<FeatureDef['header']>[];
  notices: NonNullable<FeatureDef['notice']>[];
  settings: NonNullable<FeatureDef['settings']>[];
  setupSteps: SetupStepDef[];
  /** What's wrong with the features, in words. `npm run check` fails if there's anything here. */
  problems: string[];
};

const byOrder = <T extends { order?: number }>(list: T[]) => [...list].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

/**
 * Collects what every feature contributes, sorted. Something that can't work (an id already taken, a tab for a screen
 * that isn't there) is left out and listed in `problems`: the tests fail on those, but a fridge that somehow gets one
 * still shows everything else rather than a blank screen.
 */
export function buildRegistry(all: FeatureDef[]): Registry {
  const problems: string[] = [];
  const seen = (kind: string) => {
    const ids = new Set<string>();
    return (id: string, owner: string) => {
      if (ids.has(id)) problems.push(`Duplicate ${kind} id "${id}" (in feature "${owner}")`);
      else return Boolean(ids.add(id));
      return false;
    };
  };
  const featureId = seen('feature');
  const viewId = seen('view');
  const widgetId = seen('widget');
  CORE_VIEWS.forEach((id) => viewId(id, 'core'));

  const views = new Map<string, ViewDef>();
  const features = all
    .filter((f) => featureId(f.id, f.id))
    .map((f) => ({
      ...f,
      views: f.views?.filter((v) => viewId(v.id, f.id) && views.set(v.id, v)),
      widgets: f.widgets?.filter((w) => {
        if (WIDGET_ID.test(w.id)) return widgetId(w.id, f.id);
        problems.push(`Widget id "${w.id}" (in feature "${f.id}") must be lower case letters, digits and dashes`);
        return false;
      }),
    }))
    .map((f) => {
      if (!f.nav || !('view' in f.nav) || views.has(f.nav.view)) return f;
      problems.push(`Feature "${f.id}" has a nav tab for unknown view "${f.nav.view}"`);
      return { ...f, nav: undefined };
    });

  const pick = <T>(get: (f: FeatureDef) => T | T[] | undefined) => features.flatMap((f) => get(f) ?? []) as T[];
  return {
    features,
    views,
    nav: byOrder(pick((f) => f.nav)),
    widgets: byOrder(pick((f) => f.widgets)),
    addActions: byOrder(pick((f) => f.addActions)),
    headers: byOrder(pick((f) => f.header)),
    notices: byOrder(pick((f) => f.notice)),
    settings: byOrder(pick((f) => f.settings)),
    setupSteps: byOrder(pick((f) => f.setup)),
    problems,
  };
}
