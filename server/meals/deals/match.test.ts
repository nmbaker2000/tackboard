import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../../../shared/meals.ts';
import { dealsByItem, itemsKey, keywordMatches, normaliseTitle, recipeDeals, unplacedTitles, validateMatchAnswer, type CurrentDeal } from './match.ts';

const items = ['beef chuck roast', 'boneless skinless chicken breast', 'butter', 'carrot', 'chicken thigh', 'ground beef', 'potato', 'red bell pepper', 'salt', 'yellow onion'];

describe('keyword matching', () => {
  it('matches canonical items against deal titles, ignoring plurals, brands and descriptors', () => {
    expect(keywordMatches('Corner Market Choice Reserve Boneless Beef Chuck Roast', items)).toEqual(['beef chuck roast']);
    expect(keywordMatches('Fresh Family Pack Chicken Breasts', items)).toEqual(['boneless skinless chicken breast']);
    expect(keywordMatches('Fresh Chicken Drumsticks or Thighs', items)).toEqual(['chicken thigh']);
    expect(keywordMatches('Sweet Yellow Onions', items)).toEqual(['yellow onion']);
    expect(keywordMatches('Organic Baby Peeled Carrots', items)).toEqual(['carrot']);
    expect(keywordMatches('85% Lean, 15% Fat Fresh Ground Beef', items)).toEqual(['ground beef']);
  });

  it('leaves out titles that are a different product', () => {
    expect(keywordMatches('Corner Market Peanut Butter', items)).toEqual([]);
    expect(keywordMatches('Corner Market Instant Potatoes', items)).toEqual([]);
    expect(keywordMatches('Fresh Sweet Potatoes', items)).toEqual([]);
    expect(keywordMatches("Rastelli's Grass Fed Ground Beef Patties", items)).toEqual([]);
    expect(keywordMatches('Morton Sea Salt', items)).toEqual([]);
    // Claude gets these: the words don't line up.
    expect(keywordMatches('Hot House Red, Orange or Yellow Peppers', items)).toEqual([]);
  });

  it('normalises titles for the cache', () => {
    expect(normaliseTitle("Welch's Red Seedless Grapes")).toBe('welch red seedless grape');
  });
});

describe('claude matching', () => {
  const titles = ['Hot House Red, Orange or Yellow Peppers', 'Fresh Family Pack Chicken Breasts', 'Coca-Cola Soda'];

  it('sends only the deals keyword matching didn’t place and Claude hasn’t answered', () => {
    expect(unplacedTitles(titles, items, [])).toEqual(['hot house red orange or yellow pepper', 'coca cola soda']);
    const key = itemsKey(items);
    const cache = [
      { title: 'hot house red orange or yellow pepper', item: 'red bell pepper', itemsKey: key },
      { title: 'coca cola soda', item: '', itemsKey: key },
    ];
    expect(unplacedTitles(titles, items, cache)).toEqual([]);
    // A "none" answer is asked again once the ingredient list changes; a match is kept.
    expect(unplacedTitles(titles, [...items, 'tortilla'], cache)).toEqual(['coca cola soda']);
  });

  it('validates the answer and drops ingredient names it made up', () => {
    const asked = ['hot house red orange or yellow pepper', 'coca cola soda'];
    const answer = validateMatchAnswer({ matches: [{ deal: 1, items: ['red bell pepper', 'unicorn'] }] }, asked, items);
    expect([...answer]).toEqual([['hot house red orange or yellow pepper', ['red bell pepper']]]);
    expect(() => validateMatchAnswer({ matches: [{ deal: 7, items: [] }] }, asked, items)).toThrow(/from 1 to 2/);
    expect(() => validateMatchAnswer('nope', asked, items)).toThrow();
  });
});

describe('recipe deals', () => {
  const ing = (item: string, category: Ingredient['category']): Ingredient => ({ raw: item, item, category });
  const deals: CurrentDeal[] = [
    { store: 'corner', title: 'Corner Market Choice Reserve Boneless Beef Chuck Roast', priceText: '$6.98/lb', unitPrice: 6.98 },
    { store: 'xstore', title: 'Organic Baby Peeled Carrots', priceText: '$1.39 Per 16-oz. Bag', unitPrice: 1.39 },
    { store: 'corner', title: 'Hot House Red, Orange or Yellow Peppers', priceText: '3 for $4 (1 ct.)', unitPrice: 1.33 },
    { store: 'xstore', title: 'Morton Kosher Salt', priceText: '$2', unitPrice: 2 },
  ];
  const cache = [{ title: normaliseTitle('Hot House Red, Orange or Yellow Peppers'), item: 'red bell pepper', itemsKey: 'x' }];
  const byItem = dealsByItem(deals, items, cache);

  it('combines keyword matches with Claude’s cached ones', () => {
    expect([...byItem.keys()].sort()).toEqual(['beef chuck roast', 'carrot', 'red bell pepper']);
  });

  it('scores main ingredients: meat most, pantry not at all', () => {
    const potRoast = recipeDeals({ ingredients: [ing('beef chuck roast', 'meat'), ing('carrot', 'produce'), ing('salt', 'pantry')] }, byItem);
    expect(potRoast).toEqual({
      score: 4,
      items: [
        { item: 'beef chuck roast', deals: [{ store: 'corner', title: 'Corner Market Choice Reserve Boneless Beef Chuck Roast', priceText: '$6.98/lb' }] },
        { item: 'carrot', deals: [{ store: 'xstore', title: 'Organic Baby Peeled Carrots', priceText: '$1.39 Per 16-oz. Bag' }] },
      ],
    });
    expect(recipeDeals({ ingredients: [ing('salt', 'pantry'), ing('butter', 'dairy')] }, byItem)).toBeNull();
  });
});
