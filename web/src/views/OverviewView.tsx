import { Boundary } from '../components/Boundary.tsx';
import { toGrid, shapeOf } from '../features/layout.ts';
import { useOverviewLayout } from '../features/useOverviewLayout.ts';
import { EDIT_WIDGETS, go } from '../nav.ts';
import { useShell } from '../shell.tsx';
import { OverviewEditor } from './OverviewEditor.tsx';

/** The home screen: a 2×2 grid of widgets, each in its quadrant(s). `#/overview?edit=1` arranges them. */
export function OverviewView() {
  const { params } = useShell();
  return params.has('edit') ? <OverviewEditor /> : <OverviewGrid />;
}

function OverviewGrid() {
  const { placed, loading } = useOverviewLayout();
  // Showing the default widgets for a moment, before the family's own, would look like their layout was lost.
  if (loading) return null;
  const grid = toGrid(placed);

  if (!grid.items.length) {
    return (
      <div className="today">
        <button className="empty-state panel" onClick={() => go(EDIT_WIDGETS)}>
          <span className="empty-title">The Overview is empty</span>
          <span className="empty-sub">Tap to add widgets</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="today widget-grid"
      style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}
    >
      {grid.items.map(({ widget: { id, title, component: Widget }, place, row, column }) => (
        <section key={id} className={`panel widget widget-${place} widget-${id}`} style={{ gridRow: row, gridColumn: column }}>
          <Boundary name={`widget ${id}`} title={title}>
            <Widget shape={shapeOf(place)} />
          </Boundary>
        </section>
      ))}
    </div>
  );
}
