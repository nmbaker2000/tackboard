// Which chore occurrences should get their push reminder now. Pure, so tests pass a clock.
// Times are the server's local time, which is the household's (see shared/dates.ts).
import type { ChoreOccurrence } from '../../shared/chores.ts';
import { parseYmd } from '../../shared/dates.ts';
import type { PushMessage } from '../../shared/notifications.ts';

/** A reminder missed while the PC was off or asleep still goes out until this long after the due time. */
export const LATE_GRACE_MINUTES = 15;

/** When an occurrence is due, or null when it has no due time. */
export function dueAt(o: Pick<ChoreOccurrence, 'date' | 'dueTime'>): Date | null {
  if (!o.dueTime) return null;
  const [hours, minutes] = o.dueTime.split(':').map(Number);
  const at = parseYmd(o.date);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

/** When an occurrence's reminder goes out, or null when it has none. */
export function remindAt(o: Pick<ChoreOccurrence, 'date' | 'dueTime' | 'reminderMinutes'>): Date | null {
  const due = dueAt(o);
  if (!due || o.reminderMinutes == null) return null;
  return new Date(due.getTime() - o.reminderMinutes * 60_000);
}

export const reminderKey = (o: Pick<ChoreOccurrence, 'choreId' | 'date'>) => `${o.choreId}:${o.date}`;

/**
 * The occurrences to remind about at `now`: the reminder time has come, it isn't long past due, it
 * isn't done, and it hasn't been reminded about already (`sent` holds `reminderKey`s).
 */
export function dueReminders(occurrences: ChoreOccurrence[], now: Date, sent: ReadonlySet<string>): ChoreOccurrence[] {
  return occurrences.filter((o) => {
    if (o.done || sent.has(reminderKey(o))) return false;
    const at = remindAt(o);
    const due = dueAt(o);
    if (!at || !due) return false;
    return at <= now && now.getTime() < due.getTime() + LATE_GRACE_MINUTES * 60_000;
  });
}

/** 'HH:mm' → "7 PM", "6:30 AM". */
function clock(time: string) {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** What the reminder says. Tapping it opens the Chores screen. */
export function reminderMessage(o: ChoreOccurrence, now: Date): PushMessage {
  const due = dueAt(o)!;
  const minutes = Math.round((due.getTime() - now.getTime()) / 60_000);
  const when = minutes <= 0 ? `Due now (${clock(o.dueTime!)})` : `Due at ${clock(o.dueTime!)}${minutes < 60 ? `, in ${minutes} min` : ''}`;
  return { title: o.title, body: when, url: '/#/chores', tag: `chore-${reminderKey(o)}` };
}
