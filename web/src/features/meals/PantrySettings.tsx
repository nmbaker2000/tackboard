import { useState, type FormEvent } from 'react';
import { invalidateAll, put, useQuery } from '../../api.ts';
import { Group } from '../../components/controls.tsx';
import { itemTitle } from './shopping.ts';

/** Settings → Pantry staples: things the house always has, kept off every shopping list. */
export function PantrySettings() {
  const { data } = useQuery<{ staples: string[] }>('/meals/staples');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async (item: string, staple: boolean) => {
    setError(null);
    try {
      await put('/meals/staples', { item, staple });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t save.');
    }
    invalidateAll();
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const item = text.trim();
    if (!item) return;
    setText('');
    save(item, true);
  };

  const staples = data?.staples ?? [];
  return (
    <Group
      header="Pantry staples"
      footer={
        error ? (
          <span className="danger-text">{error}</span>
        ) : (
          'Things you always have, like salt or olive oil. They stay off every shopping list. On the list, tap Have it, then Always under Already have, or add them here.'
        )
      }
    >
      {staples.map((s) => (
        <div key={s} className="row">
          <span className="row-label">{itemTitle(s)}</span>
          <button className="nav-button pantry-remove" onClick={() => save(s, false)} aria-label={`Remove ${itemTitle(s)} from pantry staples`}>
            Remove
          </button>
        </div>
      ))}
      <form className="row pantry-add" onSubmit={add}>
        <input className="row-input inline" enterKeyHint="done" placeholder="Add a staple" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} aria-label="Add a pantry staple" />
        <button className="nav-button strong" type="submit" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </Group>
  );
}
