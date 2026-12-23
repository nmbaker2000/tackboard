import { format } from 'date-fns';
import { useState } from 'react';
import type { CalEvent } from '../../../../shared/calendar.ts';
import { del, invalidateAll } from '../../api.ts';
import { useAppData } from '../../data.tsx';
import { describeTime, eventStart } from '../../dates.ts';
import { Group, Row } from '../../components/controls.tsx';
import { Avatar } from '../../components/EventItem.tsx';
import { Sheet } from '../../components/Sheet.tsx';

export function EventSheet({ event, onClose }: { event: CalEvent; onClose: () => void }) {
  const { personById, calendarById } = useAppData();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const person = personById(event.personId);
  const calendar = calendarById(event.calendarId);
  const start = eventStart(event);

  const remove = async () => {
    if (!confirming) return setConfirming(true);
    setBusy(true);
    try {
      await del(`/calendar/events/${encodeURIComponent(event.calendarId)}/${encodeURIComponent(event.id)}`);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.');
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Event Details"
      onClose={onClose}
      leading={<span />}
      trailing={
        <button className="nav-button strong" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="event-hero" style={{ ['--event-color' as string]: event.color }}>
        <h1>{event.title}</h1>
        {event.location && <p className="hero-sub">{event.location}</p>}
        <p className="hero-when">
          {format(start, 'EEEE, MMMM d, yyyy')}
          <br />
          {describeTime(event, start)}
        </p>
      </div>

      <Group>
        {calendar && (
          <Row label="Calendar">
            <span className="row-value">
              <span className="dot" style={{ background: event.color }} />
              {calendar.name}
            </span>
          </Row>
        )}
        <Row label="For">
          <span className="row-value">
            {person ? (
              <>
                <Avatar personId={person.id} size={26} />
                {person.name}
              </>
            ) : (
              'Everyone'
            )}
          </span>
        </Row>
      </Group>

      {event.notes && (
        <Group header="Notes">
          <p className="notes">{event.notes}</p>
        </Group>
      )}

      {event.writable && (
        <Group>
          <button className={`row-button destructive${confirming ? ' confirming' : ''}`} onClick={remove} disabled={busy}>
            {confirming ? 'Tap Again to Delete' : 'Delete Event'}
          </button>
        </Group>
      )}
      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
