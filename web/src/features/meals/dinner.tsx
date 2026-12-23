import type { PlannedMeal, Recipe } from '../../../../shared/meals.ts';
import { api } from '../../api.ts';
import { Avatar } from '../../components/EventItem.tsx';
import { useAppData } from '../../data.tsx';
import { parseYmd } from '../../dates.ts';
import { useShell, type Shell } from '../../shell.tsx';
import { DinnerSheet } from './DinnerSheet.tsx';
import { dinnerText } from './plan.ts';
import { openRecipeSheet } from './sheets.tsx';
import './plan.css';

/** Plan (or change) the dinner on `date`. */
export const openDinnerSheet = (shell: Shell, date: string, meal?: PlannedMeal) =>
  shell.openSheet((close) => <DinnerSheet day={parseYmd(date)} date={date} meal={meal} onClose={close} />);

/** Opens the planned recipe, or the day's dinner sheet when it's free text or the recipe is gone. */
async function openMeal(shell: Shell, meal: PlannedMeal) {
  if (meal.recipeId != null) {
    try {
      return openRecipeSheet(shell, await api<Recipe>(`/meals/recipes/${meal.recipeId}`));
    } catch {
      // Deleted or offline: fall through to the plan.
    }
  }
  openDinnerSheet(shell, meal.date, meal);
}

/** "Dinner: Tacos · Sam cooking", for the Today and Up Next widgets. Tap to open the recipe. */
export function DinnerLine({ meal }: { meal: PlannedMeal }) {
  const shell = useShell();
  const { personById } = useAppData();
  return (
    <button className="event-block dinner-line" style={{ ['--event-color' as string]: 'var(--orange)' }} onClick={() => openMeal(shell, meal)}>
      <span className="event-block-text">
        <span className="event-title">
          <span className="dinner-line-label">Dinner:</span> {dinnerText(meal, personById(meal.cookPersonId)?.name)}
        </span>
      </span>
      <Avatar personId={meal.cookPersonId} size={26} />
    </button>
  );
}
