/** Foods that are made of, or nearly always hold, a watched nut: the 60-day test missed these. */
import { expect, it } from 'vitest';
import { ALLERGENS, findWords, type Term } from '../src/allergens.ts';

const terms = (...keys: string[]): Term[] => ALLERGENS.filter((a) => keys.includes(a.key)).flatMap((a) => a.words.map((word) => ({ allergen: a.key, word })));
const hits = (text: string, ...keys: string[]) => findWords(text, terms(...keys)).length > 0;

const tree = ['pesto', 'Basil Pesto', 'pesto sauce', 'pine kernels', 'pine kernel', 'Trail Mix', 'trail mixes', 'mixed nuts', 'nut mix', 'granola bars', 'Granola',
  'nougat', 'frangipane', 'amaretti', 'amaretto', 'baklava', 'Planters'];
const peanut = ['Skippy', 'SKIPPY peanut butter', 'Jif', 'Peter Pan', 'Planters', 'Nutter Butter', "Reese's", 'Reeses cups', 'satay', 'chicken satay skewers',
  'trail mix', 'Trail Mix', 'granola bars', 'mixed nuts', 'nut mix', 'Mazapán', 'chicken mole', 'pad thai', 'Snickers'];

it('guacamole is not mole', () => { expect(hits('guacamole', 'peanuts')).toBe(false); });
it.each(tree)('tree nuts are found in "%s"', (text) => { expect(hits(text, 'tree-nuts')).toBe(true); });
it.each(peanut)('peanuts are found in "%s"', (text) => { expect(hits(text, 'peanuts')).toBe(true); });

it('does not flag foods with none of them', () => {
  expect(hits('basil, olive oil, garlic', 'tree-nuts', 'peanuts')).toBe(false);
  expect(hits('Peanut free granola', 'peanuts')).toBe(true); // granola itself is still named: read the label
});

it('keeps a swap for pesto and pine kernels', () => {
  const swap = (word: string) => ALLERGENS.find((a) => a.key === 'tree-nuts')!.swaps[word];
  expect(swap('pesto')).toMatch(/sunflower/);
  expect(swap('pine kernel')).toMatch(/sunflower/);
});

// ---- through the household's allergy watch ----
import { beforeEach } from 'vitest';
import { allergies, ALLERGY_LINE } from '../src/allergens.ts';
import type { Db } from '../src/db.ts';
import { migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
});

it('flags meals typed by name, and says the app limit in the status', async () => {
  const a = allergies(db, ana);
  expect(await a.textFlags(['Peanut butter and banana sandwich'])).toEqual({ on: false, flags: [[]] });
  await a.watch('peanuts', true, 'Sam');
  await a.watch('tree-nuts', true, 'Sam');
  const r = await a.textFlags(['Peanut butter and banana sandwich', 'Plain rice', 'Pesto pasta']);
  expect(r.on).toBe(true);
  expect(r.flags[0]!.map((f) => f.word)).toContain('peanut butter');
  expect(r.flags[1]).toEqual([]);
  expect(r.flags[2]!.map((f) => f.word)).toEqual(['pesto']);
  expect((await a.status()).line).toBe(ALLERGY_LINE);
});

it('flags grocery lines for the new words', async () => {
  const a = allergies(db, ana);
  await a.watch('peanuts', true, null);
  await a.watch('tree-nuts', true, null);
  for (const label of ['Skippy', 'trail mix', 'pesto']) await db.run("INSERT INTO grocery (owner_id, label, done, created_at) VALUES (?, ?, 0, 'now')", [ana, label]);
  const ids = await db.all<{ id: number }>('SELECT id FROM grocery ORDER BY id');
  expect((await a.status()).grocery_ids).toEqual(ids.map((r) => r.id));
});

// ---- the leftover misses from the tester study ----
const found = (text: string, key: string) => hits(text, key);
it.each(['hamburger buns', 'hot dog bun', 'Buns', 'malt vinegar', 'malted barley', 'beer', 'beer battered fish', 'soy sauce', 'rolled oats', 'oats', 'oatmeal'])(
  'wheat is found in "%s"', (text) => { expect(found(text, 'wheat')).toBe(true); });
it.each(['Goldfish crackers', 'goldfish', 'pancake mix'])('dairy is found in "%s"', (text) => { expect(found(text, 'dairy')).toBe(true); });
it('eggs are found in pancake mix', () => { expect(found('pancake mix', 'eggs')).toBe(true); });
it.each(['hummus', 'Hummus dip', 'roasted garlic houmous'])('sesame is found in "%s"', (text) => { expect(found(text, 'sesame')).toBe(true); });
it('does not flag foods that only look close', () => {
  expect(found('bunch of cilantro', 'wheat')).toBe(false);
  expect(found('rice, beans, tomato', 'wheat')).toBe(false);
  expect(found('boat and goat cheese', 'wheat')).toBe(false);
  expect(found('oat milk', 'wheat')).toBe(false);
  expect(found('chickpeas, lemon, garlic', 'sesame')).toBe(false);
  expect(found('plain pancakes with syrup', 'eggs')).toBe(false);
  expect(found('goldfish bowl', 'wheat')).toBe(false);
  expect(found('salt, pepper, olive oil', 'dairy')).toBe(false);
});
