import type { CalEvent } from '../../../shared/calendar.ts';
import { useAppData } from '../data.tsx';
import { describeTime, eventEnd, eventStart, formatTime, isHappening, isPast } from '../dates.ts';
import { isSameDay } from 'date-fns';
import { PinIcon } from './icons.tsx';

export function Avatar({ personId, size = 28 }: { personId?: string; size?: number }) {
  const { personById } = useAppData();
  const p = personById(personId);
  if (!p) return null;
  return (
    <span className="avatar" style={{ ['--avatar-color' as string]: p.color, width: size, height: size, fontSize: size * 0.46 }} title={p.name}>
      {p.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Left-hand time column, Apple Calendar list style: start over end, or "all-day". */
function TimeColumn({ event, day }: { event: CalEvent; day: Date }) {
  if (event.allDay) return <span className="time-col"><span className="time-start">all-day</span></span>;
  const s = eventStart(event);
  const e = eventEnd(event);
  const startsToday = isSameDay(s, day);
  const endsToday = isSameDay(e, day);
  return (
    <span className="time-col">
      <span className="time-start">{startsToday ? formatTime(s) : 'cont.'}</span>
      <span className="time-end">{endsToday && +e !== +s ? formatTime(e) : ''}</span>
    </span>
  );
}

/** A full event row (Today view, day sheet). */
export function EventRow({ event, day, now, onSelect }: { event: CalEvent; day: Date; now: Date; onSelect: (e: CalEvent) => void }) {
  const past = isPast(event, now);
  const live = isHappening(event, now);
  return (
    <button className={`event-row${past ? ' past' : ''}${live ? ' live' : ''}`} style={{ ['--event-color' as string]: event.color }} onClick={() => onSelect(event)}>
      <TimeColumn event={event} day={day} />
      <span className="event-rule" />
      <span className="event-body">
        <span className="event-title">{event.title}</span>
        {event.location && (
          <span className="event-sub">
            <PinIcon size={14} /> {event.location}
          </span>
        )}
        {live && <span className="now-badge">Now</span>}
      </span>
      <Avatar personId={event.personId} size={34} />
    </button>
  );
}

/** A tinted block (Week view, upcoming list). */
export function EventBlock({ event, day, now, onSelect, showAvatar = false }: { event: CalEvent; day: Date; now: Date; onSelect: (e: CalEvent) => void; showAvatar?: boolean }) {
  const past = isPast(event, now);
  return (
    <button className={`event-block${event.allDay ? ' all-day' : ''}${past ? ' past' : ''}`} style={{ ['--event-color' as string]: event.color }} onClick={() => onSelect(event)}>
      <span className="event-block-text">
        <span className="event-title">{event.title}</span>
        <span className="event-sub">{describeTime(event, day)}</span>
      </span>
      {showAvatar && <Avatar personId={event.personId} size={26} />}
    </button>
  );
}

/** A one-line pill (Month view). */
export function EventChip({ event, onSelect }: { event: CalEvent; onSelect: (e: CalEvent) => void }) {
  return (
    <button
      className={`event-chip${event.allDay ? ' all-day' : ''}`}
      style={{ ['--event-color' as string]: event.color }}
      onClick={(ev) => {
        ev.stopPropagation();
        onSelect(event);
      }}
    >
      {!event.allDay && <span className="chip-dot" />}
      <span className="chip-text">{event.title}</span>
    </button>
  );
}
