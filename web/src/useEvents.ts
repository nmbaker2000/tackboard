import type { EventsResponse } from '../../shared/calendar.ts';
import { useQuery } from './api.ts';
import { ymd } from './dates.ts';

/** Events from `start` (inclusive) to `end` (exclusive day). `failed`: they couldn't be loaded, so an empty list doesn't mean a free day. */
export function useEvents(start: Date, end: Date) {
  const q = useQuery<EventsResponse>(`/calendar/events?start=${ymd(start)}&end=${ymd(end)}`);
  return { ...q, events: q.data?.events ?? [], stale: Boolean(q.data?.stale) || q.offline, failed: Boolean(q.error) && !q.data };
}
