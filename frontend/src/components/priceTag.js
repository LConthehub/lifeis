/**
 * What a shelf price tag says, from the words read off its photo (on this device, by readPhoto.js).
 *
 * Tags are busy: the price, a price per ounce or per each, the size, sometimes a "was" price. This finds the
 * numbers that look like money, sets aside the ones that are a price per unit, and offers the rest. The person
 * always checks what it found; nothing here is trusted.
 */

const UNITS = 'fl\\.?\\s?oz|oz|lbs?|ea|each|ct|count|g|kg|ml|l|qt|pt|gal|100\\s?g|100\\s?ml|sheet|sq\\s?ft';
// "$0.45/oz", "45.0¢ per oz", "UNIT PRICE 0.45 / OZ"
const PER = new RegExp(`(\\$?\\s?\\d{1,4}(?:[.,]\\d{1,4})?)\\s*(¢|c\\b|cents)?\\s*(?:/|per\\b|a\\b)\\s*(${UNITS})\\b`, 'gi');
// "16 oz", "2 lb", "12 ct", "1.5 L"
const SIZE = /(\d+(?:[.,]\d+)?)\s*(fl\.?\s?oz|oz|lbs?|kg|g|ml|l|ct|count|pk|pack)\b/gi;
// "$3.49", "3.49", "3,49"
const MONEY = /(?<![\d.,/])\$?\s?(\d{1,4})[.,](\d{2})(?![\d])/g;
// Tags often set the cents small and high: "$3 49"
const SPLIT = /\$\s?(\d{1,3})\s+(\d{2})(?![\d])/g;

const cleanUnit = (u) => {
  const x = u.toLowerCase().replace(/\s+/g, ' ').replace(/\./g, '');
  if (x === 'lbs') return 'lb';
  if (x === 'floz' || x === 'fl oz') return 'fl oz';
  if (x === 'ea') return 'each';
  return x;
};

/** The size as the list wants it ("16 oz", "12"), or '' when the unit is not one it can compare. */
function sizeText(amount, unit) {
  const n = String(amount).replace(',', '.');
  const u = cleanUnit(unit);
  if (['ct', 'count', 'pk', 'pack'].includes(u)) return n;
  return ['oz', 'fl oz', 'lb', 'g', 'kg', 'ml', 'l'].includes(u) ? `${n} ${u}` : '';
}

/**
 * @returns {{ prices: number[], price: number | null, unit: { value: number, per: string } | null, size: string, per_lb_cents: number | null, by_the_pound: boolean }}
 * `prices` are the amounts that could be the shelf price, in cents, in the order they were read; `price` is the best guess.
 * `per_lb_cents` is a price per pound when the tag has one. `by_the_pound` is true when that is the only price on it (a tag for
 * loose food, sold by weight): then the total depends on the weight, which the person types.
 */
export function readPriceTag(text) {
  const words = String(text || '').replace(/[‘’]/g, "'");
  const taken = [];
  let unit = null;
  for (const m of words.matchAll(PER)) {
    taken.push([m.index, m.index + m[0].length]);
    if (unit) continue;
    const raw = Number.parseFloat(m[1].replace(/[$\s]/g, '').replace(',', '.'));
    if (!Number.isFinite(raw)) continue;
    const dollars = m[2] ? raw / 100 : raw;
    unit = { value: Math.round(dollars * 1000) / 1000, per: cleanUnit(m[3]) };
  }
  const free = (index) => !taken.some(([a, b]) => index >= a && index < b);
  // A size is not a price: set the sizes' spans aside too, so "16.00 oz" is never read as money.
  let size = '';
  for (const m of words.matchAll(SIZE)) {
    if (!free(m.index)) continue;
    taken.push([m.index, m.index + m[0].length]);
    if (!size) size = sizeText(m[1], m[2]);
  }
  const found = [];
  for (const m of words.matchAll(MONEY)) if (free(m.index)) found.push([m.index, Number(m[1]) * 100 + Number(m[2])]);
  for (const m of words.matchAll(SPLIT)) if (free(m.index) && !found.some(([i]) => Math.abs(i - m.index) < 3)) found.push([m.index, Number(m[1]) * 100 + Number(m[2])]);
  const prices = [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, cents]) => cents).filter((c) => c > 0))];
  const perLb = unit?.per === 'lb' ? Math.round(unit.value * 100) : null;
  return { prices, price: prices[0] ?? null, unit, size, per_lb_cents: perLb, by_the_pound: perLb !== null && prices.length === 0 };
}
