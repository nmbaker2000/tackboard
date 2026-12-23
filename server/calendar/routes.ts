import { Hono } from 'hono';
import type { CalendarPref, NewEvent } from '../../shared/calendar.ts';
import { YMD as DATE } from '../../shared/dates.ts';
import { GoogleAuthError } from './google.ts';
import { CalendarError, type CalendarService } from './service.ts';

/** 'YYYY-MM-DD' → local midnight on the server (which runs in the household's time zone). */
function localDate(s: string | undefined) {
  if (!s || !DATE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function parseNewEvent(body: unknown): NewEvent {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title) throw new CalendarError('Title is required.');
  if (title.length > 200) throw new CalendarError('Title is too long.');
  const allDay = b.allDay === true;
  const start = typeof b.start === 'string' ? b.start : '';
  const end = typeof b.end === 'string' ? b.end : '';
  if (allDay) {
    if (!DATE.test(start) || !DATE.test(end) || end <= start) throw new CalendarError('All-day events need start < end dates (YYYY-MM-DD).');
  } else {
    const s = Date.parse(start);
    const e = Date.parse(end);
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) throw new CalendarError('End time must be after start time.');
  }
  const opt = (k: string, max: number) => (typeof b[k] === 'string' && b[k] ? (b[k] as string).slice(0, max) : undefined);
  return {
    title,
    allDay,
    start,
    end,
    calendarId: opt('calendarId', 500),
    personId: opt('personId', 50),
    location: opt('location', 500),
    notes: opt('notes', 4000),
  };
}

export function calendarRoutes(service: CalendarService) {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof CalendarError) return c.json({ error: err.message }, err.status);
    if (err instanceof GoogleAuthError) return c.json({ error: err.message }, 502);
    console.error('[calendar]', err);
    return c.json({ error: err.message || 'Calendar request failed' }, 502);
  });

  app.get('/calendar/status', (c) => c.json(service.status()));

  app.get('/calendar/calendars', async (c) => c.json(await service.calendars()));

  app.put('/calendar/calendars', async (c) => {
    const body = (await c.req.json()) as { prefs?: CalendarPref[]; defaultCalendarId?: string };
    if (!Array.isArray(body.prefs)) throw new CalendarError('prefs must be a list.');
    const prefs = body.prefs.map((p) => ({
      id: String(p.id),
      enabled: Boolean(p.enabled),
      ...(p.color ? { color: String(p.color) } : {}),
      ...(p.personId ? { personId: String(p.personId) } : {}),
    }));
    await service.savePrefs(prefs, body.defaultCalendarId);
    return c.json(await service.calendars());
  });

  app.get('/calendar/events', async (c) => {
    const start = localDate(c.req.query('start'));
    const end = localDate(c.req.query('end'));
    if (!start || !end || end <= start) throw new CalendarError('start and end (YYYY-MM-DD) are required, start < end.');
    if (end.getTime() - start.getTime() > 120 * 86_400_000) throw new CalendarError('Range too large (max 120 days).');
    return c.json(await service.events(start, end));
  });

  app.post('/calendar/events', async (c) => {
    const created = await service.create(parseNewEvent(await c.req.json()));
    return c.json(created, 201);
  });

  app.delete('/calendar/events/:calendarId/:eventId', async (c) => {
    await service.remove(c.req.param('calendarId'), c.req.param('eventId'));
    return c.body(null, 204);
  });

  // Google sign-in. The redirect goes to 127.0.0.1, so this only works from a browser on the server PC.
  app.get('/google/connect', (c) => c.redirect(service.connectUrl()));

  app.get('/google/callback', async (c) => {
    const error = c.req.query('error');
    if (error) return c.redirect(`/#/settings?google=${encodeURIComponent(error)}`);
    try {
      await service.completeConnect(c.req.query('code') ?? '', c.req.query('state') ?? '');
      return c.redirect('/#/settings?google=connected');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'failed';
      return c.redirect(`/#/settings?google=${encodeURIComponent(msg)}`);
    }
  });

  app.post('/google/disconnect', (c) => {
    service.disconnect();
    return c.json(service.status());
  });

  return app;
}
