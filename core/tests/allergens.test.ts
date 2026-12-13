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
  await a.addWord('dairy', 'Skyr');
  expect(await a.flagsFor('1 cup skyr')).toHaveLength(1);
  await expect(a.addWord('nope', 'x')).rejects.toEqual(problem(400));
  const own = (await a.setup()).allergens.find((x) => x.key === 'dairy')!.words.find((w) => w.word === 'skyr')!;
  await a.removeWord(own.id!);
  expect(await a.flagsFor('1 cup skyr')).toEqual([]);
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
  expect(clear.line).toBe('Checked on Dec 10: none of your watched words found. Labels change, so check it each time.');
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
