import { useEffect, type ComponentType } from 'react';
import { go } from '../../nav.ts';

export type CalendarView = 'day' | 'week' | 'month';

const MODES: { value: CalendarView; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

export const isCalendarView = (v: string): v is CalendarView => MODES.some((m) => m.value === v);

const LAST_CALENDAR_KEY = 'skylight.calendarView';

/** Day, Week or Month: whichever the Calendar tab showed last. */
export function lastCalendarView(): CalendarView {
  try {
    const v = localStorage.getItem(LAST_CALENDAR_KEY);
    return v && isCalendarView(v) ? v : 'week';
  } catch {
    return 'week';
  }
}

/** Wraps a calendar view so showing it makes it the one the Calendar tab opens next time. */
export function remembered(view: CalendarView, Component: ComponentType): ComponentType {
  return function RememberedView() {
    useEffect(() => {
      try {
        localStorage.setItem(LAST_CALENDAR_KEY, view);
      } catch {
        /* private mode */
      }
    }, []);
    return <Component />;
  };
}

/**
 * The Calendar tab. Choosing it opens it in place into Day / Week / Month, pushing the tabs after it to the
 * right; leaving it folds them back into "Calendar".
 */
export function CalendarNav({ view }: { view: string }) {
  const open = isCalendarView(view);
  return (
    <div className={`nav-calendar${open ? ' open' : ''}`}>
      <div className="nav-calendar-label" aria-hidden={open}>
        <button role="tab" aria-selected={false} className="nav-tab" onClick={() => go(lastCalendarView())} tabIndex={open ? -1 : 0}>
          Calendar
        </button>
      </div>
      <div className="nav-calendar-modes" aria-hidden={!open}>
        <div className="nav-calendar-modes-inner" role="group" aria-label="Calendar">
          {MODES.map((m) => (
            <button key={m.value} role="tab" aria-selected={view === m.value} className={`nav-mode${view === m.value ? ' active' : ''}`} onClick={() => go(m.value)} tabIndex={open ? 0 : -1}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
