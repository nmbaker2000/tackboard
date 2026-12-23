import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { useAppData } from '../../data.tsx';
import { Avatar } from '../../components/EventItem.tsx';
import { Sheet } from '../../components/Sheet.tsx';

/** Shared chores ask who did them, with one big avatar per person. */
export function WhoDidItSheet({ occurrence, onPick, onClose }: { occurrence: ChoreOccurrence; onPick: (personId: string) => void; onClose: () => void }) {
  const { people } = useAppData();
  return (
    <Sheet title="Who did it?" onClose={onClose}>
      <p className="who-chore">{occurrence.title}</p>
      <div className="who-choices">
        {people.map((p) => (
          <button key={p.id} className="who-choice" onClick={() => onPick(p.id)}>
            <Avatar personId={p.id} size={96} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
