import { useEffect, useState, type FormEvent } from 'react';
import { INGREDIENT_CATEGORIES, type IngredientCategory } from '../../../../shared/meals.ts';
import type { ShoppingExtra, ShoppingLine } from '../../../../shared/shopping.ts';
import { del, invalidateAll, post, put } from '../../api.ts';
import { CheckIcon } from '../../components/icons.tsx';
import { ymd } from '../../dates.ts';
import { go } from '../../nav.ts';
import { useShell } from '../../shell.tsx';
import { dealText, useDeals } from './deals.ts';
import { AddToListButton } from './sheets.tsx';
import { ShoppingItemSheet } from './ShoppingItemSheet.tsx';
import { TripNav, useTripView } from './trip.tsx';
import {
  CATEGORY_LABELS,
  extraKey,
  hasLine,
  haveKey,
  isRemovedLine,
  itemTitle,
  lineKey,
  NOTES_SHORTCUT_URL,
  remaining,
  removedKey,
  servingsLabel,
  sourcesText,
  stapleKey,
  useShoppingList,
} from './shopping.ts';
import './shopping.css';

const SERVING_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10, 12];

/**
 * Everything the trip's dinners need, merged and grouped by aisle, plus extras. Tap a row to tick it off, "Have it"
 * or Remove to take it off the list, or Edit to change its wording.
 */
export function ShoppingTab() {
  const { openSheet } = useShell();
  const view = useTripView();
  const { start: first, days, offset } = view;
  const start = ymd(first);
  const { data, loading, error } = useShoppingList(first, days);
  const { deals, names } = useDeals();
  // Ticks shown straight away, until the server agrees.
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  const [extraText, setExtraText] = useState('');
  // The aisle for the next extra; empty guesses it from the name.
  const [extraCategory, setExtraCategory] = useState<IngredientCategory | ''>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [showHad, setShowHad] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);

  useEffect(() => {
    if (!data) return;
    setOverrides((prev) => {
      const server = new Map([
        ...data.groups.flatMap((g) =>
          g.lines.flatMap((l) => [
            [lineKey(l.key), l.checked] as const,
            [haveKey(l.key), l.have] as const,
            [stapleKey(l.key), l.staple] as const,
            [removedKey(l.key), l.removed] as const,
          ]),
        ),
        ...data.extras.map((e) => [extraKey(e.id), e.checked] as const),
      ]);
      const next = new Map([...prev].filter(([k, v]) => server.has(k) && server.get(k) !== v));
      return next.size === prev.size ? prev : next;
    });
  }, [data]);

  const run = async (key: string | null, checked: boolean, write: () => Promise<unknown>) => {
    if (key) setOverrides((prev) => new Map(prev).set(key, checked));
    setActionError(null);
    try {
      await write();
    } catch (err) {
      if (key) setOverrides((prev) => new Map([...prev].filter(([k]) => k !== key)));
      setActionError(err instanceof Error ? err.message : 'That didn’t save.');
    }
    invalidateAll();
  };

  const isChecked = (key: string, server: boolean) => overrides.get(key) ?? server;
  const toggleLine = (l: ShoppingLine) => {
    const checked = !isChecked(lineKey(l.key), l.checked);
    run(lineKey(l.key), checked, () => put('/meals/shopping/checked', { start, key: l.key, checked }));
  };
  const setHave = (l: ShoppingLine, have: boolean) => run(haveKey(l.key), have, () => put('/meals/shopping/have', { start, key: l.key, have }));
  const setStaple = (l: ShoppingLine, staple: boolean) => run(stapleKey(l.key), staple, () => put('/meals/staples', { item: l.key, staple }));
  // Putting a staple back stops it being a staple, and clears this list's "have it" too.
  const putBack = (l: ShoppingLine) => {
    if (isChecked(stapleKey(l.key), l.staple)) setStaple(l, false);
    if (isChecked(haveKey(l.key), l.have)) setHave(l, false);
  };
  const setRemoved = (l: ShoppingLine, removed: boolean) => run(removedKey(l.key), removed, () => put('/meals/shopping/edit', { start, key: l.key, removed }));
  const removeExtra = (e: ShoppingExtra) => run(null, false, () => del(`/meals/shopping/extras/${e.id}`));
  const editLine = (l: ShoppingLine) =>
    openSheet((close) => (
      <ShoppingItemSheet
        text={l.custom ?? l.text}
        original={l.text}
        category={l.category}
        onSave={(text) => run(null, false, () => put('/meals/shopping/edit', { start, key: l.key, text }))}
        onCategory={(category) => run(null, false, () => put('/meals/shopping/edit', { start, key: l.key, category }))}
        onHave={() => setHave(l, true)}
        onRemove={() => setRemoved(l, true)}
        onClose={close}
      />
    ));
  const editExtra = (e: ShoppingExtra) =>
    openSheet((close) => (
      <ShoppingItemSheet
        text={e.text}
        category={e.category}
        onSave={(text) => text && run(null, false, () => put(`/meals/shopping/extras/${e.id}`, { text }))}
        onCategory={(category) => run(null, false, () => put(`/meals/shopping/extras/${e.id}`, { category }))}
        onRemove={() => removeExtra(e)}
        onClose={close}
      />
    ));
  const toggleExtra = (e: ShoppingExtra) => {
    const checked = !isChecked(extraKey(e.id), e.checked);
    run(extraKey(e.id), checked, () => put(`/meals/shopping/extras/${e.id}`, { checked }));
  };

  const addExtra = (e: FormEvent) => {
    e.preventDefault();
    const text = extraText.trim();
    if (!text) return;
    setExtraText('');
    setExtraCategory('');
    run(null, false, () => post('/meals/shopping/extras', { start, text, category: extraCategory || null }));
  };

  const has = (l: ShoppingLine) => hasLine(l, overrides);
  const isRemoved = (l: ShoppingLine) => isRemovedLine(l, overrides);
  const extras = data?.extras ?? [];
  // Each aisle's recipe lines, then the extras added to it.
  const groups = INGREDIENT_CATEGORIES.map((category) => ({
    category,
    lines: (data?.groups.find((g) => g.category === category)?.lines ?? []).filter((l) => !has(l) && !isRemoved(l)),
    extras: extras.filter((e) => e.category === category),
  })).filter((g) => g.lines.length || g.extras.length);
  const had = (data?.groups ?? []).flatMap((g) => g.lines.filter(has));
  const removed = (data?.groups ?? []).flatMap((g) => g.lines.filter(isRemoved));
  const counts = data ? remaining(data, overrides) : null;
  const empty = data && !groups.length && !extras.length && !had.length && !removed.length;

  return (
    <div className="shopping">
      <TripNav view={view} action={<AddToListButton start={first} />}>
        {counts && counts.total > 0 && (counts.left ? `${counts.left} of ${counts.total} to buy` : 'all done')}
      </TripNav>

      <div className="shopping-bar">
        <form className="shopping-add" onSubmit={addExtra}>
          <input
            className="search-input"
            enterKeyHint="done"
            placeholder="Add anything: coffee, soap…"
            value={extraText}
            maxLength={120}
            onChange={(e) => setExtraText(e.target.value)}
            aria-label="Add an item"
          />
          <select
            className="shopping-bar-button shopping-aisle"
            value={extraCategory}
            onChange={(e) => setExtraCategory(e.target.value as IngredientCategory | '')}
            aria-label="Aisle for the new item"
          >
            <option value="">Any aisle</option>
            {INGREDIENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <button className="nav-button strong shopping-bar-button" type="submit" disabled={!extraText.trim()}>
            Add
          </button>
        </form>
        <div className="shopping-tools">
          <select
            className="shopping-bar-button shopping-servings"
            value={data?.servings ?? ''}
            onChange={(e) => run(null, false, () => put('/meals/shopping/servings', { servings: e.target.value ? Number(e.target.value) : null }))}
            aria-label="Scale recipes to servings"
          >
            <option value="">{servingsLabel(null)}</option>
            {SERVING_CHOICES.map((n) => (
              <option key={n} value={n}>
                {servingsLabel(n)}
              </option>
            ))}
          </select>
          <a className="nav-button strong shopping-bar-button shopping-notes" href={NOTES_SHORTCUT_URL}>
            Send to Notes
          </a>
        </div>
      </div>

      {(actionError || (error && !data)) && <p className="sheet-error">{actionError ?? error}</p>}

      {empty ? (
        <div className="meals-soon">
          <span className="empty-title">Nothing to buy yet</span>
          <span className="empty-sub">Add anything in the box above, dinners planned or not. Planned dinners’ ingredients show up here too, merged into one list.</span>
          <button className="nav-button strong shopping-bar-button" onClick={() => go('meals?tab=week')}>
            Plan dinners
          </button>
        </div>
      ) : (
        <div className="shopping-groups">
          <div className="shopping-columns">
            {groups.map((g) => (
              <section key={g.category} className="shopping-group">
                <h3 className="shopping-group-title">{CATEGORY_LABELS[g.category]}</h3>
                {g.lines.map((l) => (
                  <ShoppingRow
                    key={l.key}
                    title={l.custom ?? itemTitle(l.item)}
                    amount={l.custom ? undefined : l.amounts.join(' + ')}
                    sub={sourcesText(l.sources)}
                    deal={offset >= 0 && deals?.items[l.item]?.[0] ? dealText(deals.items[l.item][0], names) : undefined}
                    checked={isChecked(lineKey(l.key), l.checked)}
                    onToggle={() => toggleLine(l)}
                    onEdit={() => editLine(l)}
                    onHave={() => setHave(l, true)}
                    onRemove={() => setRemoved(l, true)}
                  />
                ))}
                {g.extras.map((e) => (
                  <ShoppingRow
                    key={`extra-${e.id}`}
                    title={e.text}
                    checked={isChecked(extraKey(e.id), e.checked)}
                    onToggle={() => toggleExtra(e)}
                    onEdit={() => editExtra(e)}
                    onRemove={() => removeExtra(e)}
                  />
                ))}
              </section>
            ))}
            <OffList
              title="Already have"
              lines={had}
              open={showHad}
              onToggle={() => setShowHad((v) => !v)}
              onPutBack={putBack}
              isStaple={(l) => isChecked(stapleKey(l.key), l.staple)}
              onStaple={(l) => setStaple(l, true)}
            />
            <OffList title="Removed" lines={removed} open={showRemoved} onToggle={() => setShowRemoved((v) => !v)} onPutBack={(l) => setRemoved(l, false)} />
          </div>
          {loading && !data && <p className="empty-sub">Loading…</p>}
        </div>
      )}
    </div>
  );
}

/**
 * A folded card of lines taken off the list ("Already have", "Removed"), each with Put back. With `onStaple`, lines
 * that aren't pantry staples yet also get Always, and staples say so.
 */
function OffList({
  title,
  lines,
  open,
  onToggle,
  onPutBack,
  isStaple = () => false,
  onStaple,
}: {
  title: string;
  lines: ShoppingLine[];
  open: boolean;
  onToggle: () => void;
  onPutBack: (l: ShoppingLine) => void;
  isStaple?: (l: ShoppingLine) => boolean;
  onStaple?: (l: ShoppingLine) => void;
}) {
  if (!lines.length) return null;
  return (
    <section className="shopping-group shopping-had">
      <button className="shopping-group-title shopping-had-toggle" onClick={onToggle} aria-expanded={open}>
        {title} · {lines.length}
        <span className="shopping-had-action">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open &&
        lines.map((l) => {
          const name = l.custom ?? itemTitle(l.item);
          const staple = isStaple(l);
          return (
            <div key={l.key} className="shopping-row had">
              <span className="shopping-row-text">
                <span className="shopping-row-title">{name}</span>
                {staple && <span className="shopping-row-sub">Always have</span>}
              </span>
              {onStaple && !staple && (
                <button className="nav-button shopping-row-remove soft" onClick={() => onStaple(l)} aria-label={`Always have ${name}: keep it off every list`}>
                  Always
                </button>
              )}
              <button className="nav-button shopping-row-remove soft" onClick={() => onPutBack(l)} aria-label={`Put ${name} back on the list`}>
                Put back
              </button>
            </div>
          );
        })}
    </section>
  );
}

/** One item to buy. On a phone only Edit shows beside it, leaving room for the name; Have it and Remove are in its sheet. */
function ShoppingRow({
  title,
  amount,
  sub,
  deal,
  checked,
  onToggle,
  onEdit,
  onHave,
  onRemove,
}: {
  title: string;
  amount?: string;
  sub?: string;
  /** This week's deal for the item: "X Store: $1.99 Per Lb., Fresh Family Pack Chicken Breasts". */
  deal?: string;
  checked: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onHave?: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={`shopping-row${checked ? ' done' : ''}`}>
      <button className="shopping-row-main" role="checkbox" aria-checked={checked} onClick={onToggle}>
        <span className="chore-check" aria-hidden="true">
          <CheckIcon size={24} strokeWidth={3} />
        </span>
        <span className="shopping-row-text">
          <span className="shopping-row-title">
            {title}
            {amount && <span className="shopping-row-amount"> {amount}</span>}
          </span>
          {sub && <span className="shopping-row-sub">{sub}</span>}
          {deal && <span className="shopping-row-deal">{deal}</span>}
        </span>
      </button>
      <button className="nav-button shopping-row-remove shopping-row-edit soft" onClick={onEdit} aria-label={`Edit ${title}`}>
        Edit
      </button>
      {onHave && (
        <button className="nav-button shopping-row-remove shopping-row-wide soft" onClick={onHave} aria-label={`Have it: take ${title} off the list`}>
          Have it
        </button>
      )}
      <button className="nav-button shopping-row-remove shopping-row-wide" onClick={onRemove} aria-label={`Remove ${title}`}>
        Remove
      </button>
    </div>
  );
}
