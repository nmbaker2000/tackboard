import { describe, expect, it } from 'vitest';
import { kitchenAmount } from './units.ts';

describe('kitchenAmount', () => {
  it('shows small volumes as teaspoons and tablespoons', () => {
    expect(kitchenAmount(4.93, 'ml')).toEqual({ quantity: '1', unit: 'tsp' });
    expect(kitchenAmount(2.46, 'ml')).toEqual({ quantity: '1/2', unit: 'tsp' });
    expect(kitchenAmount(0.62, 'ml')).toEqual({ quantity: '1/8', unit: 'tsp' });
    expect(kitchenAmount(15, 'ml')).toEqual({ quantity: '1', unit: 'tbsp' });
    expect(kitchenAmount(22.18, 'ml')).toEqual({ quantity: '1 1/2', unit: 'tbsp' });
  });

  it('shows larger volumes as cups, including thirds', () => {
    expect(kitchenAmount(300, 'ml')).toEqual({ quantity: '1 1/4', unit: 'cup' });
    expect(kitchenAmount(236.59, 'ml')).toEqual({ quantity: '1', unit: 'cup' });
    expect(kitchenAmount(354.88, 'ml')).toEqual({ quantity: '1 1/2', unit: 'cup' });
    expect(kitchenAmount(78.86, 'ml')).toEqual({ quantity: '1/3', unit: 'cup' });
    expect(kitchenAmount(59.15, 'ml')).toEqual({ quantity: '1/4', unit: 'cup' });
  });

  it('shows weights as pounds or ounces', () => {
    expect(kitchenAmount(454, 'g')).toEqual({ quantity: '1', unit: 'lb' });
    expect(kitchenAmount(680.39, 'g')).toEqual({ quantity: '1 1/2', unit: 'lb' });
    expect(kitchenAmount(226.8, 'g')).toEqual({ quantity: '1/2', unit: 'lb' });
    expect(kitchenAmount(85.05, 'g')).toEqual({ quantity: '3', unit: 'oz' });
  });

  it('keeps amounts that are not a tidy kitchen measure', () => {
    expect(kitchenAmount(330, 'ml')).toEqual({ quantity: '330', unit: 'ml' });
    expect(kitchenAmount(1000, 'g')).toEqual({ quantity: '1000', unit: 'g' });
    expect(kitchenAmount(1.234, 'g')).toEqual({ quantity: '1.23', unit: 'g' });
  });

  it('leaves other units alone and hides "count"', () => {
    expect(kitchenAmount(2, 'can')).toEqual({ quantity: '2', unit: 'can' });
    expect(kitchenAmount(3, 'count')).toEqual({ quantity: '3', unit: '' });
    expect(kitchenAmount(undefined, undefined)).toEqual({ quantity: '', unit: '' });
  });
});
