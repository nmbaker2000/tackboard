import { describe, expect, it } from 'vitest';
import type { Recipe } from '../../../../shared/meals.ts';
import type { DealStoreInfo } from '../../../../shared/deals.ts';
import { badgeText, dealsFooter, dealText, missingConfigText, sortRecipes } from './deals.ts';

const recipe = (id: number, name: string): Recipe => ({ id, name, ingredients: [], steps: [], tags: [], parsedFrom: 'manual', createdAt: '', updatedAt: '' });
const recipes = [recipe(1, 'Chili'), recipe(2, 'Pot roast'), recipe(3, 'Tacos'), recipe(4, 'Burgers')];
const names = { xstore: 'X Store', corner: 'Corner Market' };
const chuck = { store: 'corner' as const, title: 'Corner Market Choice Reserve Boneless Beef Chuck Roast', priceText: '$6.98/lb' };
const carrots = { store: 'xstore' as const, title: 'Organic Baby Peeled Carrots', priceText: '$1.39 Per 16-oz. Bag' };

describe('deals in the catalogue', () => {
  const deals = {
    recipes: {
      2: { score: 4, items: [{ item: 'beef chuck roast', deals: [chuck] }, { item: 'carrot', deals: [carrots, { ...carrots, store: 'corner' as const }] }] },
      3: { score: 1, items: [{ item: 'carrot', deals: [carrots] }] },
    },
  };

  it('sorts "Good this week" by score, then name', () => {
    expect(sortRecipes(recipes, 'deals', deals).map((r) => r.name)).toEqual(['Pot roast', 'Tacos', 'Burgers', 'Chili']);
    expect(sortRecipes(recipes, 'name', deals)).toBe(recipes);
    expect(sortRecipes(recipes, 'deals', null)).toBe(recipes);
  });

  it('names the items and stores on the badge', () => {
    expect(badgeText(deals.recipes[2], names)).toBe('Beef chuck roast (Corner Market) · Carrot (X Store, Corner Market)');
  });

  it('falls back to the store id for a store the server no longer lists', () => {
    expect(dealText({ ...carrots, store: 'gone' }, names)).toBe('gone: $1.39 Per 16-oz. Bag, Organic Baby Peeled Carrots');
  });

  it('shows a deal with its store, price and loyalty price', () => {
    expect(dealText(carrots, names)).toBe('X Store: $1.39 Per 16-oz. Bag, Organic Baby Peeled Carrots');
    expect(dealText({ ...chuck, loyaltyPriceText: '$5.98 with card' }, names)).toBe('Corner Market: $6.98/lb ($5.98 with card), Corner Market Choice Reserve Boneless Beef Chuck Roast');
  });
});

describe('deals in Settings', () => {
  const xstore: DealStoreInfo = { id: 'xstore', name: 'X Store', schedule: 'Wednesday mornings', configured: true, config: [{ env: 'XSTORE_STORE_ID', description: "your X Store's store number", required: true, set: true }] };
  const corner: DealStoreInfo = {
    id: 'corner',
    name: 'Corner Market',
    schedule: 'once a day',
    configured: false,
    config: [
      { env: 'CORNER_STORE_ID', description: "your Corner Market's store number", required: true, set: false },
      { env: 'CORNER_POSTAL_CODE', description: "your Corner Market's ZIP code", required: false, set: false },
    ],
  };

  it('names every store and when it is checked', () => {
    expect(dealsFooter([xstore, corner])).toBe('This week’s deals at your X Store and Corner Market, matched to your recipes. X Store is checked Wednesday mornings and Corner Market once a day.');
    expect(dealsFooter([xstore, corner, { ...xstore, id: 'third', name: 'Third Store', schedule: 'on Sundays' }])).toMatch(/your X Store, Corner Market and Third Store, .* X Store is checked Wednesday mornings, Corner Market once a day and Third Store on Sundays\.$/);
    // None in the list, as Tackboard comes: say where to start.
    expect(dealsFooter([])).toMatch(/doesn’t come with any stores.*docs\/adding-a-grocery-store\.md/);
    expect(dealsFooter(undefined)).toBe('This week’s deals at your grocery stores, matched to your recipes.');
  });

  it('says what a store still needs in data/.env, required values only', () => {
    expect(missingConfigText(xstore)).toBeNull();
    expect(missingConfigText(corner)).toBe("Add CORNER_STORE_ID (your Corner Market's store number) to data/.env on the server, then restart it.");
  });
});
