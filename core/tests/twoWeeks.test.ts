/** Plan 2 weeks: recipes ranked against the pantry, gap counts, taken days left alone, and the AI draft with a stand-in AI. */
import { beforeEach, expect, it } from 'vitest';
import { assistant, dinnerDraft } from '../src/assistant.ts';
import type { Fetcher, Sealer } from '../src/connections.ts';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { gapsOf, hasProtein, isFresh, planLength, twoWeeks, type Candidate } from '../src/twoWeeks.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const day = (n: number) => new Date(Date.UTC(2046, 2, 5 + n)).toISOString().slice(0, 10);
const recipe = (title: string, lines: string[]) => k.createRecipe({ title, ingredients_text: lines.join('\n'), steps_text: 'Cook.' });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
  await k.savePantry({ name: 'chicken thighs', quantity: 2, unit: 'lb', expires_on: day(2) });
  await k.savePantry({ name: 'spinach', quantity: 1, unit: 'bag', expires_on: day(3) });
  await k.savePantry({ name: 'rice', quantity: 2, unit: 'lb' });
  await k.savePantry({ name: 'black beans', quantity: 2, unit: 'can' });
  await k.savePantry({ name: 'pasta', quantity: 1, unit: 'lb' });
});

it('lists recipes that can be made with what is on hand, ready and soon-to-use first, then starred, then title', async () => {
  await recipe('Rice and beans', ['1 cup rice', '1 can black beans']);
  await recipe('Chicken and rice', ['1 lb chicken thighs', '1 cup rice']);
  await recipe('Spinach pasta', ['1 lb pasta', '1 bag spinach']);
  await recipe('Chicken and spinach pasta', ['1 lb chicken thighs', '1 bag spinach', '1 lb pasta', '1 cup cream']);
  await recipe('Turkey chili', ['1 lb ground turkey', '2 cans tomatoes', '1 can black beans', '1 onion', '1 tbsp chili powder']);
  await recipe('Plain toast', ['2 slices bread', '1 tbsp jam', '1 tbsp butter', '1 tsp cinnamon']);
  const all = await k.listRecipes();
  const beans = all.find((r) => r.title === 'Rice and beans')!;
  await k.setStar(beans.id, 'household', true);

  const picker = await twoWeeks(db, owner, clock).picker();
  const titles = picker.recipes.map((r) => r.title);
  // Chicken and rice uses chicken (2 days) and Spinach pasta uses spinach (3 days); Rice and beans uses nothing that is going soon but is starred.
  expect(titles).toEqual(['Chicken and rice', 'Spinach pasta', 'Rice and beans', 'Chicken and spinach pasta']);
  // Short of 4 or more foods, or nothing on hand: not listed.
  expect(titles).not.toContain('Turkey chili');
  expect(titles).not.toContain('Plain toast');
  const first = picker.recipes[0]!;
  expect([first.ready, first.uses, first.protein, first.missing]).toEqual([true, ['chicken thighs'], true, []]);
  const last = picker.recipes.at(-1)!;
  expect([last.ready, last.missing, last.uses]).toEqual([false, ['cream'], ['chicken thighs', 'spinach']]);
  expect(picker.recipes.find((r) => r.title === 'Rice and beans')!.star).toBe('household');
  expect(picker.soon).toEqual([{ name: 'chicken thighs', days_left: 2 }, { name: 'spinach', days_left: 3 }]);
  // Starts tomorrow, 14 days, none taken.
  expect([picker.start, picker.days.length, picker.days.at(-1)!.day, picker.days.every((d) => d.taken === null)]).toEqual(['2046-03-06', 14, '2046-03-19', true]);
});

it('a line with choices is had when any choice is on hand, and a staple counts as on hand', async () => {
  await recipe('Rice bowl', ['1 cup rice', '1 lb ground meat: turkey or chicken thighs', '1 tsp salt']);
  await recipe('Pepper pasta', ['1 lb pasta', '1 tsp pepper']);
  const food = (await k.foods()).find((f) => f.name === 'pepper')!;
  await k.setBuying(food.id, { staple: true });
  const picker = await twoWeeks(db, owner, clock).picker();
  const bowl = picker.recipes.find((r) => r.title === 'Rice bowl')!;
  expect(bowl.missing).toEqual(['salt']);
  expect(picker.recipes.find((r) => r.title === 'Pepper pasta')!.ready).toBe(true);
});

it('counts dinners with no protein and what the chosen recipes are short of, and adds nothing to the grocery list', async () => {
  await recipe('Spinach pasta', ['1 lb pasta', '1 bag spinach', '1 cup cream']);
  await recipe('Cream rice', ['1 cup rice', '1 cup cream']);
  await recipe('Chicken rice', ['1 lb chicken thighs', '1 cup rice', '1 lemon']);
  await recipe('Bean rice', ['1 can black beans', '1 cup rice', '1 lemon']);
  const ids = Object.fromEntries((await k.listRecipes()).map((r) => [r.title, r.id]));
  const t = twoWeeks(db, owner, clock);
  // Spinach pasta twice (counted once as a recipe), a dinner that is only words (id 0), and the rest.
  const gaps = await t.gaps([ids['Spinach pasta']!, ids['Spinach pasta']!, ids['Cream rice']!, ids['Chicken rice']!, ids['Bean rice']!, 0]);
  expect(gaps).toEqual({ dinners: 6, from_recipes: 5, no_protein: 3, short: [{ name: 'cream', recipes: 2 }, { name: 'lemon', recipes: 2 }] });
  expect(await k.listGrocery()).toEqual([]);
  expect(await t.gaps([])).toEqual({ dinners: 0, from_recipes: 0, no_protein: 0, short: [] });
});

it('protein is a plain word match on the ingredients', () => {
  for (const yes of ['ground turkey', 'chicken thighs', 'black beans', 'eggs', 'firm tofu', 'red lentils']) expect(hasProtein(yes), yes).toBe(true);
  for (const no of ['rice', 'spinach', 'eggplant', 'green beans', 'peanut butter', 'pasta']) expect(hasProtein(no), no).toBe(false);
  const c = (id: number, missing: string[]): Candidate => ({ recipe_id: id, title: 't', star: null, have: 1, total: 2, missing, uses: [], fresh: [], protein: false, ready: missing.length === 0 });
  expect(gapsOf([c(1, ['a']), null, c(2, [])]).no_protein).toBe(2);
});

it('puts dinners on the Week and skips days that already have a dinner, and lets other meals stand', async () => {
  const rice = await recipe('Chicken and rice', ['1 lb chicken thighs', '1 cup rice']);
  const pasta = await recipe('Spinach pasta', ['1 lb pasta', '1 bag spinach']);
  await k.addPlan({ day: day(2), meal: 'dinner', title: 'Takeout' });
  await k.addPlan({ day: day(3), meal: 'lunch', title: 'Soup' });
  const t = twoWeeks(db, owner, clock);
  const before = await t.picker();
  expect(before.days.filter((d) => d.taken).map((d) => [d.day, d.taken!.title])).toEqual([[day(2), 'Takeout']]);
  const done = await t.put([
    { day: day(1), recipe_id: rice.id }, { day: day(2), recipe_id: pasta.id }, { day: day(3), recipe_id: pasta.id },
    { day: day(1), recipe_id: pasta.id }, { day: day(4), title: 'Tacos' },
  ]);
  expect(done).toEqual({ added: 3, skipped: [day(2), day(1)] });
  const week = (await k.listPlan(day(1), 14)).filter((m) => m.meal === 'dinner').map((m) => [m.day, m.recipe_title ?? m.title]);
  expect(week).toEqual([[day(1), 'Chicken and rice'], [day(2), 'Takeout'], [day(3), 'Spinach pasta'], [day(4), 'Tacos']]);
  await expect(t.put([])).rejects.toMatchObject({ status: 400 });
  await expect(t.put([{ day: 'tomorrow', title: 'x' }])).rejects.toBeTruthy();
  // Days more than two weeks apart are refused, and nothing is added.
  await expect(t.put([{ day: day(5), title: 'Stew' }, { day: day(40), title: 'Chili' }])).rejects.toMatchObject({ status: 400 });
  // A dinner that can't be added leaves the Week as it was.
  await expect(t.put([{ day: day(6), title: 'Soup night' }, { day: day(7), recipe_id: 999999 }])).rejects.toMatchObject({ status: 404 });
  expect((await k.listPlan(day(1), 14)).filter((m) => m.meal === 'dinner')).toHaveLength(4);
});

// ---------- the AI draft, with a stand-in AI: no real service is ever called ----------
const sealer: Sealer = { seal: (s) => `sealed:${s}`, unseal: (s) => (s.startsWith('sealed:') ? s.slice(7) : null) };
type Asked = { url: string; body: { messages: { role: string; content: string }[] } };
function standIn(said: string) {
  const asked: Asked[] = [];
  const fetcher: Fetcher = async (url, _headers, send) => {
    asked.push({ url, body: JSON.parse(send!.body) });
    const text = JSON.stringify({ choices: [{ message: { content: said } }] });
    return { status: 200, type: 'application/json', json: async () => JSON.parse(text), bytes: async () => new TextEncoder().encode(text) };
  };
  return { asked, helper: assistant(db, owner, clock, { fetcher, sealer }) };
}

it('the AI draft is only a draft: it asks for open days, sends names and amounts only, and leaves taken days alone', async () => {
  await recipe('Chicken and rice', ['1 lb chicken thighs', '1 cup rice']);
  await k.addPlan({ day: day(2), meal: 'dinner', title: 'Takeout' });
  await k.createRecipe({ title: 'Secret family recipe', ingredients_text: '1 cup rice', steps_text: 'Cook.', notes: 'PRIVATE NOTE' });
  const said = '```json\n{"dinners":[{"day":"' + day(1) + '","dinner":"chicken and rice"},{"day":"' + day(2) + '","dinner":"Should not appear"},{"day":"' + day(3) + '","dinner":"Black bean tacos"},{"day":"2099-01-01","dinner":"Far away"}]}\n```';
  const { asked, helper } = standIn(said);
  await expect(helper.planTwoWeeks()).rejects.toMatchObject({ status: 409 });
  await helper.save({ enabled: true, url: 'http://localhost:1234/v1', model: 'stand-in' });
  const got = await helper.planTwoWeeks();
  expect(got.start).toBe('2046-03-06');
  expect(got.draft).toEqual([
    { day: day(1), title: 'Chicken and rice', recipe_id: expect.any(Number) },
    { day: day(3), title: 'Black bean tacos', recipe_id: null },
  ]);
  expect(got.taken).toEqual([{ day: day(2), title: 'Takeout' }]);
  expect(got.to).toBe('stand-in at http://localhost:1234/v1');
  // Only what the screen says: open days, pantry names and amounts, foods to use soon, recipe names.
  expect(Object.keys(got.given)).toEqual(['days_to_fill', 'pantry', 'use_soon', 'saved_recipes', 'fresh_recipes']);
  const sent = JSON.parse(asked[0]!.body.messages[1]!.content) as { days_to_fill: string[]; pantry: { name: string; amount?: string }[]; use_soon: string[]; saved_recipes: string[] };
  expect(sent.days_to_fill).toHaveLength(13);
  expect(sent.days_to_fill).not.toContain(day(2));
  expect(sent.pantry).toContainEqual({ name: 'rice', amount: '2 lb' });
  expect(sent.use_soon).toEqual(['chicken thighs', 'spinach']);
  expect(sent.saved_recipes).toContain('Chicken and rice');
  expect(JSON.stringify(asked)).not.toMatch(/PRIVATE NOTE|Cook\./);
  // Nothing landed on the Week.
  expect((await k.listPlan(day(1), 14)).map((m) => m.title)).toEqual(['Takeout']);
});

it('the AI draft gives an error for an answer that is no plan, and reads fenced or starred names', async () => {
  const { helper } = standIn('I cannot help with that.');
  await helper.save({ enabled: true, url: 'http://localhost:1234/v1', model: 'm' });
  await expect(helper.planTwoWeeks()).rejects.toMatchObject({ status: 400 });
  expect(dinnerDraft('{"dinners":[{"day":"2046-03-06","dinner":"Soup"}]}', ['2046-03-07'], [])).toEqual([]);
  expect(dinnerDraft('[{"day":"2046-03-06","dinner":"**Soup**"}]', ['2046-03-06'], [])).toEqual([{ day: '2046-03-06', title: 'Soup', recipe_id: null }]);
});

it('plans one week or two, and refuses other lengths', async () => {
  const t = twoWeeks(db, owner, clock);
  expect((await t.picker(day(1), 7)).days).toHaveLength(7);
  expect((await t.picker(day(1))).days).toHaveLength(14);
  expect((await t.picker(day(1), 14)).length).toBe(14);
  expect(() => planLength(10)).toThrow();
});

it('marks recipes with food that spoils within a week as fresh', async () => {
  for (const yes of ['lettuce', 'strawberries', 'bread', 'spinach']) expect(isFresh(yes), yes).toBe(true);
  for (const no of ['rice', 'onions', 'potatoes', 'canned tomatoes', 'carrots']) expect(isFresh(no), no).toBe(false);
  await recipe('Spinach pasta', ['1 lb pasta', '1 bag spinach']);
  await recipe('Rice and beans', ['1 cup rice', '1 can black beans']);
  const got = (await twoWeeks(db, owner, clock).picker(day(1))).recipes;
  expect(got.find((r) => r.title === 'Spinach pasta')!.fresh).toEqual(['spinach']);
  expect(got.find((r) => r.title === 'Rice and beans')!.fresh).toEqual([]);
});

it('the first trip of a two week plan buys fresh food only for the first week', async () => {
  const salad = await recipe('Big salad', ['1 head lettuce', '1 cup quinoa']);
  await k.addPlan({ day: day(1), meal: 'dinner', recipe_id: salad.id });
  await k.addPlan({ day: day(9), meal: 'dinner', recipe_id: salad.id });
  const all = (await k.planNeeds(day(1), 14)).lines;
  const first = (await k.planNeeds(day(1), 14, 'first')).lines;
  const amount = (lines: typeof all, name: string) => lines.find((l) => l.name.toLowerCase().includes(name))?.need;
  expect(amount(all, 'quinoa')).toBe(amount(first, 'quinoa'));
  expect(amount(all, 'lettuce')).toMatch(/^2/);
  expect(amount(first, 'lettuce')).toMatch(/^1/);
  // A plan of a week or less is the same list either way.
  expect((await k.planNeeds(day(1), 7, 'first')).lines).toEqual((await k.planNeeds(day(1), 7)).lines);
});
