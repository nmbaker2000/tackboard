import { addDays, differenceInCalendarDays, format, isTomorrow, startOfDay } from 'date-fns';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { EventBlock } from '../../components/EventItem.tsx';
import { useShell } from '../../shell.tsx';
import { useEvents } from '../../useEvents.ts';
import { ChoreRow } from '../chores/ChoreItem.tsx';
import { occurrenceKey, useChoreOccurrences, useChores } from '../chores/chores.ts';
import { useChoreActions } from '../chores/sheets.tsx';
import { useChoreToggle } from '../chores/useChoreToggle.tsx';
import { DinnerLine } from '../meals/dinner.tsx';
import { useMealPlan } from '../meals/plan.ts';
import { useCalendarActions } from './sheets.tsx';
import { upcoming } from './upcoming.ts';

const UPCOMING_DAYS = 14;

function dayLabel(day: Date, today: Date) {
  if (isTomorrow(day)) return 'Tomorrow';
  return differenceInCalendarDays(day, today) < 7 ? format(day, 'EEEE') : format(day, 'EEE, MMM d');
}

/** The next couple of weeks of events after today, plus tomorrow's chores and planned dinners. */
export function UpNextWidget() {
  const { now } = useShell();
  const { select } = useCalendarActions();
  const today = startOfDay(now);
  const { edit } = useChoreActions();
  const tomorrow = addDays(today, 1);
  const { events, loading, failed } = useEvents(today, addDays(today, UPCOMING_DAYS + 1));
  const { occurrences, loading: choresLoading } = useChoreOccurrences(tomorrow, addDays(tomorrow, 1));
  const { chores } = useChores();
  const { meals } = useMealPlan(tomorrow, addDays(today, UPCOMING_DAYS + 1));
  const { toggle, busy, error } = useChoreToggle();
  const next = upcoming(events, now, UPCOMING_DAYS, undefined, occurrences, meals);

  const openChore = (o: ChoreOccurrence) => {
    const chore = chores.find((c) => c.id === o.choreId);
    if (chore) edit(chore);
  };

  return (
    <>
      <header className="panel-header">
        <h2 className="title-2">Up Next</h2>
      </header>
      <div className="upcoming-list">
        {next.days.map(({ day, events: list, chores: dayChores, dinner }) => (
          <div key={day.toISOString()} className="upcoming-day">
            <h3 className="upcoming-label">
              <span>{dayLabel(day, today)}</span>
              <span className="upcoming-date">{format(day, 'MMM d')}</span>
            </h3>
            {list.map((e) => (
              <EventBlock key={`${e.calendarId}:${e.id}`} event={e} day={day} now={now} onSelect={select} showAvatar />
            ))}
            {dayChores.map((o) => (
              <ChoreRow key={occurrenceKey(o)} occurrence={o} now={now} busy={busy(o)} compact onToggle={toggle} onOpen={openChore} />
            ))}
            {dinner && <DinnerLine meal={dinner} />}
          </div>
        ))}
        {failed && <p className="quiet upcoming-end">Couldn’t load the calendar</p>}
        {!loading && !failed && !choresLoading && !next.more && <p className="quiet upcoming-end">{next.days.length ? 'Nothing else in the next two weeks' : 'Nothing in the next two weeks'}</p>}
      </div>
      {error && <p className="sheet-error">{error}</p>}
    </>
  );
}
