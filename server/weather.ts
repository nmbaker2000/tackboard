import { Hono } from 'hono';
import { conditionFromCode, type PlaceMatch, type WeatherLocation, type WeatherReport, type WeatherResponse } from '../shared/weather.ts';
import type { Db } from './db/index.ts';
import { HttpError, errorHandler } from './http.ts';
import { deleteSetting, getSetting, setSetting } from './settings.ts';

// Open-Meteo: free, no API key. The server asks and caches, so the iPad never talks to it directly.
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const REFRESH_MS = 30 * 60_000;
/** After a failed refresh, wait this long before trying again (instead of on every request). */
const RETRY_MS = 5 * 60_000;
const SETTING = 'weather.location';

type Fetch = typeof fetch;

export class WeatherError extends HttpError<400 | 502> {}

async function getJson(fetchImpl: Fetch, url: string) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new WeatherError(`Weather service answered ${res.status}`, 502);
  return (await res.json()) as Record<string, any>;
}

export class WeatherService {
  private report: WeatherReport | null = null;
  private failedAt = 0;
  private inFlight: Promise<WeatherReport> | null = null;

  constructor(
    private readonly db: Db['db'],
    private readonly fetchImpl: Fetch = fetch,
    private readonly clock: () => number = Date.now,
  ) {}

  location() {
    return getSetting<WeatherLocation | null>(this.db, SETTING, null);
  }

  setLocation(location: WeatherLocation | null) {
    if (location) setSetting(this.db, SETTING, location);
    else deleteSetting(this.db, SETTING);
    this.report = null;
    this.failedAt = 0;
  }

  /** The cached report, refreshed when older than 30 minutes. Falls back to the last good one if Open-Meteo is down. */
  async current(): Promise<WeatherResponse> {
    const location = this.location();
    if (!location) return { configured: false };

    const now = this.clock();
    const fresh = this.report && now - Date.parse(this.report.updatedAt) < REFRESH_MS;
    const backingOff = now - this.failedAt < RETRY_MS;
    if (fresh || (this.report && backingOff)) return { configured: true, ...this.report! };

    try {
      this.inFlight ??= this.fetchReport(location).finally(() => (this.inFlight = null));
      this.report = await this.inFlight;
      this.failedAt = 0;
      return { configured: true, ...this.report };
    } catch (err) {
      this.failedAt = now;
      if (this.report) return { configured: true, ...this.report, stale: true };
      throw err instanceof WeatherError ? err : new WeatherError('Could not reach the weather service.', 502);
    }
  }

  private async fetchReport(location: WeatherLocation): Promise<WeatherReport> {
    const params = new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      current: 'temperature_2m,weather_code,is_day',
      daily: 'temperature_2m_max,temperature_2m_min,weather_code',
      temperature_unit: location.units,
      timezone: 'auto',
      forecast_days: '1',
    });
    const body = await getJson(this.fetchImpl, `${FORECAST_URL}?${params}`);
    const cur = body.current;
    const day = body.daily;
    if (typeof cur?.temperature_2m !== 'number' || typeof day?.temperature_2m_max?.[0] !== 'number') {
      throw new WeatherError('Unexpected answer from the weather service.', 502);
    }
    return {
      location,
      current: { temp: Math.round(cur.temperature_2m), condition: conditionFromCode(cur.weather_code), isDay: cur.is_day !== 0 },
      today: {
        high: Math.round(day.temperature_2m_max[0]),
        low: Math.round(day.temperature_2m_min[0]),
        condition: conditionFromCode(day.weather_code[0]),
      },
      updatedAt: new Date(this.clock()).toISOString(),
    };
  }

  /** Place names matching a search ("Denver", "80202"), for picking a location in Settings. */
  async search(query: string): Promise<PlaceMatch[]> {
    const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
    const body = await getJson(this.fetchImpl, `${GEOCODE_URL}?${params}`);
    const results = Array.isArray(body.results) ? body.results : [];
    return results.map((r: Record<string, any>) => ({
      name: [r.name, r.admin1 ?? r.country].filter(Boolean).join(', '),
      latitude: r.latitude,
      longitude: r.longitude,
    }));
  }
}

export function parseLocation(body: unknown): WeatherLocation {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
  const latitude = Number(b.latitude);
  const longitude = Number(b.longitude);
  if (!name) throw new WeatherError('Location name is required.');
  if (!(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) throw new WeatherError('Latitude or longitude is out of range.');
  const units = b.units === 'celsius' ? 'celsius' : 'fahrenheit';
  return { name, latitude, longitude, units };
}

export function weatherRoutes(service: WeatherService) {
  const app = new Hono();

  app.onError(errorHandler('weather', 'Weather request failed', 502));

  app.get('/weather', async (c) => c.json(await service.current()));

  app.get('/weather/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) throw new WeatherError('Type at least two letters.');
    return c.json(await service.search(q.slice(0, 100)));
  });

  app.put('/weather/location', async (c) => {
    const location = parseLocation(await c.req.json());
    service.setLocation(location);
    return c.json(location);
  });

  app.delete('/weather/location', (c) => {
    service.setLocation(null);
    return c.body(null, 204);
  });

  return app;
}
