/** The Things page files kinds under plain headings, worked out from a kind's name; and what a kind's things are for. */
import { expect, it } from 'vitest';
import { KIND_GROUPS, PROJECT_KINDS, READY_KINDS, groupOfKind } from '../src/catalog.ts';
import { inventory } from '../src/inventory.ts';
import { migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

it('a ready-made kind gives its heading, whatever its capitals or spacing', () => {
  expect(groupOfKind('Cookware')).toBe('Kitchen');
  expect(groupOfKind('  cookWARE ')).toBe('Kitchen');
  expect(groupOfKind('Fabric')).toBe('Arts and crafts');
  expect(groupOfKind('Needles and hooks')).toBe('Arts and crafts');
  expect(groupOfKind('WOOD')).toBe('Arts and crafts');
  expect(groupOfKind('Seeds')).toBe('Garden');
  expect(groupOfKind('Tools')).toBe('Home');
  expect(groupOfKind('Bedding')).toBe('Home');
  expect(groupOfKind('Hunting gear')).toBe('Outdoors');
});

it('a kind no ready-made one has gives nothing, so it goes under Other', () => {
  expect(groupOfKind('Board games')).toBeNull();
  expect(groupOfKind('')).toBeNull();
  expect(groupOfKind('Books and journals')).toBeNull(); // an older name is not read as a new one
});

it('every ready-made kind goes under one of the eight headings, and names a kind of project or none', () => {
  expect(KIND_GROUPS).toEqual(['Arts and crafts', 'Kitchen', 'Home', 'Car', 'Garden', 'Outdoors', 'Music', 'Writing and study']);
  for (const kind of READY_KINDS) {
    expect(groupOfKind(kind.name), kind.name).not.toBeNull();
    if (kind.activity) expect(PROJECT_KINDS, kind.name).toContain(kind.activity);
  }
});

it('a kind made from the list starts its things out for its activity, and one the person had keeps its own', async () => {
  const db = memoryDb();
  await migrate(db);
  const owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
  const things = inventory(db, owner);
  await things.createKind({ name: 'fabric', icon: 'x', activity: 'Quilting' });
  await things.createKind({ name: 'Thread' }); // theirs, with no activity
  for (const key of ['sewing.fabric', 'sewing.thread', 'sewing.patterns', 'clothes.clothes']) await things.makeReady(key);
  const kinds = await things.listKinds();
  const activityOf = (name: string) => kinds.find((k) => k.name.toLowerCase() === name.toLowerCase())!.activity;
  expect(activityOf('Fabric')).toBe('Quilting');
  expect(activityOf('Thread')).toBeNull();
  expect(activityOf('Sewing patterns')).toBe('Sewing');
  expect(activityOf('Clothes')).toBeNull(); // clothes and linens are for nothing in particular
  const patterns = kinds.find((k) => k.name === 'Sewing patterns')!;
  expect((await things.createItem({ kind_id: patterns.id, name: 'Dress' })).activities).toEqual(['Sewing']);
});

// The pages are built into the Docker image from frontend/ alone, so a page that reaches into core/ builds on
// a developer's computer and fails in the image. Only the phone app's own code (frontend/src/device) may.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

it('no page reaches into core: what a page needs from core comes through the API', () => {
  const pages = path.resolve(import.meta.dirname, '..', '..', 'frontend', 'src');
  const reaching: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const at = path.join(dir, name);
      if (statSync(at).isDirectory()) { if (name !== 'device') walk(at); } else if (/\.(jsx?|tsx?)$/.test(name) && /from ['"][./]+\/core\//.test(readFileSync(at, 'utf8'))) reaching.push(path.relative(pages, at));
    }
  };
  walk(pages);
  expect(reaching).toEqual([]);
});

// The pages keep a fallback list of the kinds of project, for when asking the server fails. It must be the same names as core's.
it("the pages' fallback kinds of project (with a hint each) are the same names as PROJECT_KINDS", () => {
  const source = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'frontend', 'src', 'projectKinds.js'), 'utf8');
  const hinted = [...source.matchAll(/^\s*\{ name: '([^']+)', match:/gm)].map((m) => m[1]!);
  expect([...hinted].sort()).toEqual([...PROJECT_KINDS].sort());
  // "Cooking and baking" is tried before "Kitchen", where their words overlap.
  expect(hinted.indexOf('Cooking and baking')).toBeLessThan(hinted.indexOf('Kitchen'));
});
