import { useState } from 'react';
import type { PlaceMatch, TempUnit, WeatherLocation } from '../../../../shared/weather.ts';
import { api, del, invalidateAll, put } from '../../api.ts';
import { Group, Row, Segmented } from '../../components/controls.tsx';
import { useWeather } from './HeaderWeather.tsx';

/** Settings → Weather. */
export function WeatherSection() {
  const { data } = useWeather();
  const saved = data?.configured ? data.location : null;
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PlaceMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const search = () => run(async () => setMatches(await api<PlaceMatch[]>(`/weather/search?q=${encodeURIComponent(query.trim())}`)));
  const save = (location: WeatherLocation) =>
    run(async () => {
      await put('/weather/location', location);
      setMatches(null);
      setQuery('');
      invalidateAll();
    });
  const remove = () =>
    run(async () => {
      await del('/weather/location');
      invalidateAll();
    });

  return (
    <Group header="Weather" footer={error ? <span className="danger-text">{error}</span> : 'Shown next to the date. Forecasts from Open-Meteo, refreshed every 30 minutes.'}>
      {saved && (
        <>
          <Row label="Location">
            <span className="row-value muted">{saved.name}</span>
          </Row>
          <Row label="Units">
            <Segmented<TempUnit>
              className="compact"
              value={saved.units}
              onChange={(units) => save({ ...saved, units })}
              options={[
                { value: 'fahrenheit', label: '°F' },
                { value: 'celsius', label: '°C' },
              ]}
            />
          </Row>
        </>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim().length >= 2) search();
        }}
      >
        <input className="row-input inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={saved ? 'Change city or ZIP code' : 'City or ZIP code'} aria-label="Search for a place" />
        <button className="text-button" type="submit" disabled={busy || query.trim().length < 2}>
          Search
        </button>
      </form>
      {matches?.length === 0 && (
        <Row>
          <span className="muted">No places found.</span>
        </Row>
      )}
      {matches?.map((m) => (
        <button key={`${m.latitude},${m.longitude}`} className="row-button" onClick={() => save({ ...m, units: saved?.units ?? 'fahrenheit' })} disabled={busy}>
          {m.name}
        </button>
      ))}
      {saved && (
        <button className="row-button destructive" onClick={remove} disabled={busy}>
          Remove Weather
        </button>
      )}
    </Group>
  );
}
