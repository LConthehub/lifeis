/**
 * A list shared as text by Life Is (frontend/src/components/groceryText.js) pasted into another Life Is: only the
 * items come in, with their amounts, and pasting the same text again adds nothing.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { readGroceryList } from '../src/recipeFiles.ts';
import { memoryDb } from './memoryDb.ts';
// @ts-ignore: a plain .js file with no type declarations
import { groceryText } from '../../frontend/src/components/groceryText.js';

let db: Db;
let k: Kitchen;
beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')", [])).lastId;
  k = kitchen(db, owner);
});

const items = [
  { id: 1, label: 'chicken thighs', amount: '2 lb', done: false, aisle: 'Meat' },
  { id: 2, label: 'leeks', amount: '', done: false, aisle: 'Produce' },
  { id: 3, label: 'soap', amount: '', done: false, aisle: null },
  { id: 4, label: 'milk', amount: '1 gal', done: true, aisle: 'Dairy' },
];
const NAMES = ['chicken thighs', 'leeks', 'soap'];

for (const [how, opts] of [['aisles', { group: 'aisle' }], ['no groups', { group: 'none' }], ['check boxes', { group: 'aisle', boxes: true }]] as const) {
  it(`reads Life Is's own text back as just the items (${how})`, () => {
    const text = groceryText({ items, ...opts });
    const read = readGroceryList(text);
    expect(read).toHaveLength(3);
    expect(read.join(' ')).not.toMatch(/Groceries|Everything else|Meat|Produce/);
  });
}

it('leaves out what is already in the buggy', () => {
  const text = groceryText({ items, group: 'aisle', includeBought: true });
  expect(text).toContain('In the buggy');
  expect(readGroceryList(text).join(' ')).not.toMatch(/milk|buggy/);
});

it('reads the Spanish heading words too', () => {
  const text = 'Compras (2 cosas)\n\nFrutas\n- 2 lb manzanas\n\nTodo lo demás\n- jabón\n\nEn el carrito\n- [x] leche';
  expect(readGroceryList(text)).toEqual(['2 lb manzanas', 'jabón']);
});

it('keeps ordinary pasted text as before', () => {
  expect(readGroceryList('Groceries\n- milk\nProduce:\n- apples')).toEqual(['Groceries', 'milk', 'apples']);
});

it('adds the items with amounts, and pasting twice adds nothing new', async () => {
  const text = groceryText({ items, group: 'aisle' });
  const look = await k.lookOverGroceries(text);
  expect(look.lines.map((l) => l.label)).toEqual(NAMES);
  expect(look.lines.find((l) => l.label === 'chicken thighs')!.amount).toBe('2 lb');
  const first = await k.addGroceries(look.lines.map((l) => l.text));
  expect([first.added, first.already]).toEqual([3, 0]);
  expect(first.items.find((g) => g.label === 'chicken thighs')!.amount).toBe('2 lb');
  const second = await k.lookOverGroceries(text);
  expect(second.lines.every((l) => l.already)).toBe(true);
  const again = await k.addGroceries(readGroceryList(text));
  expect([again.added, again.already]).toEqual([0, 3]);
  expect((await k.listGrocery()).filter((g) => !g.done)).toHaveLength(3);
});

it("somebody's own list that starts the same way keeps every line", () => {
  expect(readGroceryList('Groceries (Aldi)\nMilk\nEggs\n1. Bread')).toEqual(expect.arrayContaining(['Milk', 'Eggs', 'Bread']));
  expect(readGroceryList('Groceries (3 items)\nMilk\nEggs')).toEqual(expect.arrayContaining(['Milk', 'Eggs']));
});
