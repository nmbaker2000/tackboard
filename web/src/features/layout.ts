import { EMPTY_LAYOUT, type OverviewLayout, type Place } from '../../../shared/overview.ts';
import type { Shape, WidgetDef } from './types.ts';

/** A widget with its on/off state and, when on, the quadrant(s) it sits in. */
export type PlacedWidget = { widget: WidgetDef; enabled: boolean; place?: Place };

/** A quadrant of the Overview: 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right. */
export type Cell = 0 | 1 | 2 | 3;

const CELLS: Record<Place, Cell[]> = { tl: [0], tr: [1], bl: [2], br: [3], top: [0, 1], bottom: [2, 3], left: [0, 2], right: [1, 3] };
export const SINGLE: Place[] = ['tl', 'tr', 'bl', 'br'];
/** Free quadrants fill down the left column first, then the right, like the old left-to-right columns. */
const FILL_ORDER: Cell[] = [0, 2, 1, 3];

export const cellsOf = (place: Place): Cell[] => CELLS[place];

export function shapeOf(place: Place): Shape {
  if (place === 'top' || place === 'bottom') return 'wide';
  if (place === 'left' || place === 'right') return 'tall';
  return 'single';
}

/** The place of the given shape that covers `cell`. */
export function placeAt(cell: Cell, shape: Shape): Place {
  if (shape === 'wide') return cell < 2 ? 'top' : 'bottom';
  if (shape === 'tall') return cell % 2 === 0 ? 'left' : 'right';
  return SINGLE[cell];
}

/** Changes a place's shape, keeping its first quadrant. */
export const reshape = (place: Place, shape: Shape): Place => placeAt(cellsOf(place)[0], shape);

/** Quadrants nobody sits in (leaving out widget `ignore`), in fill order. */
export function freeCells(list: PlacedWidget[], ignore?: string): Cell[] {
  const taken = new Set(list.flatMap((p) => (p.place && p.widget.id !== ignore ? cellsOf(p.place) : [])));
  return FILL_ORDER.filter((c) => !taken.has(c));
}

/** The size a widget would like when it's added. */
const preferred = (widget: WidgetDef): Shape => widget.size ?? 'single';

/**
 * Finds a place for each switched-on widget that has none, in list order (changes `list`). A widget gets the shape
 * it wants only if that still leaves a quadrant for each one after it; any that don't fit are switched off.
 */
function fillGaps(list: PlacedWidget[], want: (p: PlacedWidget) => Shape) {
  const waiting = list.filter((p) => p.enabled && !p.place);
  waiting.forEach((p, i) => {
    const free = freeCells(list);
    if (!free.length) {
      p.enabled = false;
      return;
    }
    const roomy = free
      .map((c) => placeAt(c, want(p)))
      .find((place) => cellsOf(place).every((c) => free.includes(c)) && free.length - cellsOf(place).length >= waiting.length - i - 1);
    p.place = roomy ?? SINGLE[free[0]];
  });
}

/**
 * Every registered widget in Overview order with its on/off state and place. Saved ones keep their saved place;
 * widgets the layout has never seen (just added in code) slot in by their default order. Ids for widgets that no
 * longer exist are ignored. Switched-on widgets without a place fill the free quadrants; any that don't fit are off.
 */
export function resolveLayout(widgets: WidgetDef[], saved: OverviewLayout): PlacedWidget[] {
  const rank = new Map(saved.order.map((id, i) => [id, i]));
  const known = widgets.filter((w) => rank.has(w.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const result = [...known];
  // `widgets` is already sorted by default order; put each new one just before the first known widget that
  // comes after it by default, so a new widget lands where its author meant it to.
  widgets.forEach((w, i) => {
    if (rank.has(w.id)) return;
    const after = widgets.slice(i + 1).find((x) => rank.has(x.id));
    const at = after ? result.indexOf(after) : result.length;
    result.splice(at, 0, w);
  });
  const placed = result.map((widget) => ({
    widget,
    enabled: saved.enabled.includes(widget.id) || (!saved.disabled.includes(widget.id) && widget.defaultEnabled !== false),
  }));
  return arrange(placed, saved.places ?? {});
}

/** Gives switched-on widgets their saved place (the first one wins an overlap), then packs the rest into what's free. */
function arrange(list: PlacedWidget[], places: Partial<Record<string, Place>>): PlacedWidget[] {
  const out: PlacedWidget[] = list.map((p) => ({ widget: p.widget, enabled: p.enabled }));
  for (const p of out) {
    const place = p.enabled ? places[p.widget.id] : undefined;
    if (place && cellsOf(place).every((c) => freeCells(out).includes(c))) p.place = place;
  }
  fillGaps(out, (p) => preferred(p.widget));
  return out;
}

/**
 * Puts a widget at `place`, switching it on. Widgets in the way move to free quadrants, keeping their shape if they
 * can, or are switched off if there's no room left.
 */
export function moveTo(list: PlacedWidget[], id: string, place: Place): PlacedWidget[] {
  const cells = cellsOf(place);
  const shapes = new Map(list.map((p) => [p.widget.id, p.place ? shapeOf(p.place) : preferred(p.widget)]));
  const inWay = (p: PlacedWidget) => p.place && cellsOf(p.place).some((c) => cells.includes(c));
  const out: PlacedWidget[] = list.map((p) => (p.widget.id === id ? { ...p, enabled: true, place } : inWay(p) ? { ...p, place: undefined } : { ...p }));
  fillGaps(out, (p) => shapes.get(p.widget.id)!);
  return out;
}

/** Drops a widget that's on the Overview at `cell`, keeping its shape. Whatever was there trades places with it. */
export function dropAt(list: PlacedWidget[], id: string, cell: Cell): PlacedWidget[] {
  const from = list.find((p) => p.widget.id === id)?.place;
  if (!from) return list;
  const to = placeAt(cell, shapeOf(from));
  return to === from ? list : moveTo(list, id, to);
}

/** Adds a widget at an empty `cell`: in the shape it prefers if there's room, otherwise in just that quadrant. */
export function addAt(list: PlacedWidget[], id: string, cell: Cell): PlacedWidget[] {
  const widget = list.find((p) => p.widget.id === id)?.widget;
  if (!widget) return list;
  const want = placeAt(cell, preferred(widget));
  const free = freeCells(list, id);
  return moveTo(list, id, cellsOf(want).every((c) => free.includes(c)) ? want : SINGLE[cell]);
}

/** Puts widget `next` exactly where widget `id` is, and takes `id` off. */
export function replaceWith(list: PlacedWidget[], id: string, next: string): PlacedWidget[] {
  const place = list.find((p) => p.widget.id === id)?.place;
  return place ? moveTo(switchOff(list, id), next, place) : list;
}

/** Widgets that were on the Overview in `before` and aren't in `after`. */
export function droppedOff(before: PlacedWidget[], after: PlacedWidget[]): WidgetDef[] {
  const on = new Set(after.filter((p) => p.place).map((p) => p.widget.id));
  return before.filter((p) => p.place && !on.has(p.widget.id)).map((p) => p.widget);
}

export function switchOff(list: PlacedWidget[], id: string): PlacedWidget[] {
  return list.map((p) => (p.widget.id === id ? { widget: p.widget, enabled: false } : p));
}

/**
 * The layout to save after a change. Whether a widget this version of the app doesn't have was on or off is carried
 * over from `saved`, so taking a feature out for a while doesn't forget what the family chose.
 */
export function toLayout(placed: PlacedWidget[], saved: OverviewLayout = EMPTY_LAYOUT): OverviewLayout {
  const known = new Set(placed.map((p) => p.widget.id));
  const unknown = (ids: string[]) => ids.filter((id) => !known.has(id));
  return {
    order: [...placed.map((p) => p.widget.id), ...unknown(saved.order)],
    enabled: [...placed.filter((p) => p.enabled).map((p) => p.widget.id), ...unknown(saved.enabled)],
    disabled: [...placed.filter((p) => !p.enabled).map((p) => p.widget.id), ...unknown(saved.disabled)],
    places: Object.fromEntries(placed.flatMap((p) => (p.enabled && p.place ? [[p.widget.id, p.place]] : []))),
  };
}

export type GridItem = { widget: WidgetDef; place: Place; row: string; column: string };
export type Grid = { rows: number; columns: number; items: GridItem[] };

/** CSS `grid-row`/`grid-column` for a place, on a grid of quadrants numbered 1–2. */
export function gridArea(place: Place, rows: number[] = [0, 1], cols: number[] = [0, 1]) {
  const cells = cellsOf(place);
  const span = (keep: number[], of: number[]) => `${keep.indexOf(Math.min(...of)) + 1} / ${keep.indexOf(Math.max(...of)) + 2}`;
  return { gridRow: span(rows, cells.map((c) => c >> 1)), gridColumn: span(cols, cells.map((c) => c & 1)) };
}

/**
 * The Overview as CSS grid placements. A row or column with nothing in it is dropped, so the widgets that are there
 * get the room. Items come in reading order (top to bottom, then left to right), which is how a phone stacks them.
 */
export function toGrid(list: PlacedWidget[]): Grid {
  const shown = list.filter((p): p is PlacedWidget & { place: Place } => p.enabled && !!p.place);
  const used = shown.flatMap((p) => cellsOf(p.place));
  const rows = [0, 1].filter((r) => used.some((c) => c >> 1 === r));
  const cols = [0, 1].filter((k) => used.some((c) => (c & 1) === k));
  const items = shown
    .map((p) => {
      const { gridRow, gridColumn } = gridArea(p.place, rows, cols);
      return { widget: p.widget, place: p.place, row: gridRow, column: gridColumn };
    })
    .sort((a, b) => cellsOf(a.place)[0] - cellsOf(b.place)[0]);
  return { rows: rows.length, columns: cols.length, items };
}
