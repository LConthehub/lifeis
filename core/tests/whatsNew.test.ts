/** "What's new" after an update: who sees the note, and that a new person does not. */
import { expect, it } from 'vitest';
import { migrate, MIGRATIONS } from '../src/migrations.ts';
import { whatsNew } from '../src/whatsNew.ts';
import { memoryDb } from './memoryDb.ts';

const add = "INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')";

it('marks everyone who was here before the update, and nobody who comes after', async () => {
  const db = memoryDb();
  await migrate(db);
  const old = (await db.run(add, ['ana'])).lastId;
  // The update that brought the notes, once more, on its own: the ones after it have made their tables already.
  for (const statement of MIGRATIONS.find((m) => m.number === 149)!.statements) await db.run(statement);
  const fresh = (await db.run(add, ['bob'])).lastId;
  expect(await whatsNew(db, old).view()).toEqual({ last: 'before' });
  expect(await whatsNew(db, fresh).view()).toEqual({ last: null });
});

it("keeps the last note closed, each person's own, and takes only a note's name", async () => {
  const db = memoryDb();
  await migrate(db);
  const ana = (await db.run(add, ['ana'])).lastId;
  const bob = (await db.run(add, ['bob'])).lastId;
  await whatsNew(db, ana).seen('2027-01');
  await whatsNew(db, ana).seen('2027-02');
  expect(await whatsNew(db, ana).view()).toEqual({ last: '2027-02' });
  expect(await whatsNew(db, bob).view()).toEqual({ last: null });
  await expect(whatsNew(db, ana).seen('<b>hi</b>')).rejects.toThrow('That is not one of the notes');
  expect(await whatsNew(db, ana).view()).toEqual({ last: '2027-02' });
});
