/** Download everything: the wishlists file lists who each wish is for, and never a wish for the person downloading. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { exportEverything, KINDS, splitDownload } from '../src/exportAll.ts';
import { migrate } from '../src/migrations.ts';
import { wishlist } from '../src/wishlist.ts';
import { memoryDb } from './memoryDb.ts';

const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });

let db: Db;
let ana: number;
let bob: number;
let kid: number;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('bob', 'x', 'now')")).lastId;
  kid = (await db.run("INSERT INTO household_members (owner_id, name, shared, created_at) VALUES (?, 'Hank', 1, 'now')", [ana])).lastId;
});

const fileOf = async (owner: number) => (await splitDownload((await exportEverything(db, owner, clock)).bytes)).files;

it('lists each wish with who it is for, price, store, sale end and who added it, and keeps a wish for the person downloading out', async () => {
  await wishlist(db, ana, clock).add({ user_id: bob, label: 'Wool socks', cents: 1299, store: 'Mill Store', sale_until: '2046-03-07' });
  await wishlist(db, ana, clock).add({ member_id: kid, label: 'Chess clock' });
  await wishlist(db, bob, clock).add({ user_id: ana, label: 'Tea kettle', cents: 4500 });

  const mine = (await fileOf(ana))['wishlists.csv']!;
  expect(mine).toContain('For,Item,Price,Store,Sale ends on,Added by');
  expect(mine).toContain('bob,Wool socks,12.99,Mill Store,2046-03-07,ana');
  expect(mine).toContain('Hank,Chess clock,,,,ana');
  expect(mine).not.toContain('Tea kettle'); // a gift for ana, so not in ana's own download

  const his = (await fileOf(bob))['wishlists.csv']!;
  expect(his).toContain('ana,Tea kettle,45.00,,,bob');
  expect(his).toContain('Hank,Chess clock,,,,ana');
  expect(his).not.toContain('Wool socks'); // a gift for bob
});

it('is in the README and is not brought back in', async () => {
  expect(KINDS.find((k) => k.key === 'wishlists')).toMatchObject({ file: 'wishlists.csv', importable: false });
  const files = await fileOf(ana);
  expect(files['README.txt']).toContain('wishlists.csv');
});
