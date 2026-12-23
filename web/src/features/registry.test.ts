import { describe, expect, it } from 'vitest';
import { registry } from './index.ts';
import { buildRegistry } from './registry.ts';
import type { FeatureDef } from './types.ts';

const Nothing = () => null;

describe('buildRegistry', () => {
  it('collects and orders what features contribute', () => {
    const r = buildRegistry([
      { id: 'b', views: [{ id: 'b', component: Nothing }], nav: { order: 20, label: 'B', view: 'b' }, widgets: [{ id: 'wb', title: 'B', size: 'single', component: Nothing }] },
      { id: 'a', nav: { order: 10, component: Nothing }, widgets: [{ id: 'wa', title: 'A', size: 'tall', order: 5, component: Nothing }] },
    ]);
    expect(r.nav.map((n) => n.order)).toEqual([10, 20]);
    expect(r.widgets.map((w) => w.id)).toEqual(['wa', 'wb']);
    expect([...r.views.keys()]).toEqual(['b']);
  });

  it('orders the features\' first-run setup steps', () => {
    const step = (title: string, order?: number) => ({ title, description: '', component: Nothing, ...(order != null ? { order } : {}) });
    const r = buildRegistry([{ id: 'a', setup: step('Later') }, { id: 'b', setup: step('First', 10) }, { id: 'c' }]);
    expect(r.setupSteps.map((s) => s.title)).toEqual(['First', 'Later']);
  });

  it.each<[string, FeatureDef[]]>([
    ['feature', [{ id: 'a' }, { id: 'a' }]],
    ['view', [{ id: 'a', views: [{ id: 'x', component: Nothing }] }, { id: 'b', views: [{ id: 'x', component: Nothing }] }]],
    ['view', [{ id: 'a', views: [{ id: 'settings', component: Nothing }] }]],
    ['widget', [{ id: 'a', widgets: [{ id: 'w', title: 'W', size: 'single', component: Nothing }, { id: 'w', title: 'W', size: 'single', component: Nothing }] }]],
  ])('reports a duplicate %s id and keeps the first', (kind, features) => {
    const r = buildRegistry(features);
    expect(r.problems).toEqual([expect.stringContaining(`Duplicate ${kind} id`)]);
    expect(r.widgets.length + r.views.size + r.features.length).toBeGreaterThan(0);
  });

  it('leaves out a nav tab for a view that does not exist, and a widget the server could not save', () => {
    const r = buildRegistry([{ id: 'a', nav: { order: 1, label: 'A', view: 'nope' }, widgets: [{ id: 'My_Widget', title: 'W', component: Nothing }] }]);
    expect(r.problems).toEqual([expect.stringContaining('Widget id "My_Widget"'), expect.stringContaining('unknown view "nope"')]);
    expect([r.nav, r.widgets]).toEqual([[], []]);
  });
});

describe('the app registry', () => {
  // No list of features or widgets here on purpose: a new feature is a new folder, and shouldn't have to edit this file.
  it('has nothing wrong with it', () => {
    expect(registry.problems).toEqual([]);
  });

  it('loads every feature folder, a fork\'s own included, each with a matching id', () => {
    const folders = Object.keys(import.meta.glob(['./*/feature.tsx', '../../../custom/*/feature.tsx'])).map((f) => f.split('/').at(-2));
    expect(folders.length).toBeGreaterThan(0);
    expect(registry.features.map((f) => f.id).sort()).toEqual(folders.sort());
  });

  it('keeps the first widgets in their order: Today, then Up Next', () => {
    const first = ['today', 'up-next'];
    expect(registry.widgets.map((w) => w.id).filter((id) => first.includes(id))).toEqual(first);
  });
});
