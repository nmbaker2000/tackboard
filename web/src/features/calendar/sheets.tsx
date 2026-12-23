import type { CalEvent } from '../../../../shared/calendar.ts';
import { useShell, type Shell } from '../../shell.tsx';
import { AddEventSheet } from './AddEventSheet.tsx';
import { DaySheet } from './DaySheet.tsx';
import { EventSheet } from './EventSheet.tsx';

/** Event details. Other features can call these too, e.g. a widget that lists events. */
export const openEvent = (shell: Shell, event: CalEvent) => shell.openSheet((close) => <EventSheet event={event} onClose={close} />);

export const openAddEvent = (shell: Shell, day: Date) => shell.openSheet((close) => <AddEventSheet day={day} onClose={close} />);

/** One day's events, from the month grid. Adding from it swaps it for the add form. */
export const openDay = (shell: Shell, day: Date) =>
  shell.openSheet((close) => (
    <DaySheet
      day={day}
      onClose={close}
      onSelect={(e) => openEvent(shell, e)}
      onAdd={(d) => {
        close();
        openAddEvent(shell, d);
      }}
    />
  ));

/** The sheet openers bound to the current shell, for components. */
export function useCalendarActions() {
  const shell = useShell();
  return {
    select: (e: CalEvent) => openEvent(shell, e),
    add: (day: Date) => openAddEvent(shell, day),
    openDay: (day: Date) => openDay(shell, day),
  };
}
