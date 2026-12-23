import { defineFeature } from '../types.ts';
import { HeaderWeather } from './HeaderWeather.tsx';
import { WeatherSection } from './WeatherSettings.tsx';

export default defineFeature({
  id: 'weather',
  header: { component: HeaderWeather },
  settings: { order: 20, component: WeatherSection },
  setup: { order: 10, title: 'Weather', description: 'Pick your town to see the forecast next to the date.', component: WeatherSection },
});
