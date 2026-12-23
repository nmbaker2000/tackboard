import { Group } from '../components/controls.tsx';
import { useOverviewLayout } from '../features/useOverviewLayout.ts';
import { EDIT_WIDGETS, go } from '../nav.ts';

/** Settings → Overview: what's on it now, and the way to where it's arranged. */
export function OverviewSection() {
  const { placed, ready } = useOverviewLayout();
  const shown = placed.filter((p) => p.place).map((p) => p.widget.title);
  return (
    <Group header="Overview" footer={ready ? (shown.length ? `Showing ${shown.join(', ')}.` : 'No widgets yet.') : undefined}>
      <button className="row row-button" onClick={() => go(EDIT_WIDGETS)}>
        Edit Widgets
      </button>
    </Group>
  );
}
