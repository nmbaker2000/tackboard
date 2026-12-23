import type { Recipe } from '../../../../shared/meals.ts';
import type { ImportedRecipe } from '../../../../shared/mealImport.ts';
import { useShell, type Shell } from '../../shell.tsx';
import { ImportSheet } from './ImportSheet.tsx';
import { RecipeSheet } from './RecipeSheet.tsx';
import { ShoppingAddSheet } from './ShoppingAddSheet.tsx';

/** Edits `recipe`, or adds a new one without it (from an imported `draft`, if given). */
export const openRecipeSheet = (shell: Shell, recipe?: Recipe, draft?: ImportedRecipe) =>
  shell.openSheet((close) => <RecipeSheet recipe={recipe} imported={draft} onClose={close} />);

/** Asks for a link, then opens the imported draft in the recipe sheet. */
export const openImportSheet = (shell: Shell) =>
  shell.openSheet((close) => (
    <ImportSheet
      onClose={close}
      onDraft={(draft) => {
        close();
        openRecipeSheet(shell, undefined, draft);
      }}
    />
  ));

/** Adds to the shopping list for the trip starting `start`, or the current trip without it. */
export const openShoppingAddSheet = (shell: Shell, start?: Date) => shell.openSheet((close) => <ShoppingAddSheet start={start} onClose={close} />);

/** The Add to List button beside the dates, on the Dinners and Shopping List tabs: adds to the dates on screen. */
export function AddToListButton({ start }: { start: Date }) {
  const shell = useShell();
  return (
    <button className="pill-choice trip-dates" onClick={() => openShoppingAddSheet(shell, start)}>
      Add to List
    </button>
  );
}

export function useRecipeActions() {
  const shell = useShell();
  return {
    edit: (recipe: Recipe) => openRecipeSheet(shell, recipe),
    add: () => openRecipeSheet(shell),
    importUrl: () => openImportSheet(shell),
  };
}
