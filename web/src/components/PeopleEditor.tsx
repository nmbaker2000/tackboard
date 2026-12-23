import { addPerson, MAX_PEOPLE, PALETTE, type DraftPerson } from '../people.ts';
import { CheckIcon } from './icons.tsx';

/**
 * The rows of Settings → People and of first-run setup: a name and a colour each, Remove on every row while
 * there's more than one, and Add Person. Nothing is saved here; the caller decides when.
 */
export function PeopleEditor({ draft, onChange, autoFocus }: { draft: DraftPerson[]; onChange: (draft: DraftPerson[]) => void; autoFocus?: boolean }) {
  const update = (key: string, patch: Partial<DraftPerson>) => onChange(draft.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  return (
    <>
      {draft.map((p, i) => (
        <div key={p.key} className="row person-row">
          <span className="avatar person-avatar" style={{ ['--avatar-color' as string]: p.color }}>
            {p.name.trim().slice(0, 1).toUpperCase() || '?'}
          </span>
          <input
            className="row-input inline"
            value={p.name}
            onChange={(e) => update(p.key, { name: e.target.value })}
            maxLength={40}
            placeholder="Name"
            aria-label={`Name of person ${i + 1}`}
            autoFocus={autoFocus && i === 0 && !p.name}
            autoCapitalize="words"
            autoComplete="off"
            enterKeyHint="done"
          />
          {draft.length > 1 && (
            <button type="button" className="text-button person-remove" onClick={() => onChange(draft.filter((x) => x.key !== p.key))} aria-label={`Remove ${p.name.trim() || `person ${i + 1}`}`}>
              Remove
            </button>
          )}
          <div className="swatches" role="radiogroup" aria-label={`Colour for ${p.name.trim() || `person ${i + 1}`}`}>
            {PALETTE.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={p.color === c} className={`swatch${p.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => update(p.key, { color: c })} aria-label={`Colour ${c}`}>
                {p.color === c && <CheckIcon size={16} strokeWidth={3} />}
              </button>
            ))}
          </div>
        </div>
      ))}
      {draft.length < MAX_PEOPLE && (
        <button type="button" className="row-button" onClick={() => onChange(addPerson(draft))}>
          Add Person
        </button>
      )}
    </>
  );
}
