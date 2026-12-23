import { useState } from 'react';
import { INGREDIENT_CATEGORIES, type IngredientCategory } from '../../../../shared/meals.ts';
import { Group, Row } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { CATEGORY_LABELS } from './shopping.ts';

const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/**
 * Edits one shopping list item: its wording and aisle, plus Have it and Remove (a phone's rows only have room for Edit).
 * `original` is the recipe's wording for a generated line, offered back once it's been changed.
 */
export function ShoppingItemSheet({
  text,
  original,
  category,
  onSave,
  onCategory,
  onHave,
  onRemove,
  onClose,
}: {
  text: string;
  original?: string;
  category: IngredientCategory;
  onSave: (text: string | null) => void;
  onCategory: (category: IngredientCategory) => void;
  onHave?: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(text);
  const [aisle, setAisle] = useState(category);
  const tidy = draft.trim().replace(/\s+/g, ' ');

  const save = () => {
    if (!tidy) return;
    if (tidy !== text) onSave(tidy === original ? null : tidy);
    if (aisle !== category) onCategory(aisle);
    onClose();
  };
  const then = (action: () => void) => () => {
    action();
    onClose();
  };

  return (
    <Sheet
      title="Edit Item"
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={!tidy}>
          Save
        </button>
      }
    >
      <Group footer={original !== undefined ? 'Changes the name, amount or aisle for this shopping trip only.' : undefined}>
        <input
          className="row-input"
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          enterKeyHint="done"
          autoFocus={!touch}
          aria-label="Item"
        />
        {original !== undefined && text !== original && (
          <button className="row-button" onClick={then(() => onSave(null))}>
            Use the recipe’s amounts
          </button>
        )}
        <Row label="Aisle">
          <select className="row-select" value={aisle} onChange={(e) => setAisle(e.target.value as IngredientCategory)} aria-label="Aisle">
            {INGREDIENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Row>
      </Group>
      <Group>
        {onHave && (
          <button className="row-button" onClick={then(onHave)}>
            Have it
          </button>
        )}
        <button className="row-button destructive" onClick={then(onRemove)}>
          Remove from list
        </button>
      </Group>
    </Sheet>
  );
}
