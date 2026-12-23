import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Boundary } from './components/Boundary.tsx';
import { Sheet } from './components/Sheet.tsx';
import { go, type View } from './nav.ts';

/** What every view, widget and sheet can reach without props being passed down. */
export type Shell = {
  now: Date;
  view: View;
  params: URLSearchParams;
  go: (view: View) => void;
  /**
   * Shows a sheet on top of any already open. `render` gets a `close` for this sheet and is called on every
   * render, so read live values (like `now`) with `useShell()` inside the sheet rather than capturing them.
   * Returns the same `close`.
   */
  openSheet: (render: (close: () => void) => ReactNode) => () => void;
  closeSheets: () => void;
};

const Ctx = createContext<Shell | null>(null);

type OpenSheet = { id: number; render: (close: () => void) => ReactNode };

export function ShellProvider({ now, view, params, children }: { now: Date; view: View; params: URLSearchParams; children: ReactNode }) {
  const [sheets, setSheets] = useState<OpenSheet[]>([]);
  const nextId = useRef(1);

  const openSheet = useCallback((render: OpenSheet['render']) => {
    const id = nextId.current++;
    setSheets((s) => [...s, { id, render }]);
    return () => setSheets((s) => s.filter((x) => x.id !== id));
  }, []);
  const closeSheets = useCallback(() => setSheets([]), []);

  // Changing screens (including the idle return to the overview) closes any open sheet.
  useEffect(closeSheets, [view, closeSheets]);

  const value = useMemo<Shell>(() => ({ now, view, params, go, openSheet, closeSheets }), [now, view, params, openSheet, closeSheets]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {sheets.map((s) => {
        const close = () => setSheets((list) => list.filter((x) => x.id !== s.id));
        return (
          <Boundary
            key={s.id}
            name="sheet"
            fallback={
              <Sheet title="Something Went Wrong" onClose={close}>
                <p className="quiet">This couldn’t be shown. Close it and try again.</p>
              </Sheet>
            }
          >
            <SheetContent render={s.render} close={close} />
          </Boundary>
        );
      })}
    </Ctx.Provider>
  );
}

/** Calls `render` inside the boundary, so a sheet that can't even be made is caught too. */
function SheetContent({ render, close }: { render: OpenSheet['render']; close: () => void }) {
  return render(close);
}

export function useShell() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useShell outside ShellProvider');
  return v;
}
