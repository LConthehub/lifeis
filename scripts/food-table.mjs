/**
 * Builds core/src/foodTable.json, the food table that ships inside Life Is, from the USDA's FoodData Central
 * "SR Legacy" download (public domain; https://fdc.nal.usda.gov/download-datasets). Run it again only to change
 * what the table keeps:
 *
 *   node scripts/food-table.mjs <folder with food.csv, food_nutrient.csv and food_portion.csv>
 *
 * Kept: plain foods with their numbers for 100 g, and the weights of their household measures (a cup, a tbsp,
 * one large). Dropped: baby food, fast food, restaurant food, brand items and test materials, which a home
 * recipe almost never means.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = process.argv[2];
if (!from) { console.error('Give the folder of the SR Legacy CSV files.'); process.exit(1); }

/** The numbers kept, in this order: [key, USDA nutrient id]. The key is what core and the pages use. */
export const NUTRIENTS = [
  ['kcal', 1008], ['protein', 1003], ['fat', 1004], ['carbs', 1005], ['fiber', 1079], ['sugar', 2000],
  ['sodium', 1093], ['sat_fat', 1258], ['trans_fat', 1257], ['mono_fat', 1292], ['poly_fat', 1293], ['cholesterol', 1253],
  ['calcium', 1087], ['iron', 1089], ['potassium', 1092], ['magnesium', 1090], ['phosphorus', 1091], ['zinc', 1095],
  ['copper', 1098], ['selenium', 1103], ['vit_a', 1106], ['vit_c', 1162], ['vit_d', 1114], ['vit_e', 1109],
  ['vit_k', 1185], ['thiamin', 1165], ['riboflavin', 1166], ['niacin', 1167], ['vit_b6', 1175], ['folate', 1177],
  ['vit_b12', 1178], ['choline', 1180], ['caffeine', 1057], ['alcohol', 1018],
];
/** Baby foods, fast foods, American Indian/Alaska Native foods, restaurant foods, branded, quality control. */
const DROP_CATEGORIES = new Set(['3', '21', '24', '25', '26', '27']);
/** A brand name in the description: "KELLOGG'S", "Pillsbury", "CAMPBELL'S". */
const BRAND = /\b[A-Z][A-Z'&.]{2,}[A-Z]\b|Pillsbury|Kraft|Campbell|Kellogg|Hormel|Oscar Mayer|Nabisco|Mission|Guerrero|Archway|Keebler|Sunshine|Tyson|Stouffer|Lean Cuisine|Healthy Choice|Banquet|Marie Callender|Ovaltine|Kashi|Quaker|Malt-O-Meal|General Mills|Post\b/;

function csv(file) {
  const text = readFileSync(join(from, file), 'utf8');
  const rows = [];
  let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false; } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Three significant figures is more than a kitchen estimate can use, and keeps the file small. */
const round = (n) => (n === 0 ? 0 : Number(n.toPrecision(3)));

const foods = new Map();
for (const f of csv('food.csv')) {
  // Capitals that are not a brand: the USDA's own notes, sizes and kinds.
  const plain = f.description.replace(/\b(USDA's|USDA|NLEA|NFS|NS|UHT|RTE|RTF|NFDM|TVP|USA|II|III|ABC|CCC|BV)\b/g, '');
  if (DROP_CATEGORIES.has(f.food_category_id) || BRAND.test(plain)) continue;
  foods.set(f.fdc_id, { id: Number(f.fdc_id), name: f.description, cat: Number(f.food_category_id), values: NUTRIENTS.map(() => null), measures: [] });
}
const slot = new Map(NUTRIENTS.map(([, id], i) => [String(id), i]));
for (const n of csv('food_nutrient.csv')) {
  const food = foods.get(n.fdc_id); const i = slot.get(n.nutrient_id);
  if (food && i !== undefined && n.amount !== '') food.values[i] = round(Number(n.amount));
}
for (const p of csv('food_portion.csv')) {
  const food = foods.get(p.fdc_id);
  const grams = Number(p.gram_weight); const amount = Number(p.amount) || 1;
  if (!food || !(grams > 0)) continue;
  // "cup, chopped", "large", "slice": what it is, with the words that say how it was measured, before any bracket.
  const words = (p.modifier || p.portion_description).split('(')[0].replace(/,/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!words || words.length > 40) continue;
  food.measures.push([words, round(grams / amount)]);
}
const out = {
  source: 'USDA FoodData Central, SR Legacy (April 2018). Public domain. Numbers are for 100 g; measures are grams for one of that measure.',
  nutrients: NUTRIENTS.map(([key]) => key),
  foods: [...foods.values()].filter((f) => f.values[0] !== null).map((f) => [f.id, f.name, f.cat, f.values, f.measures]),
};
const file = new URL('../core/src/foodTable.json', import.meta.url);
writeFileSync(file, JSON.stringify(out));
console.log(`${out.foods.length} foods, ${(JSON.stringify(out).length / 1e6).toFixed(2)} MB`);
