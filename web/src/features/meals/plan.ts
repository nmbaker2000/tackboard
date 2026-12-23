import { addDays, format, startOfDay, startOfWeek } from 'date-fns';
import type { MealPlanResponse, NewPlannedMeal, PlannedMeal } from '../../../../shared/meals.ts';
import { useQuery } from '../../api.ts';
import { ymd } from '../../dates.ts';

const PLAN_POLL_MS = 5 * 60_000;

/** Planned dinners from `start` (inclusive) to `end` (exclusive day). */
export function useMealPlan(start: Date, end: Date) {
  const q = useQuery<MealPlanResponse>(`/meals/plan?start=${ymd(start)}&end=${ymd(end)}`, PLAN_POLL_MS);
  return { ...q, meals: q.data?.meals ?? [] };
}

/** The Monday of the week `day` is in. The dinner plan runs Monday to Sunday, whatever the calendar's week does. */
export const mondayOf = (day: Date) => startOfWeek(startOfDay(day), { weekStartsOn: 1 });

export type PlanDay = { day: Date; date: string; meal?: PlannedMeal };

/** One row per day from `start`, each with its dinner if one is planned. */
export function planDays(start: Date, days: number, meals: PlannedMeal[]): PlanDay[] {
  const byDate = mealsByDate(meals);
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(start, i);
    const date = ymd(day);
    return { day, date, meal: byDate.get(date) };
  });
}

export const mealsByDate = (meals: PlannedMeal[]) => new Map(meals.map((m) => [m.date, m]));

/** "Oct 19 – 25" for `days` days from `start`, or "Oct 26 – Nov 1" across a month. */
export function rangeTitle(start: Date, days: number) {
  const last = addDays(start, days - 1);
  if (days === 1) return format(start, 'MMM d');
  return `${format(start, 'MMM d')} – ${format(last, start.getMonth() === last.getMonth() ? 'd' : 'MMM d')}`;
}

/** What's for dinner: the recipe's name or the free text. A recipe deleted from the catalogue leaves "Deleted recipe". */
export function mealTitle(m: PlannedMeal) {
  return m.recipeName ?? m.freeText ?? 'Deleted recipe';
}

/** "Tacos · Sam cooking", or just "Tacos". */
export function dinnerText(m: PlannedMeal, cookName?: string) {
  return cookName ? `${mealTitle(m)} · ${cookName} cooking` : mealTitle(m);
}

/** The body for PUT `/meals/plan/:date`: a picked recipe wins over typed text. Neither clears the day. */
export function planBody(recipeId: number | undefined, text: string, cookPersonId: string): NewPlannedMeal {
  const freeText = text.trim();
  return {
    ...(recipeId != null ? { recipeId } : freeText ? { freeText } : {}),
    ...(cookPersonId ? { cookPersonId } : {}),
  };
}
