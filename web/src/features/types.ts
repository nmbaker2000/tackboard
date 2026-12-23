import type { ComponentType } from 'react';
import type { Shell } from '../shell.tsx';

/** What a widget takes up on the Overview's 2×2 grid: one quadrant, a whole row (wide) or a whole column (tall). */
export type Shape = 'single' | 'wide' | 'tall';

export type WidgetProps = {
  /** The widget's size right now, for one that wants to show more when it has the room. */
  shape: Shape;
};

export type WidgetDef = {
  /** Unique across all features; saved in the Overview layout setting, so don't rename it. Lower case, digits and dashes. */
  id: string;
  /** Shown when arranging the Overview. */
  title: string;
  description?: string;
  /** The size it gets when it's added, if there's room (otherwise a single quadrant). The family can change it. Default single. */
  size?: Shape;
  /** Renders inside the widget's panel. Use `useShell()` for the time, navigation and sheets. */
  component: ComponentType<WidgetProps>;
  /** Where it goes before anyone reorders the Overview. Lower is further left. Default 100. */
  order?: number;
  /** Whether it's on the Overview before anyone arranges it. Default true. */
  defaultEnabled?: boolean;
};

/** A screen of its own, at `#/<id>`. */
export type ViewDef = {
  /** Unique across all features; also the URL (`#/<id>`). */
  id: string;
  component: ComponentType;
  /** What the + button does on this screen. Without one, the button is hidden. */
  fab?: { label: string; run: (shell: Shell) => void };
};

/** A tab in the main nav: either a plain tab that opens one view, or a custom component (like Calendar's Day/Week/Month). */
export type NavDef = { order: number } & ({ label: string; view: string } | { component: ComponentType<{ view: string }> });

/** An entry in the Overview's + menu ("New Event", "New Chore"). */
export type AddActionDef = { label: string; order?: number; run: (shell: Shell) => void };

/** A step in first-run setup: a heading, a sentence under it, and the step itself (usually the feature's Settings group). */
export type SetupStepDef = { order?: number; title: string; description: string; component: ComponentType };

export type FeatureDef = {
  /** Unique, kebab-case. Matches the folder name. */
  id: string;
  views?: ViewDef[];
  nav?: NavDef;
  widgets?: WidgetDef[];
  addActions?: AddActionDef[];
  /** Extra things in the top bar, next to the date (like the weather). */
  header?: { order?: number; component: ComponentType };
  /** A message above every screen while something needs the family's attention. Renders null the rest of the time. */
  notice?: { order?: number; component: ComponentType };
  /** A group in Settings, between People and Overview. */
  settings?: { order?: number; component: ComponentType };
  /**
   * An optional step in first-run setup, after "Who lives here?" (views/SetupView.tsx): something worth setting
   * once on a new install. The component saves as it goes, like a Settings group, and the family can skip it,
   * so everything in it must also be reachable from Settings.
   */
  setup?: SetupStepDef;
};

/** Identity function that type-checks a feature. Each `features/<id>/feature.tsx` and `custom/<id>/feature.tsx` default-exports one. */
export function defineFeature(feature: FeatureDef): FeatureDef {
  return feature;
}
