/** The AI apps' find tools read AND, OR, NOT, + and -, and "quotes" the same way the app's search does. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { callTool, type Live, type SectionId } from '../src/connector.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const ALL: SectionId[] = ['kitchen', 'things'];

async function connection(): Promise<Live> {
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude', ?, 0, 0, 0, 'a', 'b', 'now')`,
    [owner, ALL.join(',')]);
  return { id: made.lastId, owner, name: 'Claude', sections: ALL, may_add: false, may_edit: false, may_remove: false };
}
const read = async (tool: string, args: Record<string, unknown>) => JSON.parse(await callTool(db, clock, await connection(), tool, args)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  const cook = kitchen(db, owner, clock);
  await cook.createRecipe({ title: 'Tomato pasta', ingredients_text: 'pasta\ntomatoes\nolive oil' });
  await cook.createRecipe({ title: 'Pesto pasta', ingredients_text: 'pasta\nbasil\nolive oil' });
  await cook.createRecipe({ title: 'Brown rice', ingredients_text: 'brown rice' });
  const things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Tools', icon: '🔧' }))[0]!.id;
  await things.createItem({ kind_id: kind, name: 'Cordless drill' });
  await things.createItem({ kind_id: kind, name: 'Drill bits' });
  await things.createItem({ kind_id: kind, name: 'Hammer' });
});

it('find_recipes takes words and symbols, and plain words as before', async () => {
  const titles = async (query: string) => ((await read('find_recipes', { query })).recipes as { title: string }[]).map((r) => r.title);
  expect(await titles('pasta')).toEqual(['Pesto pasta', 'Tomato pasta']);
  expect(await titles('pasta NOT tomato')).toEqual(['Pesto pasta']);
  expect(await titles('pasta -tomato')).toEqual(['Pesto pasta']);
  expect(await titles('basil OR rice')).toEqual(['Brown rice', 'Pesto pasta']);
  expect(await titles('"olive oil" +tomatoes')).toEqual(['Tomato pasta']);
});

it('find_things takes words and symbols, and a plain search is still looked for as written', async () => {
  const names = async (query: string) => ((await read('find_things', { query })).things as { name: string }[]).map((t) => t.name);
  expect(await names('drill')).toEqual(['Cordless drill', 'Drill bits']);
  expect(await names('bits drill')).toEqual([]); // plain: as written, as before
  expect(await names('drill -bits')).toEqual(['Cordless drill']);
  expect(await names('bits AND drill')).toEqual(['Drill bits']);
  expect(await names('hammer OR "drill bits"')).toEqual(['Drill bits', 'Hammer']);
});
