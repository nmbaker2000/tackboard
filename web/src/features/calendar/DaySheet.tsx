import { addDays, format } from 'date-fns';
import type { CalEvent } from '../../../../shared/calendar.ts';
import { eventsOnDay } from '../../dates.ts';
import { useEvents } from '../../useEvents.ts';
import { EventRow } from '../../components/EventItem.tsx';
import { PlusIcon } from '../../components/icons.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useShell } from '../../shell.tsx';

export function DaySheet({
  day,
  onClose,
  onSelect,
  onAdd,
}: {
  day: Date;
  onClose: () => void;
  onSelect: (e: CalEvent) => void;
  onAdd: (day: Date) => void;
}) {
  const { now } = useShell();
  const { events, loading, failed } = useEvents(day, addDays(day, 1));
  const list = eventsOnDay(events, day);
  return (
    <Sheet
      title={format(day, 'EEEE, MMM d')}
      onClose={onClose}
      leading={
        <button className="nav-button" onClick={onClose}>
          Close
        </button>
      }
      trailing={
        <button className="nav-icon-button" onClick={() => onAdd(day)} aria-label="Add event">
          <PlusIcon />
        </button>
      }
    >
      <div className="event-rows in-sheet">
        {list.map((e) => (
          <EventRow key={`${e.calendarId}:${e.id}`} event={e} day={day} now={now} onSelect={onSelect} />
        ))}
        {!loading && list.length === 0 && <p className="quiet center">{failed ? 'Couldn’t load the calendar' : 'No events'}</p>}
      </div>
    </Sheet>
  );
}
