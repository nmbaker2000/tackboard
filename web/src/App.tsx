import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import { CloudOffIcon, GearIcon, PlusIcon } from './components/icons.tsx';
import type { SetupStatus } from '../../shared/setup.ts';
import { useQuery } from './api.ts';
import { Boundary } from './components/Boundary.tsx';
import { MainNav } from './components/MainNav.tsx';
import { AppDataProvider, useAppData } from './data.tsx';
import { registry } from './features/index.ts';
import { EDIT_WIDGETS, go, HOME, useReturnHome, useRoute } from './nav.ts';
import { ShellProvider, useShell } from './shell.tsx';
import { useNow } from './useNow.ts';
import { useServerStatus } from './useServerStatus.ts';
import { OverviewView } from './views/OverviewView.tsx';
import { SettingsView } from './views/SettingsView.tsx';
import { SetupView } from './views/SetupView.tsx';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** "10:34" and "PM" separately, so the period can be set smaller. */
function splitTime(d: Date) {
  const parts = timeFmt.formatToParts(d);
  const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  const time = parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim();
  return { time, period };
}

export function App() {
  const now = useNow();
  const route = useRoute();
  // A view no feature registers (an old link, a removed feature) falls back to the overview.
  const view = route.view === 'settings' || registry.views.has(route.view) ? route.view : HOME;
  return (
    <AppDataProvider>
      <ShellProvider now={now} view={view} params={route.params}>
        <Shell />
      </ShellProvider>
    </AppDataProvider>
  );
}

function Shell() {
  const shell = useShell();
  const { now, view, params } = shell;
  const arranging = view === HOME && params.has('edit');
  const server = useServerStatus();
  const { status } = useAppData();
  const setup = useQuery<SetupStatus>('/setup');
  useReturnHome(view === HOME && !arranging);

  /** On the overview, + lists every feature's add action, then Edit Widgets. */
  const [addMenu, setAddMenu] = useState(false);
  useEffect(() => setAddMenu(false), [view, arranging]);

  const featureView = registry.views.get(view);
  const fab = view === HOME ? (arranging ? undefined : { label: 'Add', run: () => setAddMenu(!addMenu) }) : featureView?.fab;
  const { time, period } = splitTime(now);
  const Screen = featureView?.component;

  // A new install opens on setup instead of the app. Nothing shows until the server has said which it is;
  // if it can't be reached, the app's own offline handling takes over.
  if (setup.data?.needed) return <SetupView status={setup.data} />;
  if (!setup.data && setup.loading) return <main className="app" />;

  return (
    <main className="app">
      <header className="topbar">
        <div className="masthead">
          <div className="clock">
            {time}
            <span className="clock-period">{period}</span>
          </div>
          <div className="masthead-date">
            <span className="weekday">{format(now, 'EEEE')}</span>
            <span className="fulldate">{format(now, 'MMMM d')}</span>
            <span className="fulldate short">{format(now, 'MMM d')}</span>
          </div>
          {registry.headers.map(({ component: Extra }, i) => (
            <Boundary key={i} name="header" fallback={null}>
              <Extra />
            </Boundary>
          ))}
        </div>

        <div className="topbar-actions">
          {status?.source === 'demo' && (
            <button className="demo-pill" onClick={() => go('settings')}>
              Demo data
            </button>
          )}
          <MainNav view={view} />
          <button className={`round-button${view === 'settings' ? ' active' : ''}`} onClick={() => go(view === 'settings' ? HOME : 'settings')} aria-label="Settings">
            <GearIcon />
          </button>
        </div>
      </header>

      {server.state === 'offline' && (
        <div className="offline-pill">
          <CloudOffIcon size={18} />
          Offline since {timeFmt.format(server.since)} · showing saved info
        </div>
      )}

      {registry.notices.map(({ component: Notice }, i) => (
        <Notice key={i} />
      ))}

      <div className="content" key={view}>
        {view === HOME && <OverviewView />}
        {view === 'settings' && <SettingsView version={server.state === 'online' ? server.health.version.describe : undefined} />}
        {Screen && (
          <Boundary name={view}>
            <Screen />
          </Boundary>
        )}
      </div>

      {fab && (
        <button className={`fab${addMenu ? ' open' : ''}`} onClick={() => fab.run(shell)} aria-label={fab.label} aria-expanded={view === HOME ? addMenu : undefined}>
          <PlusIcon size={34} strokeWidth={2.4} />
        </button>
      )}

      {addMenu && (
        <div className="add-menu-backdrop" onClick={() => setAddMenu(false)}>
          <div className="add-menu" role="menu" onClick={(e) => e.stopPropagation()}>
            {registry.addActions.map((a) => (
              <button
                key={a.label}
                role="menuitem"
                onClick={() => {
                  setAddMenu(false);
                  a.run(shell);
                }}
              >
                {a.label}
              </button>
            ))}
            <button
              role="menuitem"
              onClick={() => {
                setAddMenu(false);
                go(EDIT_WIDGETS);
              }}
            >
              Edit Widgets
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
