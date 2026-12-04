/**
 * Comparing amounts of one food across kinds of unit: cups with pounds, sticks with ounces, each with a dozen.
 *
 * units.convert() compares weight with weight and volume with volume, and stops there, rightly: a cup of flour
 * and a cup of honey weigh different amounts. A measure is what closes that gap for ONE food: "1 cup of flour is
 * 120 g", "1 stick of butter is 113 g", "1 head of garlic is 10 cloves". With a food's measures, an amount in
 * one kind of unit can be said in another.
 *
 * A measure is a kitchen estimate, so an answer that used one is marked `about`, and pages say "about". The one
 * exception is a dozen, which is twelve of anything.
 *
 * The starter list below is the usual kitchen figures for a few common foods. A person's own measure for a food
 * always wins over the starter one.
 */
import { foodKey, sameFoodKeys } from './foodWords.ts';
import * as units from './units.ts';

/** One of `unit` of a food is `quantity` of `equals_unit`. No unit ('' or null) is one of it: "1 onion is 150 g". */
export type Measure = { unit: string | null; quantity: number; equals_unit: string | null; exact?: boolean };

/** True of every food. */
const EVERY_FOOD: Measure[] = [{ unit: 'dozen', quantity: 12, equals_unit: null, exact: true }];

/** The kind of a unit, with a unit of its own said one way: "bottles" and "bottle" are one kind. */
export function kind(unitName: string | null | undefined): string {
  const k = units.kindOf(unitName || null);
  if (!k.startsWith('own:')) return k;
  const word = k.slice(4);
  return `own:${word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word) ? word.slice(0, -1) : word}`;
}

/** An amount in the base of its kind: grams, millilitres, or simply how many. */
const base = (quantity: number, unitName: string | null) => units.toBase(quantity, unitName || null);

/**
 * The same amount in another unit, or null when nothing says how the two compare. `about` is true when a food's
 * measure was needed to get there.
 */
export function sameAmount(quantity: number, fromUnit: string | null, toUnit: string | null, measures: Measure[] = []): { quantity: number; about: boolean } | null {
  const direct = units.convert(quantity, fromUnit || null, toUnit || null);
  if (direct !== null) return { quantity: direct, about: false };
  const start = kind(fromUnit);
  const goal = kind(toUnit);
  if (start === goal) return start.startsWith('own:') ? { quantity, about: false } : null;
  // Each measure joins two kinds, both ways. `factor` is how many base units of `to` one base unit of `from` is.
  type Step = { from: string; to: string; factor: number; exact: boolean };
  const steps: Step[] = [];
  for (const m of [...measures, ...EVERY_FOOD]) {
    const from = kind(m.unit);
    const to = kind(m.equals_unit);
    const one = base(1, m.unit);
    const worth = base(m.quantity, m.equals_unit);
    if (from === to || !(one > 0) || !(worth > 0)) continue;
    steps.push({ from, to, factor: worth / one, exact: Boolean(m.exact) }, { from: to, to: from, factor: one / worth, exact: Boolean(m.exact) });
  }
  // The shortest way from one kind to the other: a food has a handful of measures at most.
  const reached = new Map<string, { factor: number; about: boolean }>([[start, { factor: 1, about: false }]]);
  const queue = [start];
  while (queue.length > 0 && !reached.has(goal)) {
    const at = queue.shift()!;
    const here = reached.get(at)!;
    for (const step of steps) {
      if (step.from !== at || reached.has(step.to)) continue;
      reached.set(step.to, { factor: here.factor * step.factor, about: here.about || !step.exact });
      queue.push(step.to);
    }
  }
  const found = reached.get(goal);
  if (!found) return null;
  return { quantity: units.fromBase(base(quantity, fromUnit) * found.factor, toUnit || null), about: found.about };
}

/** The kinds a measure joins, as one word: a food keeps one measure for each pair. */
export function pairOf(m: { unit: string | null; equals_unit: string | null }): string {
  return [kind(m.unit), kind(m.equals_unit)].sort().join('~');
}

/** A food's measures: the person's own, then the starter ones for pairs of kinds the person has not set. */
export function withStarters(name: string, own: Measure[]): Measure[] {
  const have = new Set(own.map(pairOf));
  return [...own, ...starterMeasures(name).filter((m) => !have.has(pairOf(m)))];
}

/** "1 cup is about 120 g" */
export function measureText(m: Measure): string {
  return `1${m.unit ? ` ${m.unit}` : ''} is ${m.exact ? '' : 'about '}${units.amount(m.quantity, m.equals_unit || null)}`;
}

// ---------- the starter list ----------

type Row = [unit: string | null, quantity: number, equals: string | null];
/**
 * The usual kitchen figures: a cup of the food as a recipe measures it, or one of it at a middling size. Kept
 * short on purpose: only foods that are bought one way and measured another, where the figure is well known.
 */
const STARTERS: [names: string[], rows: Row[]][] = [
  [['flour'], [['cup', 120, 'g']]],
  [['sugar'], [['cup', 200, 'g']]],
  [['brown sugar', 'light brown sugar', 'dark brown sugar'], [['cup', 213, 'g']]],
  [['powdered sugar'], [['cup', 113, 'g']]],
  [['butter', 'unsalted butter', 'salted butter'], [['cup', 227, 'g'], ['stick', 113, 'g']]],
  [['honey'], [['cup', 336, 'g']]],
  [['rice', 'white rice', 'long-grain rice', 'long-grain white rice', 'jasmine rice', 'basmati rice'], [['cup', 185, 'g']]],
  [['oats'], [['cup', 89, 'g']]],
  [['cocoa powder', 'unsweetened cocoa powder', 'cocoa'], [['cup', 84, 'g']]],
  [['chocolate chips', 'semisweet chocolate chips'], [['cup', 170, 'g']]],
  [['cornstarch'], [['cup', 112, 'g']]],
  [['peanut butter'], [['cup', 270, 'g']]],
  [['sour cream'], [['cup', 227, 'g']]],
  [['yogurt', 'plain yogurt', 'greek yogurt'], [['cup', 227, 'g']]],
  [['cream cheese'], [['cup', 227, 'g'], ['package', 227, 'g'], ['block', 227, 'g'], ['brick', 227, 'g']]],
  [['parmesan'], [['cup', 100, 'g']]],
  [['cheddar', 'mozzarella', 'monterey jack'], [['cup', 113, 'g']]],
  [['walnuts', 'pecans'], [['cup', 113, 'g']]],
  [['almonds'], [['cup', 142, 'g']]],
  [['raisins'], [['cup', 149, 'g']]],
  [['yeast', 'active dry yeast', 'instant yeast'], [['packet', 7, 'g'], ['envelope', 7, 'g'], ['tsp', 3.1, 'g']]],
  [['garlic'], [['head', 10, 'clove']]],
  [['onion', 'yellow onion', 'white onion', 'red onion'], [[null, 150, 'g'], ['cup', 150, 'g']]],
  [['carrots'], [[null, 60, 'g'], ['cup', 128, 'g']]],
  [['celery'], [['stalk', 40, 'g'], ['cup', 100, 'g']]],
  [['potatoes', 'russet potatoes'], [[null, 200, 'g']]],
  [['tomatoes'], [[null, 120, 'g']]],
  [['bananas'], [[null, 118, 'g']]],
  [['apples'], [[null, 180, 'g']]],
  [['bacon'], [['slice', 28, 'g']]],
  [['chicken breasts'], [[null, 225, 'g']]],
];

const STARTER_BY_KEY = new Map<string, Measure[]>();
for (const [names, rows] of STARTERS) {
  const measures = rows.map(([unit, quantity, equals_unit]) => ({ unit, quantity, equals_unit }));
  for (const name of names) for (const key of sameFoodKeys(foodKey(name))) STARTER_BY_KEY.set(key, measures);
}

/** The starter measures for a food, by its name. None for most foods. */
export function starterMeasures(name: string): Measure[] {
  const key = foodKey(name);
  for (const one of sameFoodKeys(key)) {
    const found = STARTER_BY_KEY.get(one);
    if (found) return found;
  }
  return [];
}
