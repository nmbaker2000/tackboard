import { describe, expect, it } from 'vitest';
import { dinnerText, mealTitle, mondayOf, planBody, planDays, rangeTitle } from './plan.ts';

const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);

describe('mondayOf', () => {
  it('goes back to Monday, and keeps Sunday in the week before', () => {
    expect(mondayOf(local(2026, 10, 21, 18))).toEqual(local(2026, 10, 19));
    expect(mondayOf(local(2026, 10, 19, 7))).toEqual(local(2026, 10, 19));
    expect(mondayOf(local(2026, 10, 25, 23))).toEqual(local(2026, 10, 19));
  });
});

describe('planDays', () => {
  it('gives each day from the start with its dinner', () => {
    expect(planDays(local(2026, 10, 22), 11, []).map((d) => d.date).at(-1)).toBe('2026-11-01');
    const week = planDays(local(2026, 10, 19), 7, [
      { date: '2026-10-18', freeText: 'last week' },
      { date: '2026-10-20', recipeId: 3, recipeName: 'Tacos' },
      { date: '2026-10-25', freeText: 'out' },
    ]);
    expect(week.map((d) => d.date)).toEqual(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
    expect(week.map((d) => d.meal && mealTitle(d.meal))).toEqual([undefined, 'Tacos', undefined, undefined, undefined, undefined, 'out']);
  });
});

describe('rangeTitle', () => {
  it('names the month once, or both across a month', () => {
    expect(rangeTitle(local(2026, 10, 19), 7)).toBe('Oct 19 – 25');
    expect(rangeTitle(local(2026, 10, 26), 7)).toBe('Oct 26 – Nov 1');
    expect(rangeTitle(local(2026, 10, 22), 11)).toBe('Oct 22 – Nov 1');
    expect(rangeTitle(local(2026, 10, 22), 1)).toBe('Oct 22');
  });
});

describe('dinnerText', () => {
  it('adds the cook when there is one', () => {
    expect(dinnerText({ date: '2026-10-21', recipeId: 1, recipeName: 'Tacos' }, 'Sam')).toBe('Tacos · Sam cooking');
    expect(dinnerText({ date: '2026-10-21', freeText: 'leftovers' })).toBe('leftovers');
  });

  it('names a recipe that was deleted', () => {
    expect(mealTitle({ date: '2026-10-21' })).toBe('Deleted recipe');
  });
});

describe('planBody', () => {
  it('prefers the picked recipe over typed text', () => {
    expect(planBody(4, 'tac', 'alex')).toEqual({ recipeId: 4, cookPersonId: 'alex' });
  });

  it('saves trimmed free text, and nothing to clear the day', () => {
    expect(planBody(undefined, '  out ', '')).toEqual({ freeText: 'out' });
    expect(planBody(undefined, '  ', 'sam')).toEqual({ cookPersonId: 'sam' });
  });
});
