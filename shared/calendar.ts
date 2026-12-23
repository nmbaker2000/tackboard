// Types shared by the server API and the web app.

export type Person = { id: string; name: string; color: string };

/** A calendar as the source (Google or demo) describes it. */
export type CalendarInfo = {
  id: string;
  name: string;
  color: string;
  writable: boolean;
  primary?: boolean;
};

/** What we've chosen to do with each calendar. */
export type CalendarPref = {
  id: string;
  enabled: boolean;
  color?: string; // overrides the source colour
  personId?: string; // events on this calendar belong to this person (e.g. Alex's work calendar)
};

export type CalendarListEntry = CalendarInfo & CalendarPref;

/**
 * All-day events use 'YYYY-MM-DD' dates with an exclusive end (Google's convention).
 * Timed events use ISO date-times with offset.
 */
export type CalEvent = {
  id: string;
  calendarId: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  location?: string;
  notes?: string;
  personId?: string;
  color: string;
  writable: boolean;
};

export type NewEvent = {
  title: string;
  calendarId?: string;
  allDay: boolean;
  start: string;
  end: string;
  personId?: string;
  location?: string;
  notes?: string;
};

export type CalendarStatus = {
  source: 'google' | 'demo';
  googleConfigured: boolean; // client id/secret present on the server
  account?: string;
  error?: string;
  needsReconnect?: boolean; // Google no longer accepts the sign-in; nothing loads until someone reconnects
  expiresAt?: string; // ISO; set when Google gave the sign-in an end date (an app in Testing mode gets 7 days)
  defaultCalendarId?: string;
};

export type EventsResponse = { events: CalEvent[]; stale: boolean; source: CalendarStatus['source'] };
