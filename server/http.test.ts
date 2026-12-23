import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { isCalendarDay } from '../shared/dates.ts';
import { HttpError, dateParam, errorHandler, idParam, jsonObject } from './http.ts';

class ThingError extends HttpError<400 | 404> {}

function app() {
  const app = new Hono();
  app.onError(errorHandler('things', 'Thing request failed', 502));
  app.get('/things/boom', () => {
    throw new Error('secret detail');
  });
  app.get('/things/:id', (c) => c.json({ id: idParam(c.req.param('id'), 'Unknown thing.') }));
  app.get('/things', (c) => c.json({ on: dateParam(c.req.query('on'), 'on'), real: dateParam(c.req.query('on'), 'on', isCalendarDay) }));
  app.post('/things', async (c) => {
    const body = await jsonObject(c);
    if (!body.name) throw new ThingError('Name is required.');
    return c.json(body, 201);
  });
  return app;
}

const post = (body: string) => app().request('/things', { method: 'POST', headers: { 'content-type': 'application/json' }, body });

describe('route helpers', () => {
  it('defaults an HttpError to 400 and keeps a given status', () => {
    expect(new ThingError('x').status).toBe(400);
    expect(new ThingError('x', 404).status).toBe(404);
    expect(new ThingError('x')).toBeInstanceOf(HttpError);
  });

  it('answers a bad id with a 404 and the message', async () => {
    expect(await (await app().request('/things/7')).json()).toEqual({ id: 7 });
    for (const id of ['0', '-1', '1.5', 'abc']) {
      const res = await app().request(`/things/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Unknown thing.' });
    }
  });

  it('checks the shape of a day, and that it is a real one when asked', async () => {
    expect((await app().request('/things?on=2026-11-09')).status).toBe(200);
    for (const on of ['', '2026-1-9', 'tomorrow', '2026-13-01']) {
      const res = await app().request(`/things?on=${on}`);
      expect(res.status, on).toBe(400);
      expect(await res.json()).toEqual({ error: 'on must be a date (YYYY-MM-DD).' });
    }
    expect(dateParam('2026-13-01', 'on')).toBe('2026-13-01'); // the shape alone
    expect(() => dateParam(20261109, 'on')).toThrow(HttpError);
  });

  it('reads a missing, broken or null body as an empty object', async () => {
    expect((await post('{"name":"a"}')).status).toBe(201);
    for (const body of ['', 'not json', 'null']) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Name is required.' });
    }
  });

  it('hides other errors behind the fallback and logs them', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await app().request('/things/boom');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'Thing request failed' });
    expect(logged).toHaveBeenCalledWith('[things]', expect.any(Error));
    logged.mockRestore();
  });
});
