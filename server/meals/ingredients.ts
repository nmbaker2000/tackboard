// Turns an ingredient line as written ("1 1/2 cups diced yellow onion") into the stored shape:
// quantity, a normalised unit (`ml`, `g`, `count`, or the word as written), a canonical item and a
// guessed category. Pure, so imports can parse without Claude; lines it can't read come back null.
import type { Ingredient, IngredientCategory } from '../../shared/meals.ts';

const VULGAR: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const VULGAR_CHARS = Object.keys(VULGAR).join('');

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  half: 0.5, dozen: 12,
};

/** Volume units in ml and weight units in g. Keys are lowercase, except `T`/`t` (tablespoon/teaspoon). */
const CONVERT: Record<string, { unit: 'ml' | 'g'; factor: number }> = {};
const add = (unit: 'ml' | 'g', factor: number, ...names: string[]) => names.forEach((n) => (CONVERT[n] = { unit, factor }));
add('ml', 236.588, 'cup', 'cups', 'c');
add('ml', 14.787, 'tablespoon', 'tablespoons', 'tbsp', 'tbsps', 'tbs', 'tbl', 'T');
add('ml', 4.929, 'teaspoon', 'teaspoons', 'tsp', 'tsps', 't');
add('ml', 29.574, 'fl oz', 'fluid ounce', 'fluid ounces');
add('ml', 473.176, 'pint', 'pints', 'pt');
add('ml', 946.353, 'quart', 'quarts', 'qt');
add('ml', 3785.41, 'gallon', 'gallons', 'gal');
add('ml', 1, 'ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres');
add('ml', 10, 'cl');
add('ml', 1000, 'l', 'liter', 'liters', 'litre', 'litres');
add('g', 1, 'g', 'gram', 'grams', 'gr');
add('g', 1000, 'kg', 'kilogram', 'kilograms', 'kilo', 'kilos');
add('g', 28.3495, 'oz', 'ounce', 'ounces');
add('g', 453.592, 'lb', 'lbs', 'pound', 'pounds');

/** Units kept as written (singular): they can't become ml or g without knowing the item. */
const KEPT: Record<string, string> = {};
for (const u of ['can', 'jar', 'package', 'packet', 'bag', 'box', 'bottle', 'container', 'carton', 'tin', 'clove', 'bunch', 'head', 'slice', 'stick', 'sprig', 'stalk', 'piece', 'handful', 'pinch', 'dash', 'drop', 'sheet', 'fillet', 'strip', 'envelope', 'cube', 'ear', 'rib', 'leaf', 'loaf', 'scoop', 'splash']) {
  KEPT[u] = u;
  KEPT[u.endsWith('ch') || u.endsWith('sh') || u.endsWith('x') ? `${u}es` : `${u}s`] = u;
}
Object.assign(KEPT, { pkg: 'package', pkgs: 'package', leaves: 'leaf', loaves: 'loaf', pinches: 'pinch', dashes: 'dash' });

/** Words that describe the size or prep, dropped from the front of the item. */
const DESCRIPTORS = new Set([
  'large', 'small', 'medium', 'big', 'heaping', 'heaped', 'level', 'scant', 'generous', 'packed', 'loosely', 'firmly', 'lightly', 'finely', 'roughly', 'coarsely', 'thinly', 'freshly',
  'diced', 'chopped', 'minced', 'sliced', 'grated', 'shredded', 'crushed', 'peeled', 'cubed', 'halved', 'quartered', 'julienned', 'trimmed', 'rinsed', 'drained', 'softened', 'melted', 'beaten', 'cooked', 'divided', 'sifted', 'toasted', 'pitted', 'seeded', 'zested', 'juiced', 'mashed', 'room-temperature',
  'boneless', 'skinless', 'bone-in', 'skin-on', 'uncooked', 'raw',
  'and', 'of', 'about', 'approximately', 'approx', 'plus', 'more', 'or',
]);

// Plural words that are already the shopping name, or don't singularise by the rules below.
const KEEP_PLURAL = new Set(['oats', 'grits', 'greens', 'molasses', 'hummus', 'asparagus', 'couscous', 'swiss', 'brussels', 'noodles', 'chips', 'sprinkles', 'herbs', 'peas', 'beans', 'lentils', 'chickpeas', 'oysters', 'clams', 'mussels', 'shrimp', 'fries']);
const IRREGULAR: Record<string, string> = { leaves: 'leaf', loaves: 'loaf', knives: 'knife', halves: 'half', tomatoes: 'tomato', potatoes: 'potato', mangoes: 'mango', cloves: 'clove' };

/** The last word of an item in singular ("yellow onions" → "yellow onion"). */
export function singularize(item: string): string {
  const words = item.split(' ');
  const last = words[words.length - 1];
  words[words.length - 1] = singularWord(last);
  return words.join(' ');
}

function singularWord(w: string): string {
  if (w.length < 4 || KEEP_PLURAL.has(w)) return w;
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (/(ss|us|is|ous)$/.test(w)) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(ches|shes|xes|zes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

// Checked in this order: the first list with a match wins. Words match whole ("pepper" doesn't match "peppercorn").
const CATEGORY_WORDS: [IngredientCategory, string[]][] = [
  ['frozen', ['frozen', 'ice cream', 'ice']],
  ['pantry', ['salt', 'cayenne', 'broth', 'stock', 'bouillon', 'powder', 'paste', 'sauce', 'ketchup', 'mustard', 'mayonnaise', 'mayo', 'dried', 'canned', 'flake', 'extract', 'oil', 'vinegar', 'seasoning', 'mix', 'peanut butter', 'coconut milk', 'condensed milk', 'evaporated milk', 'black pepper', 'pepper flake', 'salsa', 'jam', 'syrup', 'chocolate chip']],
  ['meat', ['chicken', 'beef', 'pork', 'bacon', 'sausage', 'turkey', 'ham', 'lamb', 'steak', 'chorizo', 'prosciutto', 'pepperoni', 'salami', 'brisket', 'veal', 'mince', 'shrimp', 'prawn', 'salmon', 'tuna', 'cod', 'tilapia', 'fish', 'crab', 'scallop', 'meatball', 'thigh', 'breast', 'drumstick', 'roast']],
  ['dairy', ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'yoghurt', 'egg', 'parmesan', 'mozzarella', 'cheddar', 'ricotta', 'feta', 'buttermilk', 'half-and-half', 'ghee', 'mascarpone', 'brie', 'gouda', 'provolone']],
  ['bakery', ['bread', 'bun', 'roll', 'tortilla', 'baguette', 'pita', 'naan', 'bagel', 'croissant', 'brioche', 'ciabatta', 'flatbread', 'breadcrumb', 'panko', 'taco shell']],
  ['produce', ['onion', 'garlic', 'tomato', 'potato', 'carrot', 'celery', 'bell pepper', 'jalapeño', 'jalapeno', 'chile', 'chili', 'pepper', 'lettuce', 'spinach', 'kale', 'cabbage', 'lemon', 'lime', 'orange', 'apple', 'banana', 'berry', 'strawberry', 'blueberry', 'raspberry', 'grape', 'avocado', 'cucumber', 'zucchini', 'squash', 'pumpkin', 'broccoli', 'cauliflower', 'mushroom', 'scallion', 'shallot', 'leek', 'ginger', 'cilantro', 'parsley', 'basil', 'mint', 'dill', 'rosemary', 'thyme', 'chive', 'corn', 'pea', 'green bean', 'asparagus', 'eggplant', 'radish', 'beet', 'sweet potato', 'arugula', 'sprout', 'herb', 'fruit', 'peach', 'pear', 'mango', 'pineapple', 'melon', 'cherry']],
  ['pantry', ['flour', 'sugar', 'salt', 'rice', 'pasta', 'spaghetti', 'penne', 'macaroni', 'noodle', 'oats', 'quinoa', 'lentils', 'beans', 'chickpeas', 'honey', 'vanilla', 'baking soda', 'baking powder', 'yeast', 'cornstarch', 'cocoa', 'chocolate', 'nut', 'almond', 'walnut', 'pecan', 'peanut', 'raisin', 'cumin', 'paprika', 'oregano', 'cinnamon', 'nutmeg', 'turmeric', 'masala', 'curry', 'coriander', 'cayenne', 'bay leaf', 'clove', 'spice', 'water', 'wine', 'beer', 'soy', 'tahini', 'sesame', 'cracker', 'cereal', 'coconut', 'olive', 'caper', 'pickle']],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CATEGORY_PATTERNS = CATEGORY_WORDS.map(([category, words]) => [category, new RegExp(`\\b(${words.map(escape).join('|')})(e?s)?\\b`)] as const);

/** A best guess at the shopping-list aisle for an item. */
export function guessCategory(item: string, unit?: string): IngredientCategory {
  const text = item.toLowerCase();
  for (const [category, pattern] of CATEGORY_PATTERNS) {
    if (category === 'produce' && (unit === 'can' || unit === 'jar' || unit === 'tin')) continue; // canned tomatoes etc.
    if (pattern.test(text)) return category;
  }
  return unit === 'can' || unit === 'jar' || unit === 'tin' ? 'pantry' : 'other';
}

const round = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 100) / 100);

// Longest forms first, so "1 1/2" isn't read as 1.
const NUMBER = `(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[${VULGAR_CHARS}])?|[${VULGAR_CHARS}])`;
const AMOUNT = new RegExp(`^(${NUMBER})(?:\\s*(?:-|–|—|to|or)\\s*(${NUMBER}))?(?![\\d/])\\s*`);

function numberValue(text: string): number {
  const t = text.trim().replace(',', '.');
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const vulgar = new RegExp(`^(\\d+(?:\\.\\d+)?)?\\s*([${VULGAR_CHARS}])$`).exec(t);
  if (vulgar) return (vulgar[1] ? Number(vulgar[1]) : 0) + VULGAR[vulgar[2]];
  return Number(t);
}

/** Reads a leading amount: "1 1/2", "1½", "2-3" (the larger, so the shopping list has enough), "a", "two". */
function readAmount(text: string): { quantity?: number; rest: string } {
  const m = AMOUNT.exec(text);
  if (m) {
    const low = numberValue(m[1]);
    const high = m[2] ? numberValue(m[2]) : low;
    return { quantity: Math.max(low, high), rest: text.slice(m[0].length) };
  }
  // Words: "a pinch", "two eggs", "a half cup", "half a lemon", "a dozen eggs".
  const words = /^([a-z]+)\s+(?:(half|dozen)\s+)?(?:an?\s+)?/i.exec(text);
  const first = words?.[1].toLowerCase();
  if (!words || !first || WORD_NUMBERS[first] == null) return { rest: text };
  let quantity = WORD_NUMBERS[first];
  if (words[2]?.toLowerCase() === 'half') quantity *= 0.5;
  if (words[2]?.toLowerCase() === 'dozen') quantity *= 12;
  return { quantity, rest: text.slice(words[0].length) };
}

/** Reads a unit at the start of `text`: one to convert to ml/g, or one kept as written. */
function readUnit(text: string): { unit?: 'ml' | 'g'; factor?: number; kept?: string; rest: string } {
  const m = /^(fl\.?\s*oz|fluid ounces?|[a-z]+)\.?(?=[\s,(]|$)\s*/i.exec(text);
  if (!m) return { rest: text };
  const word = /^fl/i.test(m[1]) ? 'fl oz' : m[1];
  // `T` is a tablespoon and `t` a teaspoon; anything longer matches in any case.
  const conv = CONVERT[word] ?? (word.length > 1 ? CONVERT[word.toLowerCase()] : undefined);
  const rest = text.slice(m[0].length).replace(/^of\s+/i, '');
  if (conv) return { unit: conv.unit, factor: conv.factor, rest };
  const kept = KEPT[word.toLowerCase()];
  return kept ? { kept, rest } : { rest: text };
}

const TO_TASTE = /[,\s]*\b(to taste|as needed|as desired|for serving|for garnish|optional|if desired|or more|to serve)\b[\s,.]*$/i;

/**
 * Parses one ingredient line. Returns null when the line doesn't look like an ingredient the rules can
 * read (a sentence, a section heading, nothing left for the item); those go to Claude.
 */
export function parseIngredientLine(line: string): Ingredient | null {
  const raw = line.replace(/\s+/g, ' ').trim();
  if (!raw || raw.endsWith(':') || raw.length > 160) return null;

  let text = raw
    .replace(/^[-•*▢□☐]\s*/, '')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2') // "500g" → "500 g"
    .replace(/(\d)\s*-\s*(?=[a-z])/gi, '$1 '); // "2-inch" stays readable
  const toTaste = TO_TASTE.test(text);
  text = text.replace(TO_TASTE, '');

  let { quantity, rest } = readAmount(text);

  // "1 (14 oz) can tomatoes": the parenthesis is detail about the package.
  rest = rest.replace(/^\(([^)]*)\)\s*/, '');
  // "1 large can": the size belongs to the package, not the item.
  const sized = /^(large|small|medium|big)\s+/i.exec(rest);
  if (sized && readUnit(rest.slice(sized[0].length)).kept) rest = rest.slice(sized[0].length);
  let unit: string | undefined;
  const u = readUnit(rest);
  rest = u.rest;
  if (u.unit) {
    // Without an amount ("cup of sugar") there's nothing to convert, so leave the unit off.
    if (quantity != null) {
      quantity = round(quantity * (u.factor ?? 1));
      unit = u.unit;
    }
  } else if (u.kept) {
    unit = u.kept;
  } else if (quantity != null) {
    unit = 'count';
  }

  // The item: up to the first comma or parenthesis ("onion, diced", "butter (softened)"), unless all
  // that's before the comma describes it ("boneless, skinless chicken breast").
  const keepPrep = unit === 'can' || unit === 'jar' || unit === 'tin'; // "1 can diced tomatoes" is the product
  const isDescriptor = (w: string) => (keepPrep ? DESCRIPTORS.has(w) && !w.endsWith('ed') : DESCRIPTORS.has(w) || w.endsWith('ly'));
  const parts = rest
    .replace(/\([^)]*\)/g, ' ')
    .split(/,|;|\bfor the\b/i)
    .map((p) => p.toLowerCase().replace(/[^a-z0-9ñéèáíóú&'\- ]/gi, ' ').replace(/\s+/g, ' ').trim());
  const words: string[] = [];
  for (const part of parts) {
    words.push(...part.split(' ').filter(Boolean));
    if (!words.every(isDescriptor)) break;
  }
  while (words.length > 1 && isDescriptor(words[0])) words.shift();
  if (!keepPrep) {
    // "onion diced" or "chicken thighs cut into strips": drop trailing prep, but not "diced tomatoes".
    const cut = words.findIndex((w, n) => n > 0 && (/^(cut|at|into)$/.test(w) || (n === words.length - 1 && /^(diced|chopped|minced|sliced|grated|shredded|peeled|divided|softened|melted)$/.test(w))));
    if (cut > 0) words.length = cut;
  }
  const item = singularize(words.join(' ').replace(/\s+-\s+/g, ' ').trim());

  if (!item || !/[a-z]/.test(item)) return null;
  if (item.split(' ').length > 6) return null; // a sentence, not an item
  if (quantity != null && (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000)) return null;
  if (quantity == null && !toTaste && /^\d/.test(raw)) return null; // started with a number we couldn't read

  return { raw, ...(quantity != null ? { quantity } : {}), ...(unit ? { unit } : {}), item, category: guessCategory(item, unit) };
}

/** An amount in a unit Claude or a person wrote ("1.5", "cups") as stored: ml, g, a kept unit, or as written. */
export function normaliseAmount(quantity: number | undefined, unit: string | undefined): { quantity?: number; unit?: string } {
  const word = unit?.trim().replace(/\.$/, '');
  if (!word) return quantity != null ? { quantity, unit: 'count' } : {};
  const conv = CONVERT[word] ?? (word.length > 1 ? CONVERT[word.toLowerCase()] : undefined);
  if (conv) return quantity != null ? { quantity: round(quantity * conv.factor), unit: conv.unit } : {};
  const kept = KEPT[word.toLowerCase()] ?? word.toLowerCase();
  return { ...(quantity != null ? { quantity } : {}), unit: kept };
}
