import { format } from 'date-fns';
import { useState } from 'react';
import type { PlannedMeal } from '../../../../shared/meals.ts';
import { del, invalidateAll, put } from '../../api.ts';
import { Group, Row } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useAppData } from '../../data.tsx';
import { useShell } from '../../shell.tsx';
import { mealTitle, planBody } from './plan.ts';
import { describeRecipe, filterRecipes, useRecipes } from './recipes.ts';
import { openRecipeSheet } from './sheets.tsx';

const QUICK = ['Leftovers', 'Eating out'];
const MAX_MATCHES = 8;

/** Plan one day's dinner: a recipe from the catalogue or free text, plus who's cooking. */
export function DinnerSheet({ day, date, meal, onClose }: { day: Date; date: string; meal?: PlannedMeal; onClose: () => void }) {
  const shell = useShell();
  const { people } = useAppData();
  const { recipes } = useRecipes();
  const [recipeId, setRecipeId] = useState(meal?.recipeId);
  const [text, setText] = useState(meal?.freeText ?? '');
  const [cook, setCook] = useState(meal?.cookPersonId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picked = recipeId != null ? recipes.find((r) => r.id === recipeId) : undefined;
  const pickedName = picked?.name ?? (meal && recipeId === meal.recipeId ? mealTitle(meal) : 'Recipe');
  // Typing a recipe's exact name counts as picking it.
  const exact = recipeId == null ? recipes.find((r) => r.name.toLowerCase() === text.trim().toLowerCase()) : undefined;
  const matches = filterRecipes(recipes, text).slice(0, MAX_MATCHES);
  const body = planBody(recipeId ?? exact?.id, text, cook);
  const canSave = body.recipeId != null || Boolean(body.freeText);

  const run = async (action: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await action();
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };
  const save = () => run(() => put(`/meals/plan/${date}`, body));
  const clear = () => run(() => del(`/meals/plan/${date}`));

  const pick = (id: number) => {
    setRecipeId(id);
    setText('');
  };

  return (
    <Sheet
      title={`${format(day, 'EEEE')}’s Dinner`}
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={saving || !canSave}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      }
    >
      {recipeId != null ? (
        <Group>
          <Row label={pickedName}>
            <span className="dinner-pick-actions">
              {picked && (
                <button className="text-button" onClick={() => openRecipeSheet(shell, picked)}>
                  View
                </button>
              )}
              <button className="text-button" onClick={() => setRecipeId(undefined)}>
                Change
              </button>
            </span>
          </Row>
        </Group>
      ) : (
        <>
          <Group footer={recipes.length ? 'Pick a recipe, or type anything else.' : 'Type what’s for dinner. Recipes you add to the catalogue show up here.'}>
            <input
              className="row-input title-input"
              enterKeyHint="done"
              placeholder={recipes.length ? 'Search recipes or type a dinner' : 'What’s for dinner?'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={120}
              autoFocus={!meal}
              aria-label="Dinner"
            />
            <Row>
              <div className="pill-choices dinner-quick">
                {QUICK.map((q) => (
                  <button key={q} className={`pill-choice${text === q ? ' on' : ''}`} onClick={() => setText(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </Row>
          </Group>
          {matches.length > 0 && (
            <Group header={text.trim() ? 'Matching recipes' : 'Recipes'}>
              {matches.map((r) => (
                <button key={r.id} className={`row dinner-recipe${exact?.id === r.id ? ' on' : ''}`} onClick={() => pick(r.id)}>
                  <span className="dinner-recipe-name">{r.name}</span>
                  <span className="row-value">{describeRecipe(r)}</span>
                </button>
              ))}
            </Group>
          )}
        </>
      )}

      <Group>
        <Row label="Cooking">
          <div className="pill-choices">
            <button className={`pill-choice${cook === '' ? ' on' : ''}`} onClick={() => setCook('')}>
              Not set
            </button>
            {people.map((p) => (
              <button key={p.id} className={`pill-choice${cook === p.id ? ' on' : ''}`} style={{ ['--choice-color' as string]: p.color }} onClick={() => setCook(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </Row>
      </Group>

      {meal && (
        <Group>
          <button className="row-button destructive" onClick={clear} disabled={saving}>
            Clear {format(day, 'EEEE')}
          </button>
        </Group>
      )}
      {error && <p className="sheet-error">{error}</p>}
    </Sheet>
  );
}
