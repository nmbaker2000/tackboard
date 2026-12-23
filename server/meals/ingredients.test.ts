import { describe, expect, it } from 'vitest';
import { guessCategory, parseIngredientLine, singularize } from './ingredients.ts';

const parse = (line: string) => {
  const result = parseIngredientLine(line);
  if (!result) return null;
  const { raw: _raw, ...rest } = result;
  return rest;
};

describe('parseIngredientLine', () => {
  it('reads the roadmap example: a mixed fraction of cups becomes ml, prep words drop', () => {
    expect(parseIngredientLine('1 1/2 cups diced yellow onion')).toEqual({
      raw: '1 1/2 cups diced yellow onion',
      quantity: 355,
      unit: 'ml',
      item: 'yellow onion',
      category: 'produce',
    });
  });

  it('reads fractions, decimals and unicode fractions', () => {
    expect(parse('1/2 tsp salt')).toEqual({ quantity: 2.46, unit: 'ml', item: 'salt', category: 'pantry' });
    expect(parse('½ cup milk')).toEqual({ quantity: 118, unit: 'ml', item: 'milk', category: 'dairy' });
    expect(parse('1½ cups rice')).toEqual({ quantity: 355, unit: 'ml', item: 'rice', category: 'pantry' });
    expect(parse('1 ½ lb ground beef')).toEqual({ quantity: 680, unit: 'g', item: 'ground beef', category: 'meat' });
    expect(parse('2.5 oz parmesan, grated')).toEqual({ quantity: 71, unit: 'g', item: 'parmesan', category: 'dairy' });
    expect(parse('1,5 l water')).toEqual({ quantity: 1500, unit: 'ml', item: 'water', category: 'pantry' });
  });

  it('takes the larger end of a range', () => {
    expect(parse('2-3 cloves garlic, minced')).toEqual({ quantity: 3, unit: 'clove', item: 'garlic', category: 'produce' });
    expect(parse('1 to 2 tbsp olive oil')).toEqual({ quantity: 30, unit: 'ml', item: 'olive oil', category: 'pantry' });
    expect(parse('3–4 large carrots')).toEqual({ quantity: 4, unit: 'count', item: 'carrot', category: 'produce' });
  });

  it('handles "to taste" and other lines with no amount', () => {
    expect(parse('Salt and pepper to taste')).toEqual({ item: 'salt and pepper', category: 'pantry' });
    expect(parse('Kosher salt, to taste')).toEqual({ item: 'kosher salt', category: 'pantry' });
    expect(parse('fresh cilantro, for garnish')).toEqual({ item: 'fresh cilantro', category: 'produce' });
  });

  it('counts whole things and singularises them', () => {
    expect(parse('2 eggs')).toEqual({ quantity: 2, unit: 'count', item: 'egg', category: 'dairy' });
    expect(parse('3 Roma tomatoes, chopped')).toEqual({ quantity: 3, unit: 'count', item: 'roma tomato', category: 'produce' });
    expect(parse('a dozen eggs')).toEqual({ quantity: 12, unit: 'count', item: 'egg', category: 'dairy' });
    expect(parse('two large potatoes')).toEqual({ quantity: 2, unit: 'count', item: 'potato', category: 'produce' });
    expect(parse('half a lemon')).toEqual({ quantity: 0.5, unit: 'count', item: 'lemon', category: 'produce' });
  });

  it('keeps units it cannot convert, as written and singular', () => {
    expect(parse('1 (14 oz) can diced tomatoes')).toEqual({ quantity: 1, unit: 'can', item: 'diced tomato', category: 'pantry' });
    expect(parse('a pinch of red pepper flakes')).toEqual({ quantity: 1, unit: 'pinch', item: 'red pepper flake', category: 'pantry' });
    expect(parse('2 sticks butter, softened')).toEqual({ quantity: 2, unit: 'stick', item: 'butter', category: 'dairy' });
  });

  it('tells tablespoons from teaspoons by case and joins numbers to units', () => {
    expect(parse('1 T soy sauce')?.quantity).toBe(15);
    expect(parse('1 t vanilla extract')?.quantity).toBe(4.93);
    expect(parse('500g chicken thighs, cut into strips')).toEqual({ quantity: 500, unit: 'g', item: 'chicken thigh', category: 'meat' });
    expect(parse('8 fl oz chicken broth')).toEqual({ quantity: 237, unit: 'ml', item: 'chicken broth', category: 'pantry' });
  });

  it('reads lines from a real recipe page', () => {
    expect(parse('1 lb. boneless, skinless chicken breast ($5.47)')).toEqual({ quantity: 454, unit: 'g', item: 'chicken breast', category: 'meat' });
    expect(parse('15 oz. fire roasted diced tomatoes ($1.00)')).toEqual({ quantity: 425, unit: 'g', item: 'fire roasted diced tomato', category: 'produce' });
    expect(parse('1/4 tsp cayenne pepper ($0.03)')).toEqual({ quantity: 1.23, unit: 'ml', item: 'cayenne pepper', category: 'pantry' });
    expect(parse('3 green onions* sliced ($0.25)')).toEqual({ quantity: 3, unit: 'count', item: 'green onion', category: 'produce' });
    expect(parse('1 large can (28 ounces) diced tomatoes, lightly drained')).toEqual({ quantity: 1, unit: 'can', item: 'diced tomato', category: 'pantry' });
    expect(parse('¼ cup extra virgin olive oil')).toEqual({ quantity: 59, unit: 'ml', item: 'extra virgin olive oil', category: 'pantry' });
    expect(parse('1/2 lb. penne pasta (uncooked)')).toEqual({ quantity: 227, unit: 'g', item: 'penne pasta', category: 'pantry' });
  });

  it('gives up on lines it cannot read', () => {
    expect(parseIngredientLine('For the sauce:')).toBeNull();
    expect(parseIngredientLine('')).toBeNull();
    expect(parseIngredientLine('Combine everything in a large bowl and let it rest for about an hour before you cook it')).toBeNull();
    expect(parseIngredientLine('1/0 cup sugar')).toBeNull();
  });
});

describe('singularize', () => {
  it('handles the usual plural endings and leaves mass nouns alone', () => {
    expect(singularize('yellow onions')).toBe('yellow onion');
    expect(singularize('cherries')).toBe('cherry');
    expect(singularize('peaches')).toBe('peach');
    expect(singularize('bay leaves')).toBe('bay leaf');
    expect(singularize('rolled oats')).toBe('rolled oats');
    expect(singularize('hummus')).toBe('hummus');
    expect(singularize('black beans')).toBe('black beans');
  });
});

describe('guessCategory', () => {
  it('prefers the aisle the item is bought in', () => {
    expect(guessCategory('frozen peas')).toBe('frozen');
    expect(guessCategory('black pepper')).toBe('pantry');
    expect(guessCategory('red bell pepper')).toBe('produce');
    expect(guessCategory('chicken stock')).toBe('pantry');
    expect(guessCategory('flour tortilla')).toBe('bakery');
    expect(guessCategory('coconut milk')).toBe('pantry');
    expect(guessCategory('crushed tomato', 'can')).toBe('pantry');
    expect(guessCategory('dragon fruit thing')).toBe('produce');
    expect(guessCategory('xanthan')).toBe('other');
  });
});
