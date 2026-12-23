import { useState } from 'react';
import { INGREDIENT_CATEGORIES, type IngredientCategory } from '../../../../shared/meals.ts';
import { invalidateAll, post } from '../../api.ts';
import { Group, Row } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { ymd } from '../../dates.ts';
import { rangeTitle } from './plan.ts';
import { CATEGORY_LABELS } from './shopping.ts';
import { useTripView } from './trip.tsx';

const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/**
 * Puts something on the shopping list from anywhere, dinners planned or not. Stays open so a few things can go on in a
 * row. Without `start` it's the current trip's list.
 */
export function ShoppingAddSheet({ start, onClose }: { start?: Date; onClose: () => void }) {
  const trip = useTripView();
  const [text, setText] = useState('');
  // Empty guesses the aisle from the name.
  const [category, setCategory] = useState<IngredientCategory | ''>('');
  const [added, setAdded] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tidy = text.trim().replace(/\s+/g, ' ');

  const add = async () => {
    if (!tidy || saving) return;
    setSaving(true);
    setError(null);
    try {
      await post('/meals/shopping/extras', { ...(start ? { start: ymd(start) } : {}), text: tidy, category: category || null });
      invalidateAll();
      setAdded(tidy);
      setText('');
      setCategory('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t save.');
    }
    setSaving(false);
  };

  const dates = rangeTitle(start ?? trip.start, trip.days);

  return (
    <Sheet
      title="Add to Shopping List"
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={add} disabled={!tidy || saving}>
          Add
        </button>
      }
    >
      <Group footer={added ? `${added} is on the list for ${dates}. Add another, or tap Cancel when you’re done.` : `Goes on the list for ${dates}, with or without dinners planned.`}>
        <input
          className="row-input"
          value={text}
          placeholder="Paper towels, coffee…"
          maxLength={120}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          enterKeyHint="done"
          autoFocus={!touch}
          aria-label="Item"
        />
        <Row label="Aisle">
          <select className="row-select" value={category} onChange={(e) => setCategory(e.target.value as IngredientCategory | '')} aria-label="Aisle">
            <option value="">Any aisle</option>
            {INGREDIENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Row>
      </Group>
      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
