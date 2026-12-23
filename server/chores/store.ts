import { and, eq, gte, lt } from 'drizzle-orm';
import type { Chore, ChoreOccurrence, NewChore } from '../../shared/chores.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { choreCompletions, choreReminders, chores } from '../db/schema.ts';
import { addDaysYmd, lastBefore, occurrencesBetween, occursOn } from './recurrence.ts';

type DrizzleDb = Db['db'];

export class ChoreError extends HttpError<400 | 404> {}

function toChore(row: typeof chores.$inferSelect): Chore {
  return {
    id: row.id,
    title: row.title,
    schedule: row.schedule,
    ...(row.personId ? { personId: row.personId } : {}),
    ...(row.dueTime ? { dueTime: row.dueTime } : {}),
    ...(row.dueTime && row.reminderMinutes != null ? { reminderMinutes: row.reminderMinutes } : {}),
  };
}

const toRow = (chore: NewChore) => ({
  title: chore.title,
  personId: chore.personId ?? null,
  schedule: chore.schedule,
  dueTime: chore.dueTime ?? null,
  reminderMinutes: chore.dueTime ? (chore.reminderMinutes ?? null) : null,
});

const byDueThenTitle = (a: ChoreOccurrence, b: ChoreOccurrence) =>
  a.date.localeCompare(b.date) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || a.title.localeCompare(b.title);

export class ChoreStore {
  constructor(private db: DrizzleDb) {}

  list(): Chore[] {
    return this.db.select().from(chores).orderBy(chores.title).all().map(toChore);
  }

  /** Someone was removed: their chores go back to anyone. Completions keep who did them. */
  unassign(personId: string) {
    this.db.update(chores).set({ personId: null }).where(eq(chores.personId, personId)).run();
  }

  get(id: number): Chore {
    const row = this.db.select().from(chores).where(eq(chores.id, id)).get();
    if (!row) throw new ChoreError('That chore no longer exists.', 404);
    return toChore(row);
  }

  create(chore: NewChore): Chore {
    const row = this.db
      .insert(chores)
      .values(toRow(chore))
      .returning()
      .get();
    return toChore(row);
  }

  update(id: number, chore: NewChore): Chore {
    const before = this.db.select().from(chores).where(eq(chores.id, id)).get();
    if (!before) throw new ChoreError('That chore no longer exists.', 404);
    const values = toRow(chore);
    const row = this.db.update(chores).set(values).where(eq(chores.id, id)).returning().get();
    // A new due time or reminder is a new reminder to send, even for an occurrence already reminded about.
    if (before.dueTime !== values.dueTime || before.reminderMinutes !== values.reminderMinutes) {
      this.db.delete(choreReminders).where(eq(choreReminders.choreId, id)).run();
    }
    return toChore(row);
  }

  remove(id: number) {
    this.db.delete(chores).where(eq(chores.id, id)).run();
  }

  complete(id: number, date: string, personId?: string) {
    const chore = this.get(id);
    if (!occursOn(chore.schedule, date)) throw new ChoreError('That chore isn’t due on that day.');
    const values = { choreId: id, date, personId: personId ?? chore.personId ?? null, completedAt: new Date() };
    this.db
      .insert(choreCompletions)
      .values(values)
      .onConflictDoUpdate({ target: [choreCompletions.choreId, choreCompletions.date], set: { personId: values.personId, completedAt: values.completedAt } })
      .run();
  }

  uncomplete(id: number, date: string) {
    this.db.delete(choreCompletions).where(and(eq(choreCompletions.choreId, id), eq(choreCompletions.date, date))).run();
  }

  /** The occurrences (`choreId:date`) from `start` on that have had their reminder sent. */
  reminded(start: string): Set<string> {
    const rows = this.db.select().from(choreReminders).where(gte(choreReminders.date, start)).all();
    return new Set(rows.map((r) => `${r.choreId}:${r.date}`));
  }

  /** Records that an occurrence's reminder went out. False when it already had (or the chore has gone). */
  markReminded(choreId: number, date: string): boolean {
    try {
      return this.db.insert(choreReminders).values({ choreId, date }).onConflictDoNothing().run().changes > 0;
    } catch {
      return false; // the chore was deleted a moment ago
    }
  }

  /**
   * Every occurrence from `start` (inclusive) to `end` (exclusive), plus each chore's latest missed
   * occurrence before `start` (overdue). Older misses are dropped: a daily chore skipped all week is one overdue card, not seven.
   */
  occurrences(start: string, end: string): ChoreOccurrence[] {
    const done = new Map(
      this.db
        .select()
        .from(choreCompletions)
        .where(and(gte(choreCompletions.date, addDaysYmd(start, -400)), lt(choreCompletions.date, end)))
        .all()
        .map((c) => [`${c.choreId}:${c.date}`, { ...(c.personId ? { personId: c.personId } : {}), at: c.completedAt.toISOString() }]),
    );

    const overdue: ChoreOccurrence[] = [];
    const inRange: ChoreOccurrence[] = [];
    for (const chore of this.list()) {
      const make = (date: string, isOverdue: boolean): ChoreOccurrence => {
        const completion = done.get(`${chore.id}:${date}`);
        return {
          choreId: chore.id,
          date,
          title: chore.title,
          ...(chore.personId ? { personId: chore.personId } : {}),
          ...(chore.dueTime ? { dueTime: chore.dueTime } : {}),
          ...(chore.reminderMinutes != null ? { reminderMinutes: chore.reminderMinutes } : {}),
          ...(completion ? { done: completion } : {}),
          overdue: isOverdue,
        };
      };
      const missed = lastBefore(chore.schedule, start);
      if (missed && !done.has(`${chore.id}:${missed}`)) overdue.push(make(missed, true));
      for (const date of occurrencesBetween(chore.schedule, start, end)) inRange.push(make(date, false));
    }
    return [...overdue.sort(byDueThenTitle), ...inRange.sort(byDueThenTitle)];
  }
}
