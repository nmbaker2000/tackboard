import { describe, expect, it } from 'vitest';
import { EMPTY_LAYOUT, PLACES, type OverviewLayout, type Place } from '../../../shared/overview.ts';
import { addAt, cellsOf, dropAt, droppedOff, moveTo, replaceWith, reshape, resolveLayout, switchOff, toGrid, toLayout } from './layout.ts';
import type { Shape, WidgetDef } from './types.ts';

const widget = (id: string, size: Shape = 'tall', extra: Partial<WidgetDef> = {}): WidgetDef => ({ id, title: id, size, component: () => null, ...extra });
const shown = (placed: ReturnType<typeof resolveLayout>) => placed.map((p) => `${p.widget.id}${p.enabled ? '' : ' (off)'}`);

describe('resolveLayout', () => {
  const all = [widget('a'), widget('b'), widget('c', 'tall', { defaultEnabled: false })];

  it('uses default order and on/off state before anything is saved', () => {
    expect(shown(resolveLayout(all, EMPTY_LAYOUT))).toEqual(['a', 'b', 'c (off)']);
  });

  it('keeps the saved order and switches', () => {
    expect(shown(resolveLayout(all, { order: ['c', 'a', 'b'], enabled: ['c'], disabled: ['a'] }))).toEqual(['c', 'a (off)', 'b']);
  });

  it('slots a newly added widget in by its default position', () => {
    const withNew = [widget('a'), widget('new'), widget('b')];
    expect(shown(resolveLayout(withNew, { order: ['b', 'a'], enabled: [], disabled: [] }))).toEqual(['new', 'b', 'a']);
    expect(shown(resolveLayout([...all, widget('last')], { order: ['b', 'a', 'c'], enabled: [], disabled: [] }))).toEqual(['b', 'a', 'c (off)', 'last']);
  });

  it('ignores saved ids for widgets that no longer exist', () => {
    expect(shown(resolveLayout([widget('a')], { order: ['gone', 'a'], enabled: ['gone'], disabled: [] }))).toEqual(['a']);
  });

  it('round-trips through toLayout', () => {
    const placed = resolveLayout(all, { order: ['b', 'c', 'a'], enabled: ['c'], disabled: ['b'] });
    expect(toLayout(placed)).toEqual({ order: ['b', 'c', 'a'], enabled: ['c', 'a'], disabled: ['b'], places: { c: 'left', a: 'right' } });
    expect(resolveLayout(all, toLayout(placed))).toEqual(placed);
  });
});

const where = (placed: ReturnType<typeof resolveLayout>) => Object.fromEntries(placed.map((p) => [p.widget.id, p.enabled ? p.place : 'off']));

describe('placing widgets', () => {
  it('gives the first two big widgets a column each, like the old Overview', () => {
    expect(where(resolveLayout([widget('today', 'tall'), widget('up-next')], EMPTY_LAYOUT))).toEqual({ today: 'left', 'up-next': 'right' });
  });

  it('shrinks widgets to single quadrants when more are on', () => {
    const four = [widget('a', 'tall'), widget('b'), widget('c', 'single'), widget('d')];
    expect(where(resolveLayout(four.slice(0, 3), EMPTY_LAYOUT))).toEqual({ a: 'left', b: 'tr', c: 'br' });
    expect(where(resolveLayout(four, EMPTY_LAYOUT))).toEqual({ a: 'tl', b: 'bl', c: 'tr', d: 'br' });
    expect(where(resolveLayout([...four, widget('e')], EMPTY_LAYOUT))).toEqual({ a: 'tl', b: 'bl', c: 'tr', d: 'br', e: 'off' });
  });

  it('keeps saved places, and fits a new widget into a free quadrant', () => {
    const saved: OverviewLayout = { order: ['a', 'b'], enabled: ['a', 'b'], disabled: [], places: { a: 'top', b: 'bl' } };
    expect(where(resolveLayout([widget('a'), widget('b'), widget('new')], saved))).toEqual({ a: 'top', b: 'bl', new: 'br' });
  });

  it('lets the first widget win when saved places overlap', () => {
    expect(where(resolveLayout([widget('a'), widget('b')], { order: ['a', 'b'], enabled: [], disabled: [], places: { a: 'left', b: 'tl' } }))).toEqual({ a: 'left', b: 'right' });
  });

  it('moves, resizes and removes', () => {
    const placed = resolveLayout([widget('a', 'tall'), widget('b'), widget('c', 'single')], EMPTY_LAYOUT); // a left, b tr, c br
    // Going wide pushes the widget beside it into a free quadrant…
    const wide = moveTo(placed, 'b', reshape('tr', 'wide'));
    expect(where(wide)).toEqual({ a: 'bl', b: 'top', c: 'br' });
    // …or off the Overview when there isn't one.
    const full = resolveLayout([widget('a'), widget('b'), widget('c'), widget('d')], EMPTY_LAYOUT); // a tl, b bl, c tr, d br
    expect(where(moveTo(full, 'a', 'top'))).toEqual({ a: 'top', b: 'bl', c: 'off', d: 'br' });
    const removed = switchOff(placed, 'c');
    expect(where(removed)).toEqual({ a: 'left', b: 'tr', c: 'off' });
  });

  it('adds a widget in the shape it prefers when there is room, otherwise in the quadrant that was tapped', () => {
    const placed = resolveLayout([widget('a', 'tall'), widget('b'), widget('c', 'single')], EMPTY_LAYOUT); // a left, b tr, c br
    expect(where(addAt(switchOff(placed, 'c'), 'c', 3)).c).toBe('br');
    expect(where(addAt(switchOff(placed, 'b'), 'b', 1)).b).toBe('tr');
    expect(where(addAt(switchOff(switchOff(placed, 'b'), 'c'), 'b', 1)).b).toBe('right');
  });

  it('trades places when a widget is dropped on another', () => {
    const full = resolveLayout([widget('a'), widget('b'), widget('c'), widget('d')], EMPTY_LAYOUT); // a tl, b bl, c tr, d br
    expect(where(dropAt(full, 'a', 3))).toEqual({ a: 'br', b: 'bl', c: 'tr', d: 'tl' });
    const columns = resolveLayout([widget('a'), widget('b')], EMPTY_LAYOUT);
    expect(where(dropAt(columns, 'a', 1))).toEqual({ a: 'right', b: 'left' });
    expect(dropAt(columns, 'a', 2)).toBe(columns); // still its own column
  });

  it('never drops a widget off the Overview by moving one, from any arrangement', () => {
    const four = [widget('a'), widget('b'), widget('c'), widget('d')];
    const options: (Place | null)[] = [null, ...PLACES];
    let tried = 0;
    for (const a of options) for (const b of options) for (const c of options) for (const d of options) {
      const places = Object.fromEntries(Object.entries({ a, b, c, d }).filter(([, p]) => p)) as Record<string, Place>;
      const used = Object.values(places).flatMap(cellsOf);
      if (new Set(used).size !== used.length) continue;
      const disabled = ['a', 'b', 'c', 'd'].filter((id) => !places[id]);
      const start = resolveLayout(four, { order: ['a', 'b', 'c', 'd'], enabled: Object.keys(places), disabled, places });
      for (const id of Object.keys(places)) for (const cell of [0, 1, 2, 3] as const) {
        const next = dropAt(start, id, cell);
        expect(droppedOff(start, next)).toEqual([]);
        const now = next.flatMap((p) => (p.place ? cellsOf(p.place) : []));
        expect(new Set(now).size).toBe(now.length);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(100);
  });

  it('replaces a widget in the same place, even when the Overview is full', () => {
    const placed = resolveLayout([widget('a'), widget('b'), widget('c', 'tall', { defaultEnabled: false })], EMPTY_LAYOUT);
    expect(where(replaceWith(placed, 'a', 'c'))).toEqual({ a: 'off', b: 'right', c: 'left' });
  });

  it('says which widgets a change pushed off', () => {
    const full = resolveLayout([widget('a'), widget('b'), widget('c'), widget('d')], EMPTY_LAYOUT);
    expect(droppedOff(full, moveTo(full, 'a', 'top')).map((w) => w.id)).toEqual(['c']);
  });
});

describe('toLayout', () => {
  it('remembers whether a widget this version does not have was on or off', () => {
    const saved: OverviewLayout = { order: ['gone', 'a', 'hidden'], enabled: ['gone', 'a'], disabled: ['hidden'] };
    expect(toLayout(resolveLayout([widget('a')], saved), saved)).toEqual({ order: ['a', 'gone', 'hidden'], enabled: ['a', 'gone'], disabled: ['hidden'], places: { a: 'left' } });
  });
});

describe('toGrid', () => {
  it('places widgets in reading order', () => {
    const grid = toGrid(resolveLayout([widget('a', 'tall'), widget('b'), widget('c', 'single')], EMPTY_LAYOUT));
    expect(grid.items.map((i) => [i.widget.id, i.row, i.column])).toEqual([
      ['a', '1 / 3', '1 / 2'],
      ['b', '1 / 2', '2 / 3'],
      ['c', '2 / 3', '2 / 3'],
    ]);
    expect([grid.rows, grid.columns]).toEqual([2, 2]);
  });

  it('drops empty rows and columns', () => {
    const grid = toGrid(resolveLayout([widget('a'), widget('b')], { order: [], enabled: [], disabled: [], places: { a: 'tl', b: 'tr' } }));
    expect([grid.rows, grid.columns]).toEqual([1, 2]);
    expect(toGrid(resolveLayout([widget('a')], { order: [], enabled: [], disabled: [], places: { a: 'right' } })).items[0]).toMatchObject({ row: '1 / 3', column: '1 / 2' });
  });
});
