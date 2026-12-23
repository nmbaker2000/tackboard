import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { describeOverdueDay, formatDueTime, isLate } from './chores.ts';
import { useAppData } from '../../data.tsx';
import { formatTime } from '../../dates.ts';
import { Avatar } from '../../components/EventItem.tsx';
import { CheckIcon } from '../../components/icons.tsx';

function subtitle(o: ChoreOccurrence, doneBy?: string) {
  if (o.done) return `Done${doneBy ? ` by ${doneBy}` : ''} · ${formatTime(new Date(o.done.at))}`;
  const due = o.dueTime ? `Due ${formatDueTime(o.dueTime)}` : 'Any time';
  return o.overdue ? `${describeOverdueDay(o.date)} · ${o.dueTime ? formatDueTime(o.dueTime) : 'missed'}` : due;
}

/**
 * A chore in the Overview's mixed list, lined up with event rows: due time on the left, then a tick circle.
 * `compact` sits among Up Next's event blocks instead, with the due time in the subtitle.
 */
export function ChoreRow({
  occurrence: o,
  now,
  busy,
  compact = false,
  onToggle,
  onOpen,
}: {
  occurrence: ChoreOccurrence;
  now: Date;
  busy: boolean;
  compact?: boolean;
  onToggle: (o: ChoreOccurrence) => void;
  onOpen: (o: ChoreOccurrence) => void;
}) {
  const { personById } = useAppData();
  const assignee = personById(o.personId);
  const doneBy = personById(o.done?.personId);
  const late = isLate(o, now);
  const state = o.done ? ' done' : o.overdue || late ? ' overdue' : '';
  const color = (o.done ? doneBy : assignee)?.color ?? 'var(--accent)';
  const who = assignee ? assignee.name : 'Either of you';
  const sub = o.done || o.overdue ? subtitle(o, doneBy?.name) : late ? 'Late' : compact && o.dueTime ? `${formatDueTime(o.dueTime)} · ${who}` : `Chore · ${who}`;

  return (
    <div className={`chore-row${state}${compact ? ' compact' : ''}`} style={{ ['--chore-color' as string]: color }}>
      {!compact && (
        <span className="time-col">
          <span className="time-start">{o.dueTime && !o.overdue ? formatDueTime(o.dueTime) : ''}</span>
        </span>
      )}
      <button
        className="chore-check"
        onClick={() => onToggle(o)}
        disabled={busy}
        role="checkbox"
        aria-checked={Boolean(o.done)}
        aria-label={o.done ? `Mark “${o.title}” not done` : `Mark “${o.title}” done`}
      >
        <CheckIcon size={22} strokeWidth={3} />
      </button>
      <button className="chore-body" onClick={() => onOpen(o)}>
        <span className="chore-title">{o.title}</span>
        <span className="chore-sub">{sub}</span>
      </button>
      {o.done ? <Avatar personId={o.done.personId} size={compact ? 26 : 34} /> : assignee && <Avatar personId={assignee.id} size={compact ? 26 : 34} />}
    </div>
  );
}

/** A big tap-to-complete card. Tapping the circle ticks it off; tapping the rest opens the chore. */
export function ChoreCard({
  occurrence: o,
  now,
  busy,
  compact = false,
  onToggle,
  onOpen,
}: {
  occurrence: ChoreOccurrence;
  now: Date;
  busy: boolean;
  compact?: boolean;
  onToggle: (o: ChoreOccurrence) => void;
  onOpen: (o: ChoreOccurrence) => void;
}) {
  const { personById } = useAppData();
  const assignee = personById(o.personId);
  const doneBy = personById(o.done?.personId);
  const state = o.done ? ' done' : o.overdue ? ' overdue' : isLate(o, now) ? ' late' : '';
  const color = (o.done ? doneBy : assignee)?.color ?? 'var(--accent)';

  return (
    <div className={`chore-card${state}${compact ? ' compact' : ''}`} style={{ ['--chore-color' as string]: color }}>
      <button
        className="chore-check"
        onClick={() => onToggle(o)}
        disabled={busy}
        role="checkbox"
        aria-checked={Boolean(o.done)}
        aria-label={o.done ? `Mark “${o.title}” not done` : `Mark “${o.title}” done`}
      >
        <CheckIcon size={compact ? 20 : 28} strokeWidth={3} />
      </button>
      <button className="chore-body" onClick={() => onOpen(o)}>
        <span className="chore-title">{o.title}</span>
        <span className="chore-sub">{subtitle(o, doneBy?.name)}</span>
      </button>
      {o.done ? <Avatar personId={o.done.personId} size={compact ? 26 : 36} /> : assignee ? <Avatar personId={assignee.id} size={compact ? 26 : 36} /> : <span className="either-badge">Either</span>}
    </div>
  );
}
