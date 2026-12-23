import type { CalendarInfo, NewEvent } from '../../shared/calendar.ts';

/** An event as a source returns it, before our preferences (colour, person) are applied. */
export type SourceEvent = {
  id: string;
  calendarId: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  location?: string;
  notes?: string;
  personId?: string;
  color?: string; // per-event colour, if the source has one
};

export interface CalendarSource {
  readonly kind: 'google' | 'demo';
  listCalendars(): Promise<CalendarInfo[]>;
  listEvents(calendarIds: string[], start: Date, end: Date): Promise<SourceEvent[]>;
  createEvent(calendarId: string, event: NewEvent): Promise<SourceEvent>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
}
