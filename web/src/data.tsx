import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { CalendarListEntry, CalendarStatus, Person } from '../../shared/calendar.ts';
import { useQuery } from './api.ts';

type AppData = {
  people: Person[];
  calendars: CalendarListEntry[];
  status: CalendarStatus | undefined;
  personById: (id?: string) => Person | undefined;
  calendarById: (id: string) => CalendarListEntry | undefined;
};

const Ctx = createContext<AppData | null>(null);

/** People, calendars and calendar status: small, rarely-changing data every screen needs. */
export function AppDataProvider({ children }: { children: ReactNode }) {
  const people = useQuery<Person[]>('/people');
  const calendars = useQuery<CalendarListEntry[]>('/calendar/calendars');
  const status = useQuery<CalendarStatus>('/calendar/status', 60_000);

  const value = useMemo<AppData>(() => {
    const p = people.data ?? [];
    const c = calendars.data ?? [];
    return {
      people: p,
      calendars: c,
      status: status.data,
      personById: (id) => (id ? p.find((x) => x.id === id) : undefined),
      calendarById: (id) => c.find((x) => x.id === id),
    };
  }, [people.data, calendars.data, status.data]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData outside provider');
  return v;
}
