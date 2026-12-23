import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { useState, type ReactNode } from 'react';
import { MAX_TRIP_DAYS, type ShoppingTrip } from '../../../../shared/shopping.ts';
import { invalidateAll, put, useQuery } from '../../api.ts';
import { Group, Row } from '../../components/controls.tsx';
import { ChevronLeft, ChevronRight } from '../../components/icons.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { parseYmd, ymd } from '../../dates.ts';
import { useShell } from '../../shell.tsx';
import { mondayOf, rangeTitle } from './plan.ts';

const LENGTHS = [
  { days: 7, label: '1 week' },
  { days: 10, label: '10 days' },
  { days: 14, label: '2 weeks' },
];

/**
 * The days the plan and the shopping list show: the saved trip (from the server, so every screen and the Notes
 * Shortcut agree), stepped back or forward a whole trip at a time.
 */
export function useTripView() {
  const { now } = useShell();
  const { data } = useQuery<ShoppingTrip>('/meals/trip');
  const trip = data ?? { start: ymd(mondayOf(now)), days: 7 };
  const [offset, setOffset] = useState(0);
  return { trip, offset, setOffset, start: addDays(parseYmd(trip.start), offset * trip.days), days: trip.days };
}

export type TripView = ReturnType<typeof useTripView>;

/** "Oct 23 – Nov 2 · 3 of 11 planned", a Dates button (with `action` beside it), and back / forward a trip. */
export function TripNav({ view, action, children }: { view: TripView; action?: ReactNode; children?: ReactNode }) {
  const { openSheet } = useShell();
  const { start, days, offset, setOffset } = view;
  const change = () => openSheet((close) => <TripSheet start={start} days={days} onClose={close} onSaved={() => setOffset(0)} />);

  return (
    <div className="week-plan-nav">
      <h2 className="title-2 trip-title">
        {rangeTitle(start, days)}
        {children && <span className="title-light"> · {children}</span>}
      </h2>
      <div className="period-controls">
        {offset !== 0 && (
          <button className="text-button" onClick={() => setOffset(0)}>
            {days === 7 ? 'This Week' : 'Now'}
          </button>
        )}
        {action}
        <button className="pill-choice trip-dates" onClick={change}>
          Dates
        </button>
        <div className="stepper">
          <button onClick={() => setOffset((o) => o - 1)} aria-label="Previous dates">
            <ChevronLeft />
          </button>
          <span className="stepper-divider" />
          <button onClick={() => setOffset((o) => o + 1)} aria-label="Next dates">
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pick the days one shop covers: a start and a length, or an end date. Saved for everyone. */
export function TripSheet({ start: initialStart, days: initialDays, onClose, onSaved }: { start: Date; days: number; onClose: () => void; onSaved: () => void }) {
  const { now } = useShell();
  const [start, setStart] = useState(ymd(initialStart));
  const [days, setDays] = useState(initialDays);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const first = parseYmd(start);
  const last = addDays(first, days - 1);
  const setEnd = (end: string) => {
    const n = differenceInCalendarDays(parseYmd(end), first) + 1;
    if (n >= 1) setDays(Math.min(n, MAX_TRIP_DAYS));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await put('/meals/trip', { start, days });
      invalidateAll();
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Shopping Dates"
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={saving || !start}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      }
    >
      <Group footer={`${rangeTitle(first, days)} · ${days} ${days === 1 ? 'day' : 'days'}. When it’s over, the next ${days === 1 ? 'day' : `${days} days`} start on ${format(addDays(last, 1), 'EEE, MMM d')}.`}>
        <Row label="Starts">
          <div className="pill-choices trip-start">
            <button className={`pill-choice${start === ymd(now) ? ' on' : ''}`} onClick={() => setStart(ymd(now))}>
              Today
            </button>
            <input type="date" className="picker" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} aria-label="First day" />
          </div>
        </Row>
        <Row label="Covers">
          <div className="pill-choices">
            {LENGTHS.map((l) => (
              <button key={l.days} className={`pill-choice${days === l.days ? ' on' : ''}`} onClick={() => setDays(l.days)}>
                {l.label}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Ends">
          <input type="date" className="picker" value={ymd(last)} min={start} max={ymd(addDays(first, MAX_TRIP_DAYS - 1))} onChange={(e) => e.target.value && setEnd(e.target.value)} aria-label="Last day" />
        </Row>
      </Group>
      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
