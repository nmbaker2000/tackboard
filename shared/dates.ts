// Calendar-day helpers the server and the web app share. A day is a 'YYYY-MM-DD' string in the
// household's time zone (the server PC and the devices are all in it).
import { format } from 'date-fns';

/** The shape of a day string. It doesn't check the month or day are in range: see `isCalendarDay`. */
export const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Weeks start on Sunday everywhere: the calendar views and weekly chores must agree. */
export const WEEK_STARTS_ON = 0;

export const ymd = (d: Date) => format(d, 'yyyy-MM-dd');

/** 'YYYY-MM-DD' → local midnight. */
export function parseYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** A day string that is also a date JavaScript can read (so not month 13 or day 40). */
export const isCalendarDay = (s: string) => YMD.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
