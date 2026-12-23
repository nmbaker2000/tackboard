import { addDays, format, isSameDay } from 'date-fns';
import { Avatar } from '../../components/EventItem.tsx';
import { useAppData } from '../../data.tsx';
import { useShell } from '../../shell.tsx';
import { openDinnerSheet } from './dinner.tsx';
import { mealTitle, planDays, useMealPlan } from './plan.ts';
import { AddToListButton } from './sheets.tsx';
import { TripNav, useTripView } from './trip.tsx';

/** One dinner a day across the shopping trip (a week unless the family picks other dates). Tap a day to plan, change or clear it. */
export function WeekTab() {
  const shell = useShell();
  const { now } = shell;
  const { personById } = useAppData();
  const view = useTripView();
  const { start, days } = view;
  const { meals, loading, error } = useMealPlan(start, addDays(start, days));
  const week = planDays(start, days, meals);
  const planned = week.filter((d) => d.meal).length;

  return (
    <div className="week-plan">
      <TripNav view={view} action={<AddToListButton start={start} />}>
        {!loading && (planned ? `${planned} of ${days} planned` : 'nothing planned')}
      </TripNav>

      <div className="week-plan-days">
        {week.map(({ day, date, meal }) => {
          const cook = personById(meal?.cookPersonId);
          return (
            <button key={date} className={`week-plan-day${isSameDay(day, now) ? ' is-today' : ''}`} onClick={() => openDinnerSheet(shell, date, meal)}>
              <span className="week-plan-date">
                <span className="week-plan-weekday">{format(day, 'EEE')}</span>
                <span className="week-plan-num">{format(day, 'd')}</span>
              </span>
              {meal ? (
                <span className="week-plan-meal">
                  <span className="week-plan-title">{mealTitle(meal)}</span>
                  {cook && <span className="week-plan-sub">{cook.name} cooking</span>}
                </span>
              ) : (
                <span className="week-plan-meal empty">Tap to plan dinner</span>
              )}
              {meal?.cookPersonId && <Avatar personId={meal.cookPersonId} size={34} />}
            </button>
          );
        })}
      </div>
      {error && !meals.length && <p className="sheet-error">{error}</p>}
    </div>
  );
}
