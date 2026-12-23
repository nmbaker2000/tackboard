import { defineFeature } from '../types.ts';
import { TodayWidget } from './TodayWidget.tsx';

// Widget-only: today's events (calendar) and chores (chores) together.
export default defineFeature({
  id: 'today',
  widgets: [{ id: 'today', title: 'Today', description: "Today's events and chores together", size: 'tall', order: 10, component: TodayWidget }],
});
