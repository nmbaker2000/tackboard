import { describe, expect, it } from 'vitest';
import type { ShoppingLine } from '../../../../shared/shopping.ts';
import { extraKey, haveKey, itemTitle, lineKey, stapleKey, remaining, removedKey, servingsLabel, sourcesText } from './shopping.ts';

const line = (key: string, checked: boolean, have = false, staple = false): ShoppingLine => ({
  key,
  item: key,
  category: 'produce',
  amounts: [],
  text: key,
  sources: [],
  checked,
  have,
  staple,
  custom: null,
  removed: false,
});

describe('sourcesText', () => {
  it('names each dinner once with its days', () => {
    expect(
      sourcesText([
        { date: '2026-10-19', recipeId: 1, recipeName: 'Tacos' },
        { date: '2026-10-22', recipeId: 2, recipeName: 'Chili' },
        { date: '2026-10-24', recipeId: 1, recipeName: 'Tacos' },
      ]),
    ).toBe('Tacos (Mon, Sat) · Chili (Thu)');
    expect(sourcesText([])).toBe('');
  });
});

describe('remaining', () => {
  const list = { groups: [{ category: 'produce' as const, lines: [line('onion', false), line('garlic', true), line('salt', false, true), line('oil', false, false, true)] }], extras: [{ id: 4, text: 'Coffee', checked: false, category: 'pantry' as const }] };

  it('counts what is left to buy', () => {
    expect(remaining(list)).toEqual({ left: 2, total: 3 });
  });

  it('applies ticks still on their way to the server', () => {
    expect(remaining(list, new Map([[lineKey('onion'), true], [extraKey(4), true], [lineKey('garlic'), false]]))).toEqual({ left: 1, total: 3 });
  });

  it('leaves out what the house already has, including taps on their way', () => {
    expect(remaining(list, new Map([[haveKey('onion'), true], [haveKey('salt'), false]]))).toEqual({ left: 2, total: 3 });
    expect(remaining(list, new Map([[stapleKey('oil'), false], [stapleKey('garlic'), true]]))).toEqual({ left: 3, total: 3 });
  });

  it('leaves out removed lines, including taps on their way', () => {
    expect(remaining(list, new Map([[removedKey('onion'), true]]))).toEqual({ left: 1, total: 2 });
    expect(remaining({ ...list, groups: [{ category: 'produce', lines: [{ ...line('leek', false), removed: true }] }] })).toEqual({ left: 1, total: 1 });
  });
});

describe('labels', () => {
  it('capitalises the item', () => {
    expect(itemTitle('ground beef')).toBe('Ground beef');
  });

  it('says how the amounts are scaled', () => {
    expect(servingsLabel(null)).toBe('Amounts as written');
    expect(servingsLabel(4)).toBe('Cooking for 4');
  });
});
