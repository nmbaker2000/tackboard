import { Hono } from 'hono';
import { MAX_REMINDER_MINUTES, type NewChore, type RepeatUnit, type Schedule } from '../../shared/chores.ts';
import { YMD as DATE } from '../../shared/dates.ts';
import { dateParam, errorHandler, idParam as id } from '../http.ts';
import { MAX_EVERY, addDaysYmd } from './recurrence.ts';
import { ChoreError, type ChoreStore } from './store.ts';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UNITS: RepeatUnit[] = ['day', 'week', 'month'];
const MAX_RANGE_DAYS = 62;

function parseSchedule(raw: unknown): Schedule {
  const s = (raw ?? {}) as Record<string, unknown>;
  if (s.kind === 'once') {
    if (typeof s.date !== 'string' || !DATE.test(s.date)) throw new ChoreError('A one-off chore needs a date.');
    return { kind: 'once', date: s.date };
  }
  if (s.kind !== 'repeat') throw new ChoreError('Schedule must be one-off or repeating.');
  if (typeof s.start !== 'string' || !DATE.test(s.start)) throw new ChoreError('A repeating chore needs a start date.');
  const unit = s.unit as RepeatUnit;
  if (!UNITS.includes(unit)) throw new ChoreError('Repeat must be daily, weekly or monthly.');
  const every = Number(s.every);
  if (!Number.isInteger(every) || every < 1 || every > MAX_EVERY[unit]) throw new ChoreError(`Repeat every 1–${MAX_EVERY[unit]} ${unit}s.`);
  const schedule: Schedule = { kind: 'repeat', start: s.start, every, unit };
  if (unit === 'week' && Array.isArray(s.weekdays)) {
    const days = [...new Set(s.weekdays.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    if (days.length) schedule.weekdays = days;
  }
  return schedule;
}

export function parseNewChore(body: unknown): NewChore {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title) throw new ChoreError('Title is required.');
  if (title.length > 120) throw new ChoreError('Title is too long.');
  const dueTime = typeof b.dueTime === 'string' && b.dueTime ? b.dueTime : undefined;
  if (dueTime && !TIME.test(dueTime)) throw new ChoreError('Due time must be HH:mm.');
  const personId = typeof b.personId === 'string' && b.personId ? b.personId.slice(0, 50) : undefined;
  // A reminder counts back from the due time, so one without a due time is dropped.
  const reminderMinutes = dueTime && b.reminderMinutes != null ? Number(b.reminderMinutes) : undefined;
  if (reminderMinutes !== undefined && !(Number.isInteger(reminderMinutes) && reminderMinutes >= 0 && reminderMinutes <= MAX_REMINDER_MINUTES)) {
    throw new ChoreError('A reminder is 0 minutes to a day before the due time.');
  }
  return {
    title,
    schedule: parseSchedule(b.schedule),
    ...(personId ? { personId } : {}),
    ...(dueTime ? { dueTime } : {}),
    ...(reminderMinutes !== undefined ? { reminderMinutes } : {}),
  };
}

const idParam = (raw: string) => id(raw, 'Unknown chore.');

export function choreRoutes(store: ChoreStore) {
  const app = new Hono();

  app.onError(errorHandler('chores', 'Chore request failed'));

  app.get('/chores', (c) => c.json(store.list()));

  app.post('/chores', async (c) => c.json(store.create(parseNewChore(await c.req.json())), 201));

  app.put('/chores/:id', async (c) => c.json(store.update(idParam(c.req.param('id')), parseNewChore(await c.req.json()))));

  app.delete('/chores/:id', (c) => {
    store.remove(idParam(c.req.param('id')));
    return c.body(null, 204);
  });

  app.get('/chores/occurrences', (c) => {
    const start = dateParam(c.req.query('start'), 'start');
    const end = dateParam(c.req.query('end'), 'end');
    if (end <= start || end > addDaysYmd(start, MAX_RANGE_DAYS)) throw new ChoreError(`end must be after start, at most ${MAX_RANGE_DAYS} days.`);
    return c.json({ occurrences: store.occurrences(start, end) });
  });

  // Mark one day's occurrence done. `personId` says who did it (defaults to the assignee).
  app.put('/chores/:id/completions/:date', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { personId?: unknown };
    const personId = typeof body.personId === 'string' && body.personId ? body.personId.slice(0, 50) : undefined;
    store.complete(idParam(c.req.param('id')), dateParam(c.req.param('date'), 'date'), personId);
    return c.body(null, 204);
  });

  app.delete('/chores/:id/completions/:date', (c) => {
    store.uncomplete(idParam(c.req.param('id')), dateParam(c.req.param('date'), 'date'));
    return c.body(null, 204);
  });

  return app;
}
