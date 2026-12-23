import { useState } from 'react';
import { REMINDER_CHOICES, type Chore, type NewChore, type RepeatUnit, type Schedule } from '../../../../shared/chores.ts';
import { del, invalidateAll, post, put } from '../../api.ts';
import { describeSchedule } from './chores.ts';
import { useAppData } from '../../data.tsx';
import { parseYmd, ymd } from '../../dates.ts';
import { Group, Row, Segmented, Switch } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';

type Repeat = 'once' | RepeatUnit;
const MAX_EVERY: Record<RepeatUnit, number> = { day: 90, week: 52, month: 12 };
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Add a chore (no `chore`) or edit / delete an existing one. */
export function ChoreSheet({ chore, day, onClose }: { chore?: Chore; day: Date; onClose: () => void }) {
  const { people, personById } = useAppData();
  const s = chore?.schedule;

  const [title, setTitle] = useState(chore?.title ?? '');
  const [personId, setPersonId] = useState(chore?.personId ?? '');
  const [repeat, setRepeat] = useState<Repeat>(s ? (s.kind === 'once' ? 'once' : s.unit) : 'week');
  const [date, setDate] = useState(s ? (s.kind === 'once' ? s.date : s.start) : ymd(day));
  const [every, setEvery] = useState(s?.kind === 'repeat' ? s.every : 1);
  const [weekdays, setWeekdays] = useState<number[]>(s?.kind === 'repeat' && s.weekdays?.length ? s.weekdays : [parseYmd(date).getDay()]);
  const [hasTime, setHasTime] = useState(Boolean(chore?.dueTime));
  const [dueTime, setDueTime] = useState(chore?.dueTime ?? '18:00');
  // Minutes before the due time, or '' for no reminder.
  const [reminder, setReminder] = useState(chore?.reminderMinutes != null ? String(chore.reminderMinutes) : '');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const schedule: Schedule =
    repeat === 'once' ? { kind: 'once', date } : { kind: 'repeat', start: date, every, unit: repeat, ...(repeat === 'week' ? { weekdays } : {}) };

  const changeDate = (v: string) => {
    if (!v) return;
    // Keep a single weekly day in step with the start date; several chosen days are left alone.
    if (weekdays.length === 1 && weekdays[0] === parseYmd(date).getDay()) setWeekdays([parseYmd(v).getDay()]);
    setDate(v);
  };

  const changeRepeat = (r: Repeat) => {
    setRepeat(r);
    if (r !== 'once') setEvery((n) => Math.min(n, MAX_EVERY[r]));
  };

  const toggleDay = (d: number) =>
    setWeekdays((days) => (days.includes(d) ? (days.length > 1 ? days.filter((x) => x !== d) : days) : [...days, d].sort()));

  const save = async () => {
    setError(null);
    if (!title.trim()) return setError('Give it a title.');
    const body: NewChore = { title, schedule, ...(personId ? { personId } : {}), ...(hasTime ? { dueTime } : {}), ...(hasTime && reminder ? { reminderMinutes: Number(reminder) } : {}) };
    setSaving(true);
    try {
      if (chore) await put<Chore>(`/chores/${chore.id}`, body);
      else await post<Chore>('/chores', body);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!chore) return;
    if (!confirming) return setConfirming(true);
    setSaving(true);
    try {
      await del(`/chores/${chore.id}`);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.');
      setSaving(false);
    }
  };

  const unitMax = repeat === 'once' ? 1 : MAX_EVERY[repeat];

  return (
    <Sheet
      title={chore ? 'Edit Chore' : 'New Chore'}
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={saving || !title.trim()}>
          {saving ? 'Saving…' : chore ? 'Save' : 'Add'}
        </button>
      }
    >
      <Group>
        <input className="row-input title-input" placeholder="Chore" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!chore} maxLength={120} />
      </Group>

      <Group>
        <Row label="Who">
          <div className="pill-choices">
            <button className={`pill-choice${personId === '' ? ' on' : ''}`} onClick={() => setPersonId('')}>
              Either
            </button>
            {people.map((p) => (
              <button key={p.id} className={`pill-choice${personId === p.id ? ' on' : ''}`} style={{ ['--choice-color' as string]: p.color }} onClick={() => setPersonId(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </Row>
      </Group>

      <Group footer={describeSchedule(schedule)}>
        <Row className="stacked">
          <Segmented<Repeat>
            className="compact"
            value={repeat}
            onChange={changeRepeat}
            options={[
              { value: 'once', label: 'Once' },
              { value: 'day', label: 'Daily' },
              { value: 'week', label: 'Weekly' },
              { value: 'month', label: 'Monthly' },
            ]}
          />
        </Row>
        <Row label={repeat === 'once' ? 'Date' : 'Starts'}>
          <input type="date" className="picker" value={date} onChange={(e) => changeDate(e.target.value)} />
        </Row>
        {repeat !== 'once' && (
          <Row label="Every">
            <div className="stepper-row">
              <span className="row-value">
                {every} {repeat}
                {every === 1 ? '' : 's'}
              </span>
              <div className="stepper">
                <button onClick={() => setEvery((n) => Math.max(1, n - 1))} disabled={every <= 1} aria-label="Fewer">
                  −
                </button>
                <span className="stepper-divider" />
                <button onClick={() => setEvery((n) => Math.min(unitMax, n + 1))} disabled={every >= unitMax} aria-label="More">
                  +
                </button>
              </div>
            </div>
          </Row>
        )}
        {repeat === 'week' && (
          <Row label="On">
            <div className="weekday-choices">
              {WEEKDAYS.map((label, d) => (
                <button key={d} className={`weekday-choice${weekdays.includes(d) ? ' on' : ''}`} onClick={() => toggleDay(d)} aria-pressed={weekdays.includes(d)} aria-label={WEEKDAY_NAMES[d]}>
                  {label}
                </button>
              ))}
            </div>
          </Row>
        )}
      </Group>

      <Group footer={hasTime && reminder ? `Sent to ${personId ? `${personById(personId)?.name ?? 'their'}’s` : 'everyone’s'} phone, once notifications are on in its Settings.` : undefined}>
        <Row label="Due at a time">
          <Switch on={hasTime} onChange={setHasTime} label="Due at a time" />
        </Row>
        {hasTime && (
          <Row label="Due">
            <input type="time" className="picker" value={dueTime} step={300} onChange={(e) => e.target.value && setDueTime(e.target.value)} />
          </Row>
        )}
        {hasTime && (
          <Row label="Remind">
            <select className="row-select" value={reminder} onChange={(e) => setReminder(e.target.value)} aria-label="Reminder">
              <option value="">None</option>
              {REMINDER_CHOICES.map((c) => (
                <option key={c.minutes} value={c.minutes}>
                  {c.label}
                </option>
              ))}
              {reminder && !REMINDER_CHOICES.some((c) => String(c.minutes) === reminder) && <option value={reminder}>{reminder} min before</option>}
            </select>
          </Row>
        )}
      </Group>

      {chore && (
        <Group>
          <button className={`row-button destructive${confirming ? ' confirming' : ''}`} onClick={remove} disabled={saving}>
            {confirming ? 'Tap Again to Delete' : 'Delete Chore'}
          </button>
        </Group>
      )}
      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
