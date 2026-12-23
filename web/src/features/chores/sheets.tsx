import { startOfDay } from 'date-fns';
import type { Chore } from '../../../../shared/chores.ts';
import { useShell, type Shell } from '../../shell.tsx';
import { ChoreSheet } from './ChoreSheet.tsx';

/** Edits `chore`, or adds a new one (starting today) without it. */
export const openChoreSheet = (shell: Shell, chore?: Chore) => {
  const day = startOfDay(shell.now);
  return shell.openSheet((close) => <ChoreSheet chore={chore} day={day} onClose={close} />);
};

export function useChoreActions() {
  const shell = useShell();
  return {
    edit: (chore: Chore) => openChoreSheet(shell, chore),
    add: () => openChoreSheet(shell),
  };
}
