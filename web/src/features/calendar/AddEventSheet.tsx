import { addDays, addHours, format, isSameDay, startOfHour } from 'date-fns';
import { useMemo, useState } from 'react';
import type { CalEvent, NewEvent } from '../../../../shared/calendar.ts';
import { invalidateAll, post } from '../../api.ts';
import { useAppData } from '../../data.tsx';
import { parseYmd, toLocalIso, ymd } from '../../dates.ts';
import { Group, Row, Switch } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';

const hm = (d: Date) => format(d, 'HH:mm');

/** Next full hour when adding for today (which may roll past midnight), otherwise 9 AM. */
function defaultTimes(day: Date) {
  const start = isSameDay(day, new Date()) ? startOfHour(addHours(new Date(), 1)) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);
  return { date: ymd(start), start: hm(start), end: hm(addHours(start, 1)) };
}

function addMinutesHm(t: string, minutes: number) {
  const [h, m] = t.split(':').map(Number);
  const total = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export function AddEventSheet({ day, onClose }: { day: Date; onClose: () => void }) {
  const { people, calendars, status } = useAppData();
  const writable = useMemo(() => calendars.filter((c) => c.writable && c.enabled), [calendars]);
  const times = defaultTimes(day);

  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState(times.date);
  const [endDate, setEndDate] = useState(times.date);
  const [allDay, setAllDay] = useState(false);
  const [start, setStart] = useState(times.start);
  const [end, setEnd] = useState(times.end);
  const [personId, setPersonId] = useState('');
  const [calendarId, setCalendarId] = useState(status?.defaultCalendarId ?? writable[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An end time earlier than the start means it runs past midnight.
  const overnight = !allDay && minutesOf(end) < minutesOf(start);

  const changeStart = (v: string) => {
    // Keep the duration when the start moves.
    const duration = Math.max(15, (minutesOf(end) - minutesOf(start) + 24 * 60) % (24 * 60));
    setStart(v);
    setEnd(addMinutesHm(v, duration));
  };

  const save = async () => {
    setError(null);
    if (!title.trim()) return setError('Give it a title.');
    let event: NewEvent;
    if (allDay) {
      const last = endDate < date ? date : endDate;
      event = { title, allDay, start: date, end: ymd(addDays(parseYmd(last), 1)) };
    } else {
      if (end === start) return setError('End time must be after the start.');
      const d = parseYmd(date);
      const at = (t: string, plusDays = 0) => {
        const [h, m] = t.split(':').map(Number);
        return toLocalIso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m));
      };
      event = { title, allDay, start: at(start), end: at(end, overnight ? 1 : 0) };
    }
    event = { ...event, calendarId: calendarId || undefined, personId: personId || undefined, location: location || undefined };
    setSaving(true);
    try {
      await post<CalEvent>('/calendar/events', event);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="New Event"
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={saving || !title.trim()}>
          {saving ? 'Adding…' : 'Add'}
        </button>
      }
    >
      <Group>
        <input className="row-input title-input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />
        <input className="row-input" placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={500} />
      </Group>

      <Group>
        <Row label="All-day">
          <Switch on={allDay} onChange={setAllDay} label="All-day" />
        </Row>
        <Row label="Starts">
          <div className="row-pickers">
            <input
              type="date"
              className="picker"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
            />
            {!allDay && <input type="time" className="picker" value={start} step={300} onChange={(e) => changeStart(e.target.value)} />}
          </div>
        </Row>
        <Row label="Ends">
          <div className="row-pickers">
            {allDay ? (
              <input type="date" className="picker" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            ) : (
              <>
                {overnight && <span className="row-note">next day</span>}
                <input type="time" className="picker" value={end} step={300} onChange={(e) => setEnd(e.target.value)} />
              </>
            )}
          </div>
        </Row>
      </Group>

      <Group>
        <Row label="For">
          <div className="pill-choices">
            <button className={`pill-choice${personId === '' ? ' on' : ''}`} onClick={() => setPersonId('')}>
              Everyone
            </button>
            {people.map((p) => (
              <button key={p.id} className={`pill-choice${personId === p.id ? ' on' : ''}`} style={{ ['--choice-color' as string]: p.color }} onClick={() => setPersonId(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </Row>
        {writable.length > 1 && (
          <Row label="Calendar">
            <div className="pill-choices">
              {writable.map((c) => (
                <button key={c.id} className={`pill-choice${calendarId === c.id ? ' on' : ''}`} style={{ ['--choice-color' as string]: c.color }} onClick={() => setCalendarId(c.id)}>
                  <span className="dot" style={{ background: c.color }} />
                  {c.name}
                </button>
              ))}
            </div>
          </Row>
        )}
      </Group>

      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
