/**
 * Numbers typed from a food's label, for a food the USDA table doesn't have (a brand of protein bar, a sauce, a
 * kind of chile). The person types them once, for one serving as the label says it, and Life Is keeps them on
 * their food, so every recipe and the pantry use them.
 *
 * readLabel() reads the words of a US "Nutrition Facts" panel (typed, pasted, or read from a photo on the device)
 * into the same fields, for the person to check before saving. A photo reader mistakes letters for numbers now and
 * then ("0g" read as "Og"), so the page always shows what was read in the boxes, never saves it unseen.
 */
import { Problem } from './problem.ts';
import * as units from './units.ts';
import type { Numbers, NutrientKey } from './nutrition.ts';

/** What a label gives, in the order a US label lists it. */
export const LABEL_NUMBERS: NutrientKey[] = [
  'kcal', 'fat', 'sat_fat', 'trans_fat', 'cholesterol', 'sodium', 'carbs', 'fiber', 'sugar', 'protein', 'vit_d', 'calcium', 'iron', 'potassium',
];

export type LabelInput = {
  /** What it is, as the person would say it ("Sweet chili sauce"). Optional: the food's own name is used. */
  name?: string | null;
  /** One serving as the label says it: "2 tbsp (32 g)" is 2, "tbsp", 32. */
  serving_quantity?: number | null;
  serving_unit?: string | null;
  /** What one serving weighs, in grams. Needed unless the serving is already a weight. */
  serving_grams?: number | null;
  /** For one serving. */
  values?: Partial<Record<NutrientKey, number | null>>;
};
export type Label = { name: string | null; serving_quantity: number; serving_unit: string | null; serving_grams: number; values: Numbers; about: boolean };

const MOST = 100000;

/** A label as it will be kept, or a 400 that says what to fix. */
export function checkLabel(input: LabelInput): Label {
  const quantity = input.serving_quantity == null ? 1 : Number(input.serving_quantity);
  if (!(quantity > 0) || quantity > 1000) throw new Problem(400, 'Type how much one serving is, like 2 tbsp or 1 bar.');
  const unit = input.serving_unit?.trim() ? input.serving_unit.trim().slice(0, 30) : null;
  const typed = input.serving_grams == null || String(input.serving_grams).trim() === '' ? null : Number(input.serving_grams);
  if (typed !== null && !(typed > 0 && typed < 10000)) throw new Problem(400, 'Type what one serving weighs, in grams. The label says it after the serving, like (32 g).');
  // A serving that is a weight weighs itself. One in cups or spoons with no grams is taken as about as heavy as water.
  let grams = typed ?? units.convert(quantity, unit, 'g');
  let about = false;
  if (grams === null && units.kindOf(unit) === 'volume') { grams = units.toBase(quantity, unit); about = true; }
  if (grams === null || !(grams > 0)) throw new Problem(400, 'Type what one serving weighs, in grams. The label says it after the serving, like (32 g).');
  const values: Numbers = {};
  for (const key of LABEL_NUMBERS) {
    const raw = input.values?.[key];
    if (raw == null || String(raw).trim() === '') continue;
    const v = Number(raw);
    if (!(v >= 0) || v > MOST) throw new Problem(400, 'Each number is 0 or more. Leave a box empty if the label doesn\'t say.');
    values[key] = v;
  }
  if (values.kcal === undefined && values.protein === undefined) throw new Problem(400, 'Type at least the calories or the protein.');
  const name = input.name?.trim() ? input.name.trim().slice(0, 80) : null;
  return { name, serving_quantity: quantity, serving_unit: unit, serving_grams: Math.round(grams * 10) / 10, values, about };
}

// ---------- reading a label's words ----------

/** The words a label uses for each number, and the unit it should be in. */
const READ: [NutrientKey, RegExp][] = [
  ['sat_fat', /saturated\s*fat/],
  ['trans_fat', /trans\s*fat/],
  ['fat', /total\s*fat|^fat\b/],
  ['cholesterol', /cholesterol/],
  ['sodium', /sodium/],
  ['fiber', /dietary\s*fiber|\bfiber/],
  ['sugar', /total\s*sugars?|^sugars?\b/],
  ['carbs', /total\s*carb|carbohydrate/],
  ['protein', /protein/],
  ['vit_d', /vitamin\s*d|vit\.?\s*d/],
  ['calcium', /calcium/],
  ['iron', /\biron/],
  ['potassium', /potassium/],
];

/** A photo reader's usual slips inside a number: O for 0, l or I for 1, a comma for a point. "1,200" is twelve hundred. */
function number(text: string): number | null {
  const fixed = text.replace(/[oO]/g, '0').replace(/[lI|]/g, '1').replace(/^([1-9]\d{0,2}),(\d{3})$/, '$1$2').replace(',', '.');
  const n = Number(fixed);
  return Number.isFinite(n) ? n : null;
}
const NUM = '([0-9oOlI|]+(?:[.,][0-9]+)?)';

/** Reads the serving: "Serving size 2 tbsp (32g)", "Serving Size 1 bar (40 g)", "Serving size 30g", "2/3 cup (55g)". */
function servingOf(text: string): Pick<LabelInput, 'serving_quantity' | 'serving_unit' | 'serving_grams'> {
  const line = text.match(/serving\s*size[:\s]*([^\n]*)/i)?.[1] ?? '';
  if (!line) return {};
  const grams = line.match(new RegExp(`\\(?\\s*${NUM}\\s*(g|grams?|ml|mL)\\b\\s*\\)?`, 'i'));
  const before = grams && grams.index! > 0 ? line.slice(0, grams.index) : line;
  const said = before.trim().match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*([a-zA-Z][a-zA-Z .]*?)?\s*$/);
  const out: Pick<LabelInput, 'serving_quantity' | 'serving_unit' | 'serving_grams'> = {};
  if (said) {
    out.serving_quantity = units.parseLine(`${said[1]} x`).quantity ?? null;
    out.serving_unit = said[2]?.trim().replace(/\.$/, '') || null;
  }
  if (grams) {
    const n = number(grams[1]!);
    const isMl = /ml/i.test(grams[2]!);
    if (said && n) out.serving_grams = isMl ? null : n;
    else if (n) { out.serving_quantity = n; out.serving_unit = isMl ? 'ml' : 'g'; out.serving_grams = isMl ? null : n; }
  }
  return out;
}

/**
 * The fields read from a label's words, for the person to check. Only what was found is filled in; `found` says
 * how many numbers were read, so the page can say when nothing was.
 */
export function readLabel(text: string): LabelInput & { found: number } {
  const values: Partial<Record<NutrientKey, number>> = {};
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // Some panels put everything on one line: split before each known word as well.
  const pieces = lines.flatMap((l) => l.split(/(?=\b(?:total fat|saturated fat|trans fat|cholesterol|sodium|total carb|dietary fiber|total sugars|includes|protein|vitamin d|calcium|iron|potassium|calories)\b)/i));
  for (const raw of pieces) {
    const piece = raw.toLowerCase();
    if (/added\s*sugars|incl\.?|includes/.test(piece)) continue;
    if (values.kcal === undefined && /calories/.test(piece) && !/from\s*fat|per\s*gram|a\s*day|diet/.test(piece)) {
      const m = piece.match(new RegExp(`calories\\s*[:\\s]*${NUM}`)) ?? piece.match(new RegExp(`${NUM}\\s*calories`));
      const n = m ? number(m[1]!) : null;
      if (n !== null && n < 5000) values.kcal = n;
      continue;
    }
    for (const [key, words] of READ) {
      if (values[key] !== undefined || !words.test(piece)) continue;
      // The amount right after the words, with its unit: "Total Fat 16g 21%", "Sodium 140mg", "Vitamin D 2mcg 10%".
      const m = piece.replace(words, ' ').match(new RegExp(`${NUM}\\s*(mcg|µg|ug|mg|g)\\b`));
      if (!m) break;
      let n = number(m[1]!);
      if (n === null) break;
      const unit = m[2]!;
      // Life Is keeps grams, milligrams or micrograms as the USDA does.
      const wants = key === 'cholesterol' || key === 'sodium' || key === 'calcium' || key === 'iron' || key === 'potassium' ? 'mg' : key === 'vit_d' ? 'µg' : 'g';
      const inMg = unit === 'g' ? n * 1000 : unit === 'mg' ? n : n / 1000;
      n = wants === 'g' ? inMg / 1000 : wants === 'mg' ? inMg : inMg * 1000;
      values[key] = Math.round(n * 100) / 100;
      break;
    }
  }
  return { ...servingOf(text), values, found: Object.keys(values).length };
}
