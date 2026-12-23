// Weather types shared by the server API and the web app.

export type TempUnit = 'fahrenheit' | 'celsius';

export type WeatherLocation = {
  /** "Denver, Colorado" */
  name: string;
  latitude: number;
  longitude: number;
  units: TempUnit;
};

/** A place-name search result, before it's saved. */
export type PlaceMatch = Omit<WeatherLocation, 'units'>;

export type WeatherCondition = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

export type WeatherReport = {
  location: WeatherLocation;
  current: { temp: number; condition: WeatherCondition; isDay: boolean };
  today: { high: number; low: number; condition: WeatherCondition };
  /** When Open-Meteo last answered (ISO). */
  updatedAt: string;
  /** True when the latest refresh failed and this is the last good report. */
  stale?: boolean;
};

export type WeatherResponse = { configured: false } | ({ configured: true } & WeatherReport);

/** WMO weather interpretation codes (what Open-Meteo returns) → a handful of icons. */
export function conditionFromCode(code: number): WeatherCondition {
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

export const CONDITION_LABEL: Record<WeatherCondition, string> = {
  clear: 'Clear',
  'partly-cloudy': 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  drizzle: 'Drizzle',
  rain: 'Rain',
  snow: 'Snow',
  storm: 'Thunderstorms',
};
