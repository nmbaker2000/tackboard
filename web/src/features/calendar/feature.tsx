import { startOfDay } from 'date-fns';
import type { Shell } from '../../shell.tsx';
import { defineFeature } from '../types.ts';
import { CalendarNav, remembered } from './CalendarNav.tsx';
import { CalendarSettings, GoogleSetup } from './CalendarSettings.tsx';
import { ConnectionNotice } from './ConnectionNotice.tsx';
import { DayView } from './DayView.tsx';
import { MonthView } from './MonthView.tsx';
import { openAddEvent } from './sheets.tsx';
import { UpNextWidget } from './UpNextWidget.tsx';
import { WeekView } from './WeekView.tsx';

const addEvent = { label: 'Add event', run: (shell: Shell) => openAddEvent(shell, startOfDay(shell.now)) };

export default defineFeature({
  id: 'calendar',
  views: [
    { id: 'day', component: remembered('day', DayView), fab: addEvent },
    { id: 'week', component: remembered('week', WeekView), fab: addEvent },
    { id: 'month', component: remembered('month', MonthView), fab: addEvent },
  ],
  nav: { order: 10, component: CalendarNav },
  widgets: [{ id: 'up-next', title: 'Up Next', description: 'Events in the next two weeks', size: 'tall', order: 20, component: UpNextWidget }],
  addActions: [{ label: 'New Event', order: 10, run: addEvent.run }],
  notice: { component: ConnectionNotice },
  settings: { order: 10, component: CalendarSettings },
  setup: {
    order: 20,
    title: 'Your calendar',
    description: 'Tackboard shows the events from your Google Calendar. Until one is connected, it shows made-up sample events so you can look around.',
    component: GoogleSetup,
  },
});
