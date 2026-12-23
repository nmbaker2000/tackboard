import { CONDITION_LABEL, type WeatherResponse } from '../../../../shared/weather.ts';
import { useQuery } from '../../api.ts';
import { go } from '../../nav.ts';
import { WeatherIcon } from '../../components/icons.tsx';

const WEATHER_POLL_MS = 10 * 60_000;

export function useWeather() {
  return useQuery<WeatherResponse>('/weather', WEATHER_POLL_MS);
}

/** Current temperature with today's high and low, next to the date. Set up under Settings → Weather. */
export function HeaderWeather() {
  const { data } = useWeather();
  if (!data) return null;
  if (!data.configured) {
    return (
      <button className="weather-setup" onClick={() => go('settings')}>
        Add weather
      </button>
    );
  }
  const { current, today } = data;
  return (
    <div className={`weather${data.stale ? ' stale' : ''}`} title={`${CONDITION_LABEL[current.condition]} · ${data.location.name}`}>
      <span className="weather-range">
        H {today.high}° · L {today.low}°
      </span>
      <span className="weather-now">
        <WeatherIcon condition={current.condition} isDay={current.isDay} size={34} />
        {current.temp}°
      </span>
    </div>
  );
}
