// Ingredient amounts are stored in ml and g so the shopping list can add them up. People read
// "1 tsp" and "1 lb", not "4.93 ml" and "454 g", so the recipe sheet shows kitchen units instead.

type KitchenUnit = { unit: string; factor: number; fractions: number[]; min: number; max: number };

// Largest first. `min`/`max` bound the amounts worth showing in that unit (nobody measures 22 tbsp);
// `fractions` are the denominators that read naturally for it (1/8 tsp, 1/3 cup, but not 1/3 lb).
const VOLUME: KitchenUnit[] = [
  { unit: 'cup', factor: 236.588, fractions: [1, 2, 3, 4], min: 0.25, max: 20 },
  { unit: 'tbsp', factor: 14.787, fractions: [1, 2], min: 1, max: 4 },
  { unit: 'tsp', factor: 4.929, fractions: [1, 2, 4, 8], min: 0.125, max: 3 },
];
const WEIGHT: KitchenUnit[] = [
  { unit: 'lb', factor: 453.592, fractions: [1, 2, 4], min: 0.25, max: 20 },
  { unit: 'oz', factor: 28.3495, fractions: [1, 2, 4], min: 0.25, max: 16 },
];

// How far a converted amount may be from a tidy fraction and still count as it (2%).
const TOLERANCE = 0.02;

/** 1.5 → "1 1/2", 0.125 → "1/8", 2 → "2". Only for amounts that are a whole number of `1/denominator`. */
function fractionText(value: number, denominator: number) {
  const parts = Math.round(value * denominator);
  const whole = Math.floor(parts / denominator);
  let top = parts % denominator;
  let bottom = denominator;
  for (let d = top; d > 1; d--) {
    if (top % d === 0 && bottom % d === 0) {
      top /= d;
      bottom /= d;
      break;
    }
  }
  const fraction = top ? `${top}/${bottom}` : '';
  return [whole || (fraction ? '' : '0'), fraction].filter(Boolean).join(' ');
}

/** The amount in `unit` as tidy text, or null when it isn't close to a fraction that unit uses. */
function tidy(amount: number, u: KitchenUnit) {
  const value = amount / u.factor;
  if (value < u.min * (1 - TOLERANCE) || value > u.max * (1 + TOLERANCE)) return null;
  for (const d of u.fractions) {
    const nearest = Math.round(value * d) / d;
    if (nearest > 0 && Math.abs(value - nearest) <= nearest * TOLERANCE) return fractionText(nearest, d);
  }
  return null;
}

/** A plain number without float noise: 4.929 → "4.93", 500 → "500". */
const plain = (n: number) => String(Math.round(n * 100) / 100);

/**
 * How a stored amount reads in the recipe sheet: ml as cups, tbsp or tsp and g as lb or oz when the amount
 * is a tidy fraction of one; anything else (300 ml, a "can", no unit) as it's stored.
 */
export function kitchenAmount(quantity: number | undefined, unit: string | undefined): { quantity: string; unit: string } {
  if (quantity == null) return { quantity: '', unit: unit === 'count' ? '' : (unit ?? '') };
  const units = unit === 'ml' ? VOLUME : unit === 'g' ? WEIGHT : null;
  if (units) {
    for (const u of units) {
      const text = tidy(quantity, u);
      if (text) return { quantity: text, unit: u.unit };
    }
  }
  return { quantity: plain(quantity), unit: unit === 'count' ? '' : (unit ?? '') };
}
