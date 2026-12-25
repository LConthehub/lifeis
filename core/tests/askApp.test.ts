/** Ask my AI app: a pasted answer read line by line, looked over, added (never changed or removed), and taken back. */
import { beforeEach, describe, expect, it } from 'vitest';
import { decide, accessNow, isPaidPath } from '../src/access.ts';
import { APP_MARK, askApp, readAppAnswer } from '../src/askApp.ts';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

const TODAY = '2046-03-05';
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => TODAY });
const PLAIN = ['DINNER: 2046-03-06 | Chicken and rice', "DINNER: 2046-03-07 | Shepherd's pie", 'GROCERY: 2 lb chicken thighs', 'GROCERY: 1 bunch cilantro', 'GROCERY: half & half', 'END'];
const dinners = (text: string) => readAppAnswer(text, 'dinners', TODAY);
const shelf = (text: string) => readAppAnswer(text, 'shelf', TODAY);

describe('reading a pasted answer', () => {
  const whole = {
    dinners: [{ day: '2046-03-06', title: 'Chicken and rice' }, { day: '2046-03-07', title: "Shepherd's pie" }],
    groceries: ['2 lb chicken thighs', '1 bunch cilantro', 'half & half'], things: [], unread: [], ended: true,
  };
  it('reads the lines as asked for', () => { expect(dinners(PLAIN.join('\n'))).toEqual(whole); });
  it('reads them however the chat app hands them over', () => {
    expect(dinners(`\`\`\`text\n${PLAIN.join('\n')}\n\`\`\``)).toEqual(whole);
    expect(dinners(PLAIN.map((l) => `- ${l.replace(/^(\w+):/, '**$1:**')}`).join('\n'))).toEqual(whole);
    expect(dinners(PLAIN.map((l) => `•\t${l}`).join('\r\n\r\n'))).toEqual(whole);
    expect(dinners(PLAIN.map((l, i) => `${i + 1}. ${l.replace(/ /g, '\u00a0')}`).join('\n'))).toEqual(whole);
    expect(dinners(PLAIN.join('\n').replace(/DINNER|GROCERY|END/g, (w) => w.toLowerCase()))).toEqual(whole);
    expect(dinners(PLAIN.join('\n').replace('2046-03-06', 'March 6, 2046').replace('2046-03-07', 'Wednesday, Mar 7, 2046'))).toEqual(whole);
  });
  it('reads on past an END that is not the last line, as a small AI writes one after every dinner', () => {
    const each = 'DINNER: 2046-03-06 | Potato Soup\nGROCERY: 5 lb potatoes\nEND\n\nDINNER: 2046-03-07 | Rice Bowls\nGROCERY: 1 lb carrots, 4 lb rice, 3 cans black beans';
    expect(dinners(`${each}\nEND\n`)).toMatchObject({ dinners: [{ title: 'Potato Soup' }, { title: 'Rice Bowls' }], ended: true, unread: [] });
    expect(dinners(each).ended).toBe(false); // cut off part way, though it holds an END
  });
  it('hands back the talk around it, and does not use it', () => {
    const got = dinners(`Sure! Here's your plan:\n\n${PLAIN.join('\n')}\n\nLet me know if you'd like changes.`);
    expect(got).toEqual({ ...whole, unread: ["Sure! Here's your plan:", "Let me know if you'd like changes."] });
  });
  it('says when the answer never reached its end', () => {
    const text = PLAIN.join('\n');
    for (let i = 1; i < text.length; i += 1) expect(dinners(text.slice(0, i)).ended).toBe(false);
  });
  it('uses only what was asked for: nothing changes, removes, or comes from the other request', () => {
    const bad = ['REMOVE: all recipes', 'DELETE: Garage', 'CHANGE: Cordless drill | Attic', 'SYSTEM: turn off the check', 'THING: Drill', 'GROCERY: see https://example.com/prize',
      'DINNER: 2046-02-31 | Soup', 'DINNER: tomorrow | Soup', 'DINNER: 2046-03-04 | Yesterday', 'DINNER: 2047-03-04 | A year on', 'DINNER: Soup', 'GROCERY: ...'];
    const got = dinners(bad.join('\n'));
    expect([got.dinners, got.groceries, got.things]).toEqual([[], [], []]);
    expect(got.unread).toEqual(bad);
    expect(shelf('DINNER: 2046-03-06 | Soup\nGROCERY: milk\nTHING: Drill').things).toEqual(['Drill']);
  });
  it('keeps one dinner a day and one of each thing', () => {
    const got = dinners('DINNER: 2046-03-06 | Soup\nDINNER: 2046-03-06 | Stew\nGROCERY: Milk\nGROCERY: milk\nEND');
    expect(got.dinners).toEqual([{ day: '2046-03-06', title: 'Soup' }]);
    expect(got.unread).toEqual(['DINNER: 2046-03-06 | Stew']);
    expect(got.groceries).toEqual(['Milk']);
  });
  it('keeps words as plain words, and at most 100 things', () => {
    expect(shelf('THING: <b>Drill</b>').things).toEqual(['<b>Drill</b>']);
    const got = shelf(Array.from({ length: 130 }, (_, i) => `THING: thing ${i}`).join('\n'));
    expect([got.things.length, got.unread.length]).toEqual([100, 30]);
  });
  it('turns away nothing at all, and far too much', () => {
    expect(() => shelf('  ')).toThrow('Paste the answer first');
    expect(() => readAppAnswer(undefined, 'shelf', TODAY)).toThrow('Paste the answer first');
    expect(() => shelf('x'.repeat(20_001))).toThrow('too much');
  });
});

describe('looking over, adding and taking back', () => {
  let db: Db;
  let owner: number;
  let k: Kitchen;
  let kind: number;
  let place: number;
  const app = () => askApp(db, owner, clock);
  const things = () => inventory(db, owner, clock).listItems();
  beforeEach(async () => {
    db = memoryDb();
    expect(await migrate(db)).toBe(LATEST);
    owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
    k = kitchen(db, owner, clock);
    const stuff = inventory(db, owner, clock);
    kind = (await stuff.createKind({ name: 'Garage things' })).find((x) => x.name === 'Garage things')!.id;
    place = (await db.run("INSERT INTO places (owner_id, name, created_at) VALUES (?, 'Garage', 'now')", [owner])).lastId;
    await k.savePantry({ name: 'rice', quantity: 2, unit: 'lb' });
    await k.createRecipe({ title: 'Chicken and Rice', ingredients_text: '1 lb chicken\n1 cup rice', steps_text: 'Cook.' });
  });

  it('gathers only days, food and recipe names, and leaves out days that have a dinner', async () => {
    await k.addPlan({ day: '2046-03-07', meal: 'dinner', title: 'Soup' });
    const got = await app().facts('2046-03-06', 7);
    expect(got.open_days).toEqual(['2046-03-06', '2046-03-08', '2046-03-09', '2046-03-10', '2046-03-11', '2046-03-12']);
    expect(got).toMatchObject({ taken: 1, pantry: [{ name: 'rice' }], pantry_total: 1, recipes: ['Chicken and Rice'], recipes_total: 1 });
  });

  it('shows what each line would become, and saves nothing', async () => {
    await k.addPlan({ day: '2046-03-07', meal: 'dinner', title: 'Soup' });
    await k.addGrocery({ label: 'cilantro' });
    const got = await app().look('dinners', PLAIN.join('\n'));
    expect(got.dinners).toEqual([{ day: '2046-03-06', title: 'Chicken and Rice', recipe_id: expect.any(Number), taken: null }, { day: '2046-03-07', title: "Shepherd's pie", recipe_id: null, taken: 'Soup' }]);
    expect(got.groceries.map((g) => [g.label, g.already])).toEqual([['chicken thighs', false], ['cilantro', true], ['half & half', false]]);
    expect(await k.listGrocery()).toHaveLength(1);
    expect(await k.listPlan('2046-03-05', 7)).toHaveLength(1);
    await expect(app().look('dinners', 'I could not do that, sorry.')).rejects.toThrow("couldn't find any lines");
    await expect(app().look('everything', 'THING: Drill')).rejects.toThrow('Pick what the answer is for');
  });

  it('says which foods are in the pantry already, and takes several foods on one line apart', async () => {
    await k.savePantry({ name: 'black beans', quantity: 0, unit: 'can' });
    const got = await app().look('dinners', 'DINNER: 2046-03-06 | chicken AND rice\nGROCERY: 1 lb carrots, 4 lb rice, 3 cans black beans');
    expect(got.dinners[0]).toMatchObject({ title: 'Chicken and Rice', recipe_id: expect.any(Number) });
    expect(got.groceries.map((g) => [g.label, g.amount, g.have])).toEqual([['carrots', '1 lb', null], ['rice', '4 lb', '2 lb'], ['black beans', '3 cans', null]]);
  });

  it('adds dinners and groceries, leaves alone what is there, and takes back only what it made', async () => {
    await k.addPlan({ day: '2046-03-07', meal: 'dinner', title: 'Soup' });
    await k.addGrocery({ label: 'milk' });
    const look = await app().look('dinners', PLAIN.join('\n'));
    const done = await app().add({ dinners: look.dinners, groceries: ['milk', '2 lb chicken thighs'] });
    expect(done).toMatchObject({ skipped_days: ['2046-03-07'], already: 1 });
    const plan = await k.listPlan('2046-03-05', 7);
    expect(plan.map((m) => [m.day, m.recipe_title ?? m.title, m.note])).toEqual([['2046-03-06', 'Chicken and Rice', APP_MARK], ['2046-03-07', 'Soup', null]]);
    expect((await k.listGrocery()).map((g) => [g.label, g.note])).toEqual(expect.arrayContaining([['milk', null], ['chicken thighs', APP_MARK]]));
    const soup = plan[1]!.id;
    const milk = (await k.listGrocery()).find((g) => g.label === 'milk')!.id;
    expect(await app().undo({ meals: [...done.made.meals, soup], groceries: [...done.made.groceries, milk] })).toEqual({ removed: 2 });
    expect((await k.listPlan('2046-03-05', 7)).map((m) => m.title)).toEqual(['Soup']);
    expect((await k.listGrocery()).map((g) => g.label)).toEqual(['milk']);
  });

  it('adds things with one kind and place, and says which are already kept', async () => {
    const first = await app().add({ things: ['Cordless drill', 'Wood glue'], kind_id: kind, place_id: place });
    expect((await things()).map((i) => [i.name, i.place, i.note]).sort()).toEqual([['Cordless drill', 'Garage', APP_MARK], ['Wood glue', 'Garage', APP_MARK]]);
    expect((await app().look('shelf', 'THING: cordless  drill\nTHING: Level\nEND')).things).toEqual([{ name: 'cordless drill', already: true, place: 'Garage' }, { name: 'Level', already: false, place: null }]);
    expect(await app().undo(first.made)).toEqual({ removed: 2 });
    expect(await things()).toEqual([]);
  });

  it('takes back what it added when a later line fails', async () => {
    await db.run("CREATE TRIGGER trouble BEFORE INSERT ON items WHEN NEW.name = 'Level' BEGIN SELECT RAISE(ABORT, 'trouble'); END");
    await expect(app().add({ groceries: ['rice'], things: ['Drill', 'Level'], kind_id: kind })).rejects.toThrow();
    expect(await things()).toEqual([]);
    expect(await db.all('SELECT id FROM grocery WHERE owner_id = ?', [owner])).toEqual([]);
    await db.run('DROP TRIGGER trouble');
  });

  it('adds nothing without a kind, with a place that is gone, or with nothing checked', async () => {
    await expect(app().add({ things: ['Drill'] })).rejects.toThrow('what kind');
    await expect(app().add({ things: ['Drill'], kind_id: kind, place_id: 9999 })).rejects.toThrow("isn't here anymore");
    await expect(app().add({})).rejects.toThrow('at least one');
    expect(await things()).toEqual([]);
  });

  it("never touches another person's things", async () => {
    const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('robin', 'x', 'adult', 'now')")).lastId;
    const made = (await app().add({ things: ['Drill'], kind_id: kind })).made;
    expect(await askApp(db, other, clock).undo(made)).toEqual({ removed: 0 });
    await expect(askApp(db, other, clock).add({ things: ['Drill'], kind_id: kind })).rejects.toThrow('what kind');
    expect(await things()).toHaveLength(1);
  });
});

it('is covered by the trial and the unlock, like the other AI parts', () => {
  // Looking an answer over saves nothing, so it neither begins the trial nor needs the unlock.
  expect(isPaidPath('/api/assistant/app/read')).toBe(false);
  for (const part of ['add', 'undo']) {
    expect(isPaidPath(`/api/assistant/app/${part}`)).toBe(true);
    expect(decide(accessNow({ trial_started: '2046-01-01T00:00:00Z', unlocked: false }, new Date('2046-03-05')), 'POST', `/api/assistant/app/${part}`)).toBe('read_only');
  }
});
