import { useState } from 'react';
import { INGREDIENT_CATEGORIES, type IngredientCategory, type NewRecipe, type Recipe } from '../../../../shared/meals.ts';
import type { ImportedRecipe } from '../../../../shared/mealImport.ts';
import { del, invalidateAll, post, put } from '../../api.ts';
import { Group, Row } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { hostOf, useImport } from './importer.ts';
import { draftProblem, emptyIngredient, fromDraft, openableUrl, toDraft, type IngredientDraft, type RecipeDraft } from './recipes.ts';

const CATEGORY_LABELS: Record<IngredientCategory, string> = {
  produce: 'Produce',
  meat: 'Meat',
  dairy: 'Dairy',
  pantry: 'Pantry',
  frozen: 'Frozen',
  bakery: 'Bakery',
  other: 'Other',
};

// Suggestions only: any unit can be typed.
const UNITS = ['g', 'kg', 'ml', 'l', 'count', 'cup', 'tbsp', 'tsp', 'oz', 'lb', 'can', 'clove', 'pinch'];

const withLine = (d: RecipeDraft) => (d.ingredients.length ? d : { ...d, ingredients: [emptyIngredient()] });

/** Add a recipe (no `recipe`, or an `imported` draft to check) or edit / delete an existing one. */
export function RecipeSheet({ recipe, imported, onClose }: { recipe?: Recipe; imported?: ImportedRecipe; onClose: () => void }) {
  // What the form started from; saving keeps its image, tags and source (an import's, after a re-import).
  const [base, setBase] = useState<NewRecipe | undefined>(imported ?? recipe);
  const [draft, setDraft] = useState<RecipeDraft>(() => withLine(toDraft(imported ?? recipe)));
  const [importedFrom, setImportedFrom] = useState(imported ? hostOf(imported.videoUrl ?? imported.sourceUrl) || 'the link' : null);
  const reimport = useImport();
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof RecipeDraft>(key: K, value: RecipeDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  // Editing any field of a line drops its original wording, so the saved line matches what's shown.
  const setIngredient = (index: number, change: Partial<IngredientDraft>) =>
    setDraft((d) => ({ ...d, ingredients: d.ingredients.map((i, n) => (n === index ? { ...i, ...change, raw: undefined } : i)) }));
  const removeIngredient = (index: number) => setDraft((d) => ({ ...d, ingredients: d.ingredients.filter((_, n) => n !== index) }));
  const setStep = (index: number, text: string) => setDraft((d) => ({ ...d, steps: d.steps.map((s, n) => (n === index ? text : s)) }));
  const removeStep = (index: number) => setDraft((d) => ({ ...d, steps: d.steps.filter((_, n) => n !== index) }));

  const sourceLink = openableUrl(draft.sourceUrl);
  const videoLink = openableUrl(draft.videoUrl);

  const save = async () => {
    const problem = draftProblem(draft);
    if (problem) return setError(problem);
    setError(null);
    setSaving(true);
    try {
      const body = fromDraft(draft, base);
      if (recipe) await put<Recipe>(`/meals/recipes/${recipe.id}`, body);
      else await post<Recipe>('/meals/recipes', body);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  const runReimport = async () => {
    if (!recipe) return;
    const result = await reimport.run(`/meals/recipes/${recipe.id}/reimport`);
    if (!result) return;
    setBase(result);
    setDraft(withLine(toDraft(result)));
    setImportedFrom(hostOf(result.sourceUrl ?? result.videoUrl) || 'the link');
    setConfirming(false);
  };

  const remove = async () => {
    if (!recipe) return;
    if (!confirming) return setConfirming(true);
    setSaving(true);
    try {
      await del(`/meals/recipes/${recipe.id}`);
      invalidateAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title={recipe ? 'Edit Recipe' : imported ? 'Imported Recipe' : 'New Recipe'}
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={save} disabled={saving || Boolean(reimport.status) || !draft.name.trim()}>
          {saving ? 'Saving…' : recipe ? 'Save' : 'Add'}
        </button>
      }
    >
      {/* At the top: the sheet scrolls, and a message at the bottom would go unseen. */}
      {error && <p className="sheet-error meals-error">{error}</p>}
      {importedFrom && (
        <p className="import-note">
          Imported from {importedFrom}. Check the amounts and steps, then tap {recipe ? 'Save' : 'Add'}.
        </p>
      )}
      <Group>
        <input className="row-input title-input" placeholder="Recipe name" value={draft.name} onChange={(e) => set('name', e.target.value)} autoFocus={!recipe} maxLength={120} />
        <Row label="Serves">
          <input className="picker meals-number" inputMode="numeric" placeholder="–" value={draft.servings} onChange={(e) => set('servings', e.target.value)} aria-label="Serves" />
        </Row>
      </Group>

      <Group header="Ingredients" footer="Amount, unit, then the item: “1 1/2 · cup · yellow onion”.">
        {draft.ingredients.map((ing, n) => (
          <div key={n} className="row ingredient-row">
            <input className="picker ingredient-qty" inputMode="decimal" placeholder="Qty" value={ing.quantity} onChange={(e) => setIngredient(n, { quantity: e.target.value })} aria-label={`Ingredient ${n + 1} amount`} />
            <input className="picker ingredient-unit" list="meals-units" placeholder="Unit" value={ing.unit} onChange={(e) => setIngredient(n, { unit: e.target.value })} aria-label={`Ingredient ${n + 1} unit`} />
            <input className="picker ingredient-item" placeholder="Item" value={ing.item} onChange={(e) => setIngredient(n, { item: e.target.value })} aria-label={`Ingredient ${n + 1} item`} maxLength={120} />
            <select className="row-select ingredient-category" value={ing.category} onChange={(e) => setIngredient(n, { category: e.target.value as IngredientCategory })} aria-label={`Ingredient ${n + 1} category`}>
              {INGREDIENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <button className="line-remove" onClick={() => removeIngredient(n)} aria-label={`Remove ingredient ${n + 1}`}>
              −
            </button>
          </div>
        ))}
        <button className="row-button" onClick={() => setDraft((d) => ({ ...d, ingredients: [...d.ingredients, emptyIngredient()] }))}>
          Add Ingredient
        </button>
      </Group>
      <datalist id="meals-units">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      <Group header="Steps">
        {draft.steps.map((step, n) => (
          <div key={n} className="row step-row">
            <span className="step-number">{n + 1}</span>
            <textarea className="row-textarea" rows={2} placeholder="What to do" value={step} onChange={(e) => setStep(n, e.target.value)} aria-label={`Step ${n + 1}`} />
            <button className="line-remove" onClick={() => removeStep(n)} aria-label={`Remove step ${n + 1}`}>
              −
            </button>
          </div>
        ))}
        <button className="row-button" onClick={() => set('steps', [...draft.steps, ''])}>
          Add Step
        </button>
      </Group>

      <Group header="Links" footer="Links only: the video stays on TikTok, YouTube or wherever it lives.">
        <Row label="Recipe page">
          <input type="url" className="picker meals-link" placeholder="https://…" value={draft.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} aria-label="Recipe page link" />
        </Row>
        {sourceLink && (
          <a className="row-button" href={sourceLink} target="_blank" rel="noopener noreferrer">
            Open Recipe Page ↗
          </a>
        )}
        <Row label="Video">
          <input type="url" className="picker meals-link" placeholder="https://…" value={draft.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} aria-label="Video link" />
        </Row>
        {videoLink && (
          <a className="row-button" href={videoLink} target="_blank" rel="noopener noreferrer">
            Watch Video ↗
          </a>
        )}
        {recipe && (recipe.sourceUrl || recipe.videoUrl) &&
          (reimport.status ? (
            <div className="row import-waiting-row" role="status" aria-live="polite">
              <span className="import-spinner small" aria-hidden="true" />
              <span>{reimport.status}</span>
            </div>
          ) : (
            <button className="row-button" onClick={runReimport} disabled={saving}>
              Re-import from Link
            </button>
          ))}
      </Group>
      {reimport.error && <p className="sheet-error meals-error">{reimport.error}</p>}

      <Group header="Notes">
        <textarea className="row-textarea notes" rows={3} placeholder="Swaps, what the kids think, how long it really takes…" value={draft.notes} onChange={(e) => set('notes', e.target.value)} aria-label="Notes" />
      </Group>

      {recipe && (
        <Group>
          <button className={`row-button destructive${confirming ? ' confirming' : ''}`} onClick={remove} disabled={saving}>
            {confirming ? 'Tap Again to Delete' : 'Delete Recipe'}
          </button>
        </Group>
      )}
    </Sheet>
  );
}
