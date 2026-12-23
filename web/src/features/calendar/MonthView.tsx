import { addDays, addMonths, format, isSameDay, isSameMonth } from 'date-fns';
import { useState } from 'react';
import { EventChip } from '../../components/EventItem.tsx';
import { eventsOnDay, monthGrid } from '../../dates.ts';
import { useEvents } from '../../useEvents.ts';
import { useShell } from '../../shell.tsx';
import { PeriodNav } from './PeriodNav.tsx';
import { useCalendarActions } from './sheets.tsx';

const MAX_CHIPS = 3;

export function MonthView() {
  const { now } = useShell();
  const { select: onSelect, openDay: onDay } = useCalendarActions();
  const [offset, setOffset] = useState(0);
  const anchor = addMonths(now, offset);
  const weeks = monthGrid(anchor);
  const { events } = useEvents(weeks[0][0], addDays(weeks[weeks.length - 1][6], 1));
  const dayNames = weeks[0].map((d) => format(d, 'EEE'));

  return (
    <div className="month">
      <PeriodNav title={format(anchor, 'MMMM')} subtitle={format(anchor, 'yyyy')} onPrev={() => setOffset(offset - 1)} onNext={() => setOffset(offset + 1)} onToday={offset !== 0 ? () => setOffset(0) : undefined} todayLabel="Today" />
      <div className="month-panel panel">
        <div className="month-head">
          {dayNames.map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
        <div className="month-grid" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }}>
          {weeks.flat().map((day) => {
            const list = eventsOnDay(events, day);
            const extra = list.length - MAX_CHIPS;
            return (
              <div
                key={day.toISOString()}
                className={`month-cell${isSameMonth(day, anchor) ? '' : ' other-month'}${isSameDay(day, now) ? ' is-today' : ''}`}
                onClick={() => onDay(day)}
              >
                <span className="month-dom">{format(day, 'd')}</span>
                {list.slice(0, extra > 0 ? MAX_CHIPS - 1 : MAX_CHIPS).map((e) => (
                  <EventChip key={`${e.calendarId}:${e.id}`} event={e} onSelect={onSelect} />
                ))}
                {extra > 0 && <span className="more">{extra + 1} more</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
