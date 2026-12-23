import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { useCompleteChore } from './chores.ts';
import { WhoDidItSheet } from './WhoDidItSheet.tsx';
import { useAppData } from '../../data.tsx';
import { useShell } from '../../shell.tsx';

/** Tick off / un-tick a chore from any screen. Shared chores ask who did them in a sheet. */
export function useChoreToggle() {
  const { people } = useAppData();
  const { openSheet } = useShell();
  const { busy, error, complete, undo } = useCompleteChore();

  const toggle = (o: ChoreOccurrence) => {
    if (o.done) return undo(o);
    // Shared chores ask who did it; assigned ones credit the assignee.
    // The sheet opens from the shell, not inside the screen: a panel's transform would pin it to the panel and push it off screen.
    if (!o.personId && people.length > 1)
      return void openSheet((close) => (
        <WhoDidItSheet
          occurrence={o}
          onClose={close}
          onPick={(personId) => {
            complete(o, personId);
            close();
          }}
        />
      ));
    complete(o, o.personId ?? people[0]?.id);
  };

  return { toggle, busy, error };
}
