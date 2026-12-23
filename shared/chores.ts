// Chore types shared by the server API and the web app. Dates are 'YYYY-MM-DD' in the household's time zone.

export type RepeatUnit = 'day' | 'week' | 'month';

export type Schedule =
  | { kind: 'once'; date: string }
  | {
      kind: 'repeat';
      /** First occurrence (and the anchor for "every N"). */
      start: string;
      every: number;
      unit: RepeatUnit;
      /** For weekly chores: 0 = Sunday … 6 = Saturday. Defaults to the start date's weekday. */
      weekdays?: number[];
    };

export type Chore = {
  id: number;
  title: string;
  /** Unset means either of us can do it ("Who did it?" is asked on completion). */
  personId?: string;
  schedule: Schedule;
  /** 'HH:mm', or unset for "any time that day". */
  dueTime?: string;
  /** Minutes before `dueTime` to send a push reminder (0 = at the due time). Unset: no reminder. Needs a `dueTime`. */
  reminderMinutes?: number;
};

/** The reminder choices the chore sheet offers. The API takes any whole number of minutes up to `MAX_REMINDER_MINUTES`. */
export const REMINDER_CHOICES = [
  { minutes: 0, label: 'At due time' },
  { minutes: 15, label: '15 min before' },
  { minutes: 30, label: '30 min before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 120, label: '2 hours before' },
] as const;
export const MAX_REMINDER_MINUTES = 24 * 60;

export type NewChore = Omit<Chore, 'id'>;

export type Completion = { personId?: string; at: string };

/** One instance of a chore on a given day. */
export type ChoreOccurrence = {
  choreId: number;
  date: string;
  title: string;
  personId?: string;
  dueTime?: string;
  reminderMinutes?: number;
  done?: Completion;
  /** Before the requested range and not done. Only the latest missed instance of each chore is reported. */
  overdue: boolean;
};

export type OccurrencesResponse = { occurrences: ChoreOccurrence[] };
