import { addDays, format, isTomorrow, startOfDay } from 'date-fns';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { ChoreCard } from './ChoreItem.tsx';
import { Avatar } from '../../components/EventItem.tsx';
import { PlusIcon } from '../../components/icons.tsx';
import { describeSchedule, formatDueTime, occurrenceKey, useChoreOccurrences, useChores } from './chores.ts';
import { ymd } from '../../dates.ts';
import { useShell } from '../../shell.tsx';
import { useChoreActions } from './sheets.tsx';
import { useChoreToggle } from './useChoreToggle.tsx';

const UPCOMING_DAYS = 6;

export function ChoresView() {
  const { now } = useShell();
  const { edit: onEdit, add: onAdd } = useChoreActions();
  const today = startOfDay(now);
  const todayYmd = ymd(today);
  const { occurrences, loading } = useChoreOccurrences(today, addDays(today, UPCOMING_DAYS + 1));
  const { chores } = useChores();
  const { toggle, busy, error } = useChoreToggle();

  const overdue = occurrences.filter((o) => o.overdue);
  const todays = occurrences.filter((o) => !o.overdue && o.date === todayYmd);
  const left = overdue.length + todays.filter((o) => !o.done).length;
  const upcoming = Array.from({ length: UPCOMING_DAYS }, (_, i) => addDays(today, i + 1));

  const open = (o: ChoreOccurrence) => {
    const chore = chores.find((c) => c.id === o.choreId);
    if (chore) onEdit(chore);
  };

  const summary = todays.length + overdue.length === 0 ? 'Nothing due today' : left === 0 ? 'All done for today' : `${left} left to do`;
  const card = (o: ChoreOccurrence, compact = false) => (
    <ChoreCard key={occurrenceKey(o)} occurrence={o} now={now} busy={busy(o)} compact={compact} onToggle={toggle} onOpen={open} />
  );

  return (
    <div className="today chores">
      <section className="panel today-main">
        <header className="panel-header">
          <h1 className="large-title">Chores</h1>
          {!loading && <span className="panel-caption">{summary}</span>}
        </header>
        <div className="chore-list">
          {overdue.length > 0 && (
            <>
              <h3 className="chore-section overdue">Overdue</h3>
              {overdue.map((o) => card(o))}
              <h3 className="chore-section">Today</h3>
            </>
          )}
          {todays.map((o) => card(o))}
          {!loading && todays.length === 0 && (
            <button className="empty-state" onClick={onAdd}>
              <span className="empty-icon">
                <PlusIcon size={28} />
              </span>
              <span className="empty-title">{chores.length ? 'No chores today' : 'No chores yet'}</span>
              <span className="empty-sub">Tap to add one</span>
            </button>
          )}
        </div>
        {error && <p className="sheet-error">{error}</p>}
      </section>

      <section className="panel today-upcoming">
        <header className="panel-header">
          <h2 className="title-2">Coming Up</h2>
        </header>
        <div className="upcoming-list">
          {upcoming.map((day) => {
            const list = occurrences.filter((o) => !o.overdue && o.date === ymd(day));
            return (
              <div key={day.toISOString()} className="upcoming-day">
                <h3 className="upcoming-label">
                  <span>{isTomorrow(day) ? 'Tomorrow' : format(day, 'EEEE')}</span>
                  <span className="upcoming-date">{format(day, 'MMM d')}</span>
                </h3>
                {list.length === 0 ? <p className="quiet">No chores</p> : list.map((o) => card(o, true))}
              </div>
            );
          })}

          {chores.length > 0 && (
            <div className="upcoming-day">
              <h3 className="upcoming-label">
                <span>All Chores</span>
                <span className="upcoming-date">{chores.length}</span>
              </h3>
              <div className="all-chores">
                {chores.map((c) => (
                  <button key={c.id} className="all-chore" onClick={() => onEdit(c)}>
                    <span className="all-chore-text">
                      <span className="all-chore-title">{c.title}</span>
                      <span className="all-chore-sub">
                        {describeSchedule(c.schedule)}
                        {c.dueTime ? ` · ${formatDueTime(c.dueTime)}` : ''}
                      </span>
                    </span>
                    {c.personId ? <Avatar personId={c.personId} size={26} /> : <span className="either-badge">Either</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

    </div>
  );
}
