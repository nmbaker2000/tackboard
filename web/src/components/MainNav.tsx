import { registry } from '../features/index.ts';
import { Boundary } from './Boundary.tsx';
import { go, type View } from '../nav.ts';

/** Overview, then each feature's tab in order (Calendar, Chores, …). */
export function MainNav({ view }: { view: View }) {
  const tab = (value: View, label: string) => (
    <button key={value} role="tab" aria-selected={view === value} className={`nav-tab${view === value ? ' active' : ''}`} onClick={() => go(value)}>
      {label}
    </button>
  );

  return (
    <nav className={`main-nav${view === 'settings' ? ' dimmed' : ''}`} role="tablist">
      {tab('overview', 'Overview')}
      {registry.nav.map((n, i) => ('view' in n ? tab(n.view, n.label) : (
        <Boundary key={i} name="nav" fallback={null}>
          <n.component view={view} />
        </Boundary>
      )))}
    </nav>
  );
}
