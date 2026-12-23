/**
 * Where a widget sits on the Overview's 2×2 grid: one quadrant (top-left, top-right, bottom-left, bottom-right),
 * a whole row (two quadrants side by side) or a whole column (two quadrants stacked).
 */
export const PLACES = ['tl', 'tr', 'bl', 'br', 'top', 'bottom', 'left', 'right'] as const;
export type Place = (typeof PLACES)[number];

/**
 * The saved Overview arrangement. Widget ids come from the web app's feature registry; the server only stores them.
 * Widgets in neither list (new ones, or never touched) fall back to their own default order and on/off state.
 */
export type OverviewLayout = {
  /** Widget ids, in the order they were last arranged. */
  order: string[];
  /** Widget ids switched on. */
  enabled: string[];
  /** Widget ids switched off. */
  disabled: string[];
  /** Where each switched-on widget sits. Ones without a place fill whatever quadrants are free. */
  places?: Record<string, Place>;
};

/** What a widget id may look like. The server drops any other id, so a widget with one would never stay where it's put. */
export const WIDGET_ID = /^[a-z0-9-]{1,50}$/;

export const EMPTY_LAYOUT: OverviewLayout = { order: [], enabled: [], disabled: [] };
