/** An adult who is turned off: nothing is read from outside with the links and keys they saved, and it starts again if they come back. */
import { expect, it } from 'vitest';
import { connectionsDue, type Fetcher, type Sealer } from '../src/connections.ts';
import { followedDue } from '../src/follow.ts';
import { librariesDue } from '../src/libraries.ts';
import { migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

it("a turned-off adult's servers, libraries and followed calendars are left alone", async () => {
  const db = memoryDb(); await migrate(db);
  const clock = () => new Date('2026-12-14T12:00:00Z');
  const at = '2026-12-01 00:00:00';
  await db.run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'adult', 'x', 0, ?)", [at]);
  await db.run("INSERT INTO media_sources (owner_id, kind, name, url, every_hours, created_at) VALUES (1, 'jellyfin', 'Films', 'http://films.test', 6, ?)", [at]);
  await db.run("INSERT INTO library_sources (owner_id, kind, name, url, every_hours, created_at) VALUES (1, 'opds', 'Books', 'http://books.test', 6, ?)", [at]);
  await db.run("INSERT INTO followed_calendars (owner_id, name, url, created_at) VALUES (1, 'Work', 'locked', ?)", [at]);
  let asked = 0;
  const tools = {
    fetcher: (async () => { asked += 1; throw new Error('not reached'); }) as unknown as Fetcher,
    sealer: { seal: (text: string) => text, open: (text: string) => `https://cal.example.org/${text}.ics` } as unknown as Sealer,
  };

  await db.run('UPDATE users SET turned_off_at = ? WHERE id = 1', [at]);
  expect([await connectionsDue(db, clock), await librariesDue(db, clock), await followedDue(db, clock, tools), asked]).toEqual([[], [], 0, 0]);

  await db.run('UPDATE users SET turned_off_at = NULL WHERE id = 1');
  expect([(await connectionsDue(db, clock)).length, (await librariesDue(db, clock)).length, await followedDue(db, clock, tools)]).toEqual([1, 1, 1]);
});
