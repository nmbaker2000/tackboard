import { addDays, format, startOfDay } from 'date-fns';
import { useState } from 'react';
import { EventRow } from '../../components/EventItem.tsx';
import { PlusIcon } from '../../components/icons.tsx';
import { eventsOnDay } from '../../dates.ts';
import { useEvents } from '../../useEvents.ts';
import { useShell } from '../../shell.tsx';
import { PeriodNav } from './PeriodNav.tsx';
import { useCalendarActions } from './sheets.tsx';

export function DayView() {
  const { now } = useShell();
  const { select: onSelect, add: onAdd } = useCalendarActions();
  const [offset, setOffset] = useState(0);
  const day = addDays(startOfDay(now), offset);
  const { events, loading, failed } = useEvents(day, addDays(day, 1));
  const list = eventsOnDay(events, day);

  return (
    <div className="day">
      <PeriodNav
        title={format(day, 'EEEE')}
        subtitle={format(day, 'MMMM d')}
        onPrev={() => setOffset(offset - 1)}
        onNext={() => setOffset(offset + 1)}
        onToday={offset !== 0 ? () => setOffset(0) : undefined}
        todayLabel="Today"
      />
      <section className="panel day-panel">
        <div className="event-rows">
          {list.map((e) => (
            <EventRow key={`${e.calendarId}:${e.id}`} event={e} day={day} now={now} onSelect={onSelect} />
          ))}
          {failed && <p className="quiet center">Couldn’t load the calendar</p>}
          {!loading && !failed && list.length === 0 && (
            <button className="empty-state" onClick={() => onAdd(day)}>
              <span className="empty-icon">
                <PlusIcon size={28} />
              </span>
              <span className="empty-title">No events</span>
              <span className="empty-sub">Tap to add one</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
