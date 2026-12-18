/** Allergy label check and swaps: the word matching, the household's choices, and the words that are used (never "safe"). */
import { beforeEach, expect, it } from 'vitest';
import { allergies, ALLERGENS, findWords, resultLine, type Term } from '../src/allergens.ts';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let day = '2046-12-09';
const clock = Object.assign(() => new Date(2046, 11, 9, 10, 0, 0), { today: () => day });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const terms = (...keys: string[]): Term[] => ALLERGENS.filter((a) => keys.includes(a.key)).flatMap((a) => a.words.map((word) => ({ allergen: a.key, word })));
const found = (text: string, ...keys: string[]) => findWords(text, terms(...keys)).map((h) => h.word);

beforeEach(async () => {
  day = '2046-12-09';
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
});

it('finds whole words, in any case, with plurals', () => {
  expect(found('1 cup MILK', 'dairy')).toEqual(['milk']);
  expect(found('2 eggs, beaten', 'eggs')).toEqual(['egg']);
  expect(found('Ingredients: sugar, whey powder, Butter, cheeses', 'dairy')).toEqual(['butter', 'cheese', 'whey']);
  expect(found('sauce with anchovies', 'fish')).toEqual(['anchovy']);
});

it('knows some plain extra words', () => {
  expect(found('1 tbsp coffee creamer', 'dairy')).toEqual(['creamer']);
  expect(found('feta and brie', 'dairy')).toEqual(['brie', 'feta']);
  expect(found('2 yolks', 'eggs')).toEqual(['yolk']);
  expect(found('arachis oil', 'peanuts')).toEqual(['arachis oil']);
  expect(found('grilled flounder', 'fish')).toEqual(['flounder']);
  expect(found('1 cup orzo', 'wheat')).toEqual(['orzo']);
  expect(found('a peeled apple', 'fish')).toEqual([]);
});

it('does not find a word inside a longer, different word', () => {
  expect(found('1 eggplant, diced', 'eggs')).toEqual([]);
  expect(found('butternut squash', 'dairy')).toEqual([]);
  expect(found('1 cup buckwheat', 'wheat')).toEqual([]);
  expect(found('nutmeg and coconut', 'tree-nuts')).toEqual([]);
  expect(found('goldfish crackers', 'fish')).toEqual([]);
});

it('skips phrases that only look like the allergen', () => {
  expect(found('2 tbsp peanut butter', 'dairy')).toEqual([]);
  expect(found('2 tbsp peanut butter', 'peanuts')).toEqual(['peanut butter']);
  expect(found('1/2 tsp cream of tartar', 'dairy')).toEqual([]);
  expect(found('1 can coconut milk', 'dairy')).toEqual([]);
  expect(found('1 cup almond milk', 'dairy')).toEqual([]);
  expect(found('1 cup almond milk', 'tree-nuts')).toEqual(['almond milk']);
  expect(found('1 cup rice flour', 'wheat')).toEqual([]);
  expect(found('1 cup flour', 'wheat')).toEqual(['flour']);
  expect(found('2 oyster mushrooms', 'shellfish')).toEqual([]);
  expect(found('oyster sauce', 'shellfish')).toEqual(['oyster sauce']);
});

it('a longer word wins over the shorter one it holds, and a word is listed once', () => {
  expect(found('1 cup sour cream and more sour cream', 'dairy')).toEqual(['sour cream']);
  expect(found('milk chocolate, milk', 'dairy')).toEqual(['milk']);
});

it('finds egg substitute, joined and hyphen-split words, and the extra fish words', () => {
  expect(found('1 cup egg substitute', 'eggs')).toEqual(['egg']);
  expect(found('egg free mayo', 'eggs')).toEqual([]);
  expect(found('pea-nuts, salt', 'peanuts')).toEqual(['peanut']);
  expect(found('almondmilk and peanutbutter', 'tree-nuts')).toEqual(['almondmilk']);
  expect(found('peanutbutter', 'peanuts')).toEqual(['peanutbutter']);
  expect(found('codfish, whitefish', 'fish')).toEqual(['codfish', 'whitefish']);
  expect(found('tobiko roe, caviar, dashi', 'fish')).toEqual(['roe', 'caviar', 'dashi']);
});

it('does not flag plain foods because a short word sits inside them', () => {
  expect(found('Monroe, heroes, a stroller, brown rice', 'fish')).toEqual([]);
  expect(found('shaved ice and a sandwich', 'fish')).toEqual([]);
  expect(found('an egg-free cake, gluten-free bread', 'eggs')).toEqual([]);
});

it('says it could not read a label in letters it cannot read, never none found', async () => {
  const a = allergies(db, ana, clock);
  const cook = kitchen(db, ana, clock);
  await cook.savePantry({ name: 'Noodles', quantity: 1, unit: 'box' });
  const food = (await db.get<{ id: number }>("SELECT id FROM ingredients WHERE name = 'Noodles'"))!.id;
  await a.watch('dairy', true);
  const none = await a.check('牛奶, 小麦粉, 食塩', food);
  expect(none.readable).toBe('none');
  expect(none.line).toMatch(/could not read/i);
  expect(none.line).not.toMatch(/none of your watched words/);
  // The kept result says the same later, and the grocery line says to check the label.
  expect((await a.status()).foods[0]!.line).toMatch(/could not read/i);
  await cook.addGrocery({ label: 'Noodles' });
  const gid = (await db.get<{ id: number }>("SELECT id FROM grocery WHERE label = 'Noodles'"))!.id;
  expect((await a.status()).grocery_ids).toContain(gid);
  const only = await a.check('12, 3%', null);
  expect(only.readable).toBe('none');
  const part = await a.check('sugar, 牛奶, 小麦粉, salt', null);
  expect(part.readable).toBe('partly');
  expect(part.line).toMatch(/could not read/i);
  expect(part.line).not.toMatch(/none of your watched words/);
  const mixed = await a.check('sugar, whey, 牛奶', null);
  expect(mixed.line).toMatch(/found whey/);
  expect(mixed.line).toMatch(/could not read/i);
  const fine = await a.check('Jalapeño, crème, Nestlé, rice', null);
  expect(fine.readable).toBe('ok');
  expect(fine.line).toMatch(/none of your watched words/);
  for (const l of [none.line, part.line, mixed.line]) expect(l).not.toMatch(/safe|free of|-free|free from/i);
});

it('says nothing is watched until an allergen is picked, and the check refuses', async () => {
  const a = allergies(db, ana, clock);
  expect((await a.setup()).on).toBe(false);
  expect(await a.flagsFor('1 cup milk')).toEqual([]);
  await expect(a.check('milk', null)).rejects.toEqual(problem(409));
});

it('flags a recipe line with a swap, keeps the household changes, and leaves the built-in list alone', async () => {
  const a = allergies(db, ana, clock);
  const cook = kitchen(db, ana, clock);
  const r = await cook.createRecipe({ title: 'Pancakes', ingredients_text: '1 cup milk\n2 eggs\n1 cup flour', steps_text: 'Mix.' });
  await a.watch('dairy', true, 'Hank');
  await a.watch('eggs', true);
  const flags = (await a.recipe(r.id)).flags;
  const lines = Object.values(flags);
  expect(lines.length).toBe(2);
  expect(lines.flat().map((f) => [f.word, f.swap])).toEqual([['milk', 'oat milk or soy milk, same amount'], ['egg', expect.stringContaining('flax')]]);
  expect((await a.recipeIds()).ids).toEqual([r.id]);
  // What it holds, by allergen, for a meal planned from it on the Week.
  expect((await a.recipeIds()).found[String(r.id)]).toEqual([{ allergen: 'dairy', label: 'Dairy', words: ['milk'] }, { allergen: 'eggs', label: 'Eggs', words: ['egg'] }]);
  // Change a swap, remove one, add one.
  await a.setSwap('dairy', 'milk', 'rice milk, same amount');
  await a.setSwap('eggs', 'egg', '');
  await a.setSwap('dairy', 'kefir', 'plant yogurt thinned with water');
  expect(Object.values((await a.recipe(r.id)).flags).flat().map((f) => [f.word, f.swap])).toEqual([['milk', 'rice milk, same amount'], ['egg', null]]);
  const setup = await a.setup();
  expect(setup.allergens.find((x) => x.key === 'dairy')!.swaps.find((s) => s.word === 'milk')).toMatchObject({ text: 'rice milk, same amount', changed: true });
  expect(ALLERGENS.find((x) => x.key === 'dairy')!.swaps.milk).toBe('oat milk or soy milk, same amount');
  await a.resetSwap('dairy', 'milk');
  expect(Object.values((await a.recipe(r.id)).flags).flat()[0]!.swap).toBe('oat milk or soy milk, same amount');
  // Own words.
  await a.addWord('dairy', 'Labneh');
  expect(await a.flagsFor('1 cup labneh')).toHaveLength(1);
  await expect(a.addWord('nope', 'x')).rejects.toEqual(problem(400));
  const own = (await a.setup()).allergens.find((x) => x.key === 'dairy')!.words.find((w) => w.word === 'labneh')!;
  await a.removeWord(own.id!);
  expect(await a.flagsFor('1 cup labneh')).toEqual([]);
  // Turning one off.
  await a.watch('eggs', false);
  expect((await a.setup()).allergens.find((x) => x.key === 'eggs')!.watching).toBe(false);
});

it('a label check keeps the day and what was found on the food, and never promises', async () => {
  const a = allergies(db, ana, clock);
  const cook = kitchen(db, ana, clock);
  await cook.savePantry({ name: 'Crackers', quantity: 1, unit: 'box' });
  const food = (await db.get<{ id: number }>("SELECT id FROM ingredients WHERE name = 'Crackers'"))!.id;
  await a.watch('dairy', true);
  const hit = await a.check('Flour, salt, WHEY powder, palm oil', food);
  expect(hit.line).toBe('Checked on Dec 9: found whey (dairy)');
  expect(hit.found[0]).toMatchObject({ word: 'whey', allergen: 'dairy' });
  expect((await a.status()).foods[0]).toMatchObject({ name: 'Crackers', checked_on: '2046-12-09', text: 'Flour, salt, WHEY powder, palm oil' });
  day = '2046-12-10';
  const clear = await a.check('Rice, salt', food);
  expect(clear.line).toBe('Checked on Dec 10: none of your watched words found. It knows English and Spanish words only. Labels change, so check it each time.');
  for (const line of [hit.line, clear.line, resultLine('2046-12-09', [])]) expect(line).not.toMatch(/safe|free of|-free|free from|allergen-free|dairy free/i);
  await expect(a.check('', food)).rejects.toEqual(problem(400));
  await expect(a.check('milk', 999)).rejects.toEqual(problem(404));
});

it('a grocery line says to check the label when its name is a watched word or it was flagged before', async () => {
  const a = allergies(db, ana, clock);
  const cook = kitchen(db, ana, clock);
  await a.watch('dairy', true);
  await cook.addGrocery({ label: 'Milk' });
  await cook.addGrocery({ label: 'Crackers' });
  await cook.addGrocery({ label: 'Apples' });
  const label = async (ids: number[]) => (await db.all<{ label: string }>(`SELECT label FROM grocery WHERE id IN (${ids.join(',') || '0'}) ORDER BY label`)).map((r) => r.label);
  expect(await label((await a.status()).grocery_ids)).toEqual(['Milk']);
  const crackers = (await db.get<{ ingredient_id: number }>("SELECT ingredient_id FROM grocery WHERE label = 'Crackers'"))!.ingredient_id;
  await a.check('wheat, whey', crackers);
  expect(await label((await a.status()).grocery_ids)).toEqual(['Crackers', 'Milk']);
  // Checked and nothing found: not flagged by that check alone.
  await a.check('wheat', crackers);
  expect(await label((await a.status()).grocery_ids)).toEqual(['Milk']);
});

async function watchAll(a: ReturnType<typeof allergies>) {
  for (const x of ALLERGENS) await a.watch(x.key, true);
}

it('reads Spanish labels: milk, eggs, nuts, wheat, soy, with and without accents', async () => {
  const a = allergies(db, ana, clock);
  await watchAll(a);
  const words = async (t: string) => (await a.check(t, null)).found.map((f) => f.word).sort();
  expect(await words('CONTIENE LECHE Y NUECES')).toEqual(['leche', 'nuez']);
  expect(await words('Ingredientes: harina de trigo, leche, huevo, cacahuate, soya')).toEqual(['cacahuate', 'harina', 'huevo', 'leche', 'soya', 'trigo']);
  expect(await words('Contiene: cacahuete, mani, soja, ajonjolí, sésamo, camarón, mariscos')).toEqual(['ajonjoli', 'cacahuete', 'camaron', 'mani', 'mariscos', 'sesamo', 'soja']);
  expect(await words('crema, suero de leche, caseína, mantequilla, queso')).toEqual(['caseina', 'crema', 'mantequilla', 'queso', 'suero de leche']);
  expect(await words('cebada, centeno, gluten, nueces, almendras')).toEqual(['almendra', 'cebada', 'centeno', 'gluten', 'nuez']);
  expect(await words('Atún y bacalao con gambas')).toEqual(['atun', 'bacalao', 'gamba']);
});

it('Spanish exceptions skip only their own words', async () => {
  const a = allergies(db, ana, clock);
  await watchAll(a);
  const words = async (t: string) => (await a.check(t, null)).found.map((f) => f.word).sort();
  expect(await words('nuez moscada, sal')).toEqual([]);
  expect(await words('leche de coco, sal')).toEqual([]);
  expect(await words('leche de almendra')).toEqual(['almendra']);
  expect(await words('galletas sin gluten, sal')).toEqual([]);
  expect(await words('sin gluten, libre de lactosa, nuez moscada, leche, huevo')).toEqual(['huevo', 'leche']);
  expect(await words('nuez moscada y nueces')).toEqual(['nuez']);
  expect(await words('mantequilla de cacahuate')).toEqual(['cacahuate']);
});

it('the new Spanish words do not flag ordinary English labels or recipe lines', () => {
  const all = ALLERGENS.map((x) => x.key);
  for (const line of ['1 tbsp oil for the pan', 'Heat a pan over medium heat', 'salt, sugar, vinegar, cocoa, rice, corn, water', '1 sal', 'Clara added vanilla', 'a nata de coco-free', 'pasta water, natural flavor', 'monkey bread']) {
    const hits = found(line, ...all).filter((w) => !['pasta', 'bread', 'nut'].includes(w));
    expect(hits, line).toEqual([]);
  }
});

it('a label in another language is at best partly read, never a plain none found', async () => {
  const a = allergies(db, ana, clock);
  await watchAll(a);
  for (const label of ['Ingrédients: lait, œufs, arachides', 'Zutaten: Weizenmehl, Milch, Eier', 'Ingredienti: farina, uova, zucchero', 'Ingredientes: leite, ovos, amendoim', 'Ingrediënten: melk, eieren, suiker']) {
    const r = await a.check(label, null);
    expect(r.readable, label).not.toBe('ok');
    expect(r.line, label).not.toMatch(/none of your watched words/);
  }
  // English and Spanish labels are still fully read.
  expect((await a.check('Sugar, salt, water', null)).readable).toBe('ok');
  expect((await a.check('Ingredientes: azúcar, sal, agua', null)).readable).toBe('ok');
});

it('a letter from another script makes it partly read, but a lone Greek letter on an English label does not', async () => {
  const a = allergies(db, ana, clock);
  await watchAll(a);
  const sugar = await a.check('Sugar, salt. Contains 卵', null);
  expect(sugar.readable).toBe('partly');
  expect(sugar.line).not.toMatch(/none of your watched words/);
  expect((await a.check('Sugar, Кефир, salt', null)).readable).toBe('partly');
  expect((await a.check('Water, β-carotene, α-tocopherol, vitamin B12 (30 μg)', null)).readable).toBe('ok');
  expect((await a.check('Jalapeño, crème, Nestlé, rice', null)).readable).toBe('ok');
});

it('the plain none found line says the check knows English and Spanish words only', async () => {
  const a = allergies(db, ana, clock);
  await a.watch('dairy', true);
  const clear = await a.check('Rice, salt', null);
  expect(clear.line).toBe('Checked on Dec 9: none of your watched words found. It knows English and Spanish words only. Labels change, so check it each time.');
});

it('a food checked before the words grew gets the new words worked out again from its kept text, joined with what was stored', async () => {
  const a = allergies(db, ana, clock);
  const cook = kitchen(db, ana, clock);
  await cook.savePantry({ name: 'Cake mix', quantity: 1, unit: 'box' });
  const food = (await db.get<{ id: number }>("SELECT id FROM ingredients WHERE name = 'Cake mix'"))!.id;
  await a.watch('eggs', true);
  await a.watch('dairy', true);
  await db.run('UPDATE ingredients SET allergen_checked_on = ?, allergen_found = ?, allergen_text = ? WHERE id = ?',
    ['2046-12-01', JSON.stringify([{ allergen: 'dairy', word: 'milk' }]), 'milk powder, egg substitute, sugar', food]);
  const row = (await a.status()).foods[0]!;
  expect(row.found.map((f) => f.word).sort()).toEqual(['egg', 'milk', 'milk powder']);
  expect(row.line).toMatch(/found/);
  expect(row.line).not.toMatch(/none of your watched words/);
  // Text is the only thing the stored result is joined with: nothing in the database changed.
  expect(JSON.parse((await db.get<{ allergen_found: string }>('SELECT allergen_found FROM ingredients WHERE id = ?', [food]))!.allergen_found)).toEqual([{ allergen: 'dairy', word: 'milk' }]);
});

it('a comma, a bullet or a new line keeps two foods apart: "soy, milk" is soy and milk, not soy milk', () => {
  for (const label of ['CONTAINS: SOY, MILK.', 'Wheat, Tree Nuts, Milk', 'Rice, milk, sugar', 'Soy/milk', 'Soy & milk', 'Soy • Milk', 'Soy; milk', 'Soy - milk', 'Soy (milk)', 'Soy\nMilk\nSugar', 'Coconut\r\nMilk', 'Almond, milk', 'Oat,milk']) {
    expect(found(label, 'dairy'), label).toContain('milk');
  }
  expect(found('Sugar, cocoa, butter, salt', 'dairy')).toContain('butter');
  expect(found('Coconut, flour, sugar', 'wheat')).toContain('flour');
  // The real ones are still skipped, with or without a comma after them.
  for (const label of ['soy milk', 'Coconut milk, sugar', 'cocoa butter, sugar', 'peanut butter', 'cream of tartar']) expect(found(label, 'dairy'), label).toEqual([]);
  // A phrase broken over two lines of a label is still found.
  expect(found('may contain tree\nnuts', 'tree-nuts')).toContain('tree nut');
});

it('every phrase that is skipped for an allergen is not skipped when a comma splits it before a watched word', () => {
  for (const a of ALLERGENS) for (const phrase of a.except ?? []) {
    const words = phrase.split(/\s+/);
    for (let cut = 1; cut < words.length; cut += 1) {
      const rest = words.slice(cut).join(' ');
      const alone = findWords(rest, terms(a.key)).map((h) => h.word);
      const split = findWords(`${words.slice(0, cut).join(' ')}, ${rest}`, terms(a.key)).map((h) => h.word);
      for (const w of alone) expect(split, `${phrase} split at ${cut}`).toContain(w);
    }
  }
});

it('words run together are found', () => {
  expect(found('milkfat, sugar', 'dairy')).toEqual(['milkfat']);
  expect(found('eggwhite powder', 'eggs')).toEqual(['eggwhite']);
  expect(found('wheatflour', 'wheat')).toEqual(['wheatflour']);
});

it('names the food on labels that were once missed', () => {
  const must: Record<string, string[]> = {
    dairy: ['SOY \u25cf MILK', 'Soy \u25a0 Milk', 'SOY > MILK', 'SOY\u00ae MILK', 'Coconut -Milk', 'Soy\tMilk', 'Contains: Dairy', 'grasa láctea', 'proteínas lácteas', 'grasa butírica', 'half & half', 'curd',
      'CONTAINS WHEAT SOY MILK', 'Contains Cashew Milk Wheat', 'CONTAINSMILK', 'Almond milk chocolate', 'M1LK', 'MlLK', 'rnilk', 'non-dairy creamer',
      'CONTAINS: WHEAT SOY MILK', 'Contains: Wheat Soy Milk Egg', 'MAY CONTAIN: TREE NUTS ALMOND MILK', 'Contains: wheat, soy milk', 'MILK\u200bEGG', 'MI\u200bLK', 'SOY \u2019 MILK', "SOY' MILK"],
    eggs: ['claras', '6 large eggs free-range', '1 egg free range'],
    fish: ['hake', 'sole', 'swai', 'whiting', '\ufb01sh'],
    shellfish: ['Contains crustaceans', 'mollusks', 'molluscs', 'crabmeat', 'shell fish', 'shell\ufb01sh'],
    sesame: ['halva', 'tahín'],
    soy: ['bean curd', 'TVP', 'soyabean', 'SOYBEANOIL', 'S0Y'],
    peanuts: ['ground nuts', 'Not suitable for peanut allergy sufferers'],
    'tree-nuts': ['TREENUTS'],
    wheat: ['enriched \ufb02our', 'rye'],
  };
  for (const [key, labels] of Object.entries(must)) for (const label of labels) expect(found(label, key), label).not.toEqual([]);
});

it('still skips the phrases that are not the food', () => {
  const none: Record<string, string[]> = {
    dairy: ['soy milk', 'soy-milk', 'coconut\u00a0milk', '1 cup oat milk, warm', 'dairy-free', 'non-dairy', 'bean curd', 'leche de coco', 'butternut squash', 'Contains 2% or less of coconut milk', 'Contains: soy. Made with oat milk', 'Distributed by Sunny Dairy Farms'],
    eggs: ['egg-free', 'eggplant'], wheat: ['gluten-free flour', 'buckwheat'], 'tree-nuts': ['nut free', 'nutmeg'], peanuts: ['peanut-free'], fish: ['se basa en maíz', 'sole distributor'],
  };
  for (const [key, labels] of Object.entries(none)) for (const label of labels) expect(found(label, key), label).toEqual([]);
});

it('a label too long to keep whole says part of it was not read', async () => {
  const a = allergies(db, ana, clock);
  await a.watch('dairy', true);
  const said = await a.check('sugar, '.repeat(1000) + 'milk', null);
  expect(said.readable).toBe('partly');
  expect(said.line).toMatch(/could not read all of this label/);
});

it('a very long label with every allergen watched is read quickly', () => {
  const all = ALLERGENS.flatMap((a) => a.words.map((word) => ({ allergen: a.key, word })));
  const began = performance.now();
  for (let i = 0; i < 20; i += 1) findWords('a,'.repeat(3000), all);
  expect(performance.now() - began).toBeLessThan(3000);
});
