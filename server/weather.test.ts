import { beforeEach, describe, expect, it } from 'vitest';
import type { WeatherResponse } from '../shared/weather.ts';
import { createApp } from './app.ts';
import { CalendarService } from './calendar/service.ts';
import { openDb } from './db/index.ts';
import { WeatherService } from './weather.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };
const DENVER = { name: 'Denver, Colorado', latitude: 39.74, longitude: -104.98, units: 'fahrenheit' };

const forecast = {
  current: { temperature_2m: 57.6, weather_code: 3, is_day: 1 },
  daily: { temperature_2m_max: [64.2], temperature_2m_min: [46.8], weather_code: [61] },
};

describe('weather api', () => {
  let app: ReturnType<typeof createApp>;
  let now: number;
  let calls: string[];
  let failing: boolean;

  beforeEach(() => {
    now = Date.parse('2026-10-20T17:00:00Z');
    calls = [];
    failing = false;
    const fakeFetch = (async (url: string) => {
      calls.push(url);
      if (failing) throw new TypeError('fetch failed');
      const body = url.includes('geocoding') ? { results: [{ name: 'Denver', admin1: 'Colorado', latitude: 39.74, longitude: -104.98 }] } : forecast;
      return new Response(JSON.stringify(body));
    }) as typeof fetch;
    const { db } = openDb(':memory:');
    app = createApp({ db, calendar: new CalendarService(db, null), weather: new WeatherService(db, fakeFetch, () => now), version });
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
  const weather = async () => (await (await send('GET', '/weather')).json()) as WeatherResponse;

  it('reports unconfigured until a location is saved', async () => {
    expect(await weather()).toEqual({ configured: false });
    expect(calls).toHaveLength(0);
  });

  it('returns rounded current conditions and today’s range', async () => {
    expect((await send('PUT', '/weather/location', DENVER)).status).toBe(200);
    const w = await weather();
    expect(w).toMatchObject({
      configured: true,
      location: DENVER,
      current: { temp: 58, condition: 'cloudy', isDay: true },
      today: { high: 64, low: 47, condition: 'rain' },
    });
    expect(calls[0]).toContain('temperature_unit=fahrenheit');
  });

  it('caches for 30 minutes, then refreshes', async () => {
    await send('PUT', '/weather/location', DENVER);
    await weather();
    now += 29 * 60_000;
    await weather();
    expect(calls).toHaveLength(1);
    now += 2 * 60_000;
    await weather();
    expect(calls).toHaveLength(2);
  });

  it('serves the last good report, marked stale, when the service is down', async () => {
    await send('PUT', '/weather/location', DENVER);
    await weather();
    failing = true;
    now += 31 * 60_000;
    const w = await weather();
    expect(w).toMatchObject({ configured: true, stale: true, current: { temp: 58 } });
    // Doesn't retry on every request while it's down.
    await weather();
    expect(calls).toHaveLength(2);
  });

  it('answers 502 when the service is down and nothing is cached', async () => {
    await send('PUT', '/weather/location', DENVER);
    failing = true;
    expect((await send('GET', '/weather')).status).toBe(502);
  });

  it('searches for places', async () => {
    const res = await send('GET', '/weather/search?q=denver');
    expect(await res.json()).toEqual([{ name: 'Denver, Colorado', latitude: 39.74, longitude: -104.98 }]);
    expect((await send('GET', '/weather/search?q=d')).status).toBe(400);
  });

  it('validates and clears the location', async () => {
    expect((await send('PUT', '/weather/location', { ...DENVER, latitude: 200 })).status).toBe(400);
    expect((await send('PUT', '/weather/location', { ...DENVER, name: ' ' })).status).toBe(400);
    await send('PUT', '/weather/location', DENVER);
    expect((await send('DELETE', '/weather/location')).status).toBe(204);
    expect(await weather()).toEqual({ configured: false });
  });
});
