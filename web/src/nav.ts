import { useEffect, useState } from 'react';

/** A screen id: 'overview', 'settings', or a view a feature registers (see features/types.ts). */
export type View = string;
export const HOME: View = 'overview';

function parse(): { view: View; params: URLSearchParams } {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { view: path || HOME, params: new URLSearchParams(query) };
}

/** Hash routing (#/week) so a reload or the installed app keeps its place. Unknown views are the caller's to handle. */
export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onHash = () => setRoute(parse());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

/** Where widgets are arranged: the Overview, in edit mode. */
export const EDIT_WIDGETS: View = 'overview?edit=1';

export function go(view: View) {
  location.hash = `#/${view}`;
}

/** On the fridge, drift back to the overview after a few idle minutes on another screen (or while arranging widgets). */
export function useReturnHome(atHome: boolean, idleMs = 3 * 60_000) {
  useEffect(() => {
    if (atHome) return;
    let timer = setTimeout(() => go(HOME), idleMs);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => go(HOME), idleMs);
    };
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [atHome, idleMs]);
}
