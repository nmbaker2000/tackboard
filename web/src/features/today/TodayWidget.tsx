import { addDays, startOfDay } from 'date-fns';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { EventRow } from '../../components/EventItem.tsx';
import { PlusIcon } from '../../components/icons.tsx';
import { useShell } from '../../shell.tsx';
import { useEvents } from '../../useEvents.ts';
import { useCalendarActions } from '../calendar/sheets.tsx';
import { ChoreRow } from '../chores/ChoreItem.tsx';
import { occurrenceKey, useChoreOccurrences, useChores } from '../chores/chores.ts';
import { useChoreActions } from '../chores/sheets.tsx';
import { useChoreToggle } from '../chores/useChoreToggle.tsx';
import { DinnerLine } from '../meals/dinner.tsx';
import { useMealPlan } from '../meals/plan.ts';
import { planToday } from './plan.ts';

/** Today's events and chores in one list: overdue chores, then the schedule, then chores for any time, then dinner. */
export function TodayWidget() {
  const { now } = useShell();
  const { select, add } = useCalendarActions();
  const { edit } = useChoreActions();
  const today = startOfDay(now);
  const { events, loading, failed } = useEvents(today, addDays(today, 1));
  const { occurrences, loading: choresLoading } = useChoreOccurrences(today, addDays(today, 1));
  const { chores } = useChores();
  const { meals } = useMealPlan(today, addDays(today, 1));
  const dinner = meals[0];
  const { toggle, busy, error } = useChoreToggle();

  const plan = planToday(events, occurrences, now);
  const ready = !loading && !failed && !choresLoading;
  const summary = plan.empty ? 'A clear day' : plan.left === 0 ? 'All done for today' : `${plan.left} left today`;

  const openChore = (o: ChoreOccurrence) => {
    const chore = chores.find((c) => c.id === o.choreId);
    if (chore) edit(chore);
  };
  const choreRow = (o: ChoreOccurrence) => <ChoreRow key={occurrenceKey(o)} occurrence={o} now={now} busy={busy(o)} onToggle={toggle} onOpen={openChore} />;
  const sections = [plan.overdue.length, plan.scheduled.length, plan.anytime.length].filter(Boolean).length;

  return (
    <>
      <header className="panel-header">
        <h1 className="large-title">Today</h1>
        {ready && <span className="panel-caption">{summary}</span>}
      </header>
      <div className="event-rows">
        {plan.overdue.length > 0 && (
          <>
            <h3 className="chore-section overdue">Overdue</h3>
            {plan.overdue.map(choreRow)}
          </>
        )}
        {plan.scheduled.length > 0 && sections > 1 && <h3 className="chore-section">Schedule</h3>}
        {plan.scheduled.map((item) =>
          item.kind === 'event' ? <EventRow key={`${item.event.calendarId}:${item.event.id}`} event={item.event} day={today} now={now} onSelect={select} /> : choreRow(item.chore),
        )}
        {plan.anytime.length > 0 && (
          <>
            {sections > 1 && <h3 className="chore-section">Any Time</h3>}
            {plan.anytime.map(choreRow)}
          </>
        )}
        {failed && <p className="quiet center">Couldn’t load the calendar</p>}
        {dinner && <DinnerLine meal={dinner} />}
        {ready && plan.empty && !dinner && (
          <button className="empty-state" onClick={() => add(today)}>
            <span className="empty-icon">
              <PlusIcon size={28} />
            </span>
            <span className="empty-title">Nothing planned today</span>
            <span className="empty-sub">Tap to add an event</span>
          </button>
        )}
      </div>
      {error && <p className="sheet-error">{error}</p>}
    </>
  );
}
