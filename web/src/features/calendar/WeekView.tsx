import { addDays, addWeeks, format, isSameDay, isSameMonth } from 'date-fns';
import { useState } from 'react';
import { EventBlock } from '../../components/EventItem.tsx';
import { eventsOnDay, weekDays } from '../../dates.ts';
import { useEvents } from '../../useEvents.ts';
import { useShell } from '../../shell.tsx';
import { PeriodNav } from './PeriodNav.tsx';
import { useCalendarActions } from './sheets.tsx';

export function WeekView() {
  const { now } = useShell();
  const { select: onSelect, add: onAdd } = useCalendarActions();
  const [offset, setOffset] = useState(0);
  const days = weekDays(addWeeks(now, offset));
  const { events } = useEvents(days[0], addDays(days[6], 1));

  const first = days[0];
  const last = days[6];
  const title = isSameMonth(first, last) ? format(first, 'MMMM') : `${format(first, 'MMM')} – ${format(last, 'MMM')}`;

  return (
    <div className="week">
      <PeriodNav title={title} subtitle={format(last, 'yyyy')} onPrev={() => setOffset(offset - 1)} onNext={() => setOffset(offset + 1)} onToday={offset !== 0 ? () => setOffset(0) : undefined} todayLabel="This Week" />
      <div className="week-grid panel">
        {days.map((day) => {
          const list = eventsOnDay(events, day);
          const isToday = isSameDay(day, now);
          return (
            <div key={day.toISOString()} className={`week-col${isToday ? ' is-today' : ''}`}>
              <div className="week-col-head">
                <span className="dow">{format(day, 'EEE')}</span>
                <span className="dom">{format(day, 'd')}</span>
              </div>
              <div className="week-col-body" onClick={(e) => e.target === e.currentTarget && onAdd(day)}>
                {list.map((e) => (
                  <EventBlock key={`${e.calendarId}:${e.id}`} event={e} day={day} now={now} onSelect={onSelect} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
