/** A thing's own page says which unfinished projects it is on. */
import { expect, it } from 'vitest';
import { inventory } from '../src/inventory.ts';
import { migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { memoryDb } from './memoryDb.ts';

const clock = () => new Date(2046, 2, 5, 10, 0, 0);

it('lists the unfinished projects a thing is on, and only to the person who owns it', async () => {
  const db = await memoryDb();
  await migrate(db);
  const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
  const ana = await person('ana');
  const ben = await person('ben');
  const things = inventory(db, ana, clock);
  const making = projects(db, ana, clock);
  const kind = (await things.createKind({ name: 'Devices' }))[0]!.id;
  const icemaker = await things.createItem({ kind_id: kind, name: 'Ice maker' });
  const lamp = await things.createItem({ kind_id: kind, name: 'Lamp' });

  const planned = await making.createProject({ name: 'Clean the ice maker', status: 'planned' });
  const active = await making.createProject({ name: 'Fix the ice maker', status: 'active' });
  await making.createProject({ name: 'Something else', status: 'active' });
  // No amount: a thing being repaired is not used up.
  await making.addLine(planned.id, { item_id: icemaker.id });
  await making.addLine(active.id, { item_id: icemaker.id });

  expect(await things.itemProjects(icemaker.id)).toEqual([
    { id: active.id, name: 'Fix the ice maker', status: 'active' }, { id: planned.id, name: 'Clean the ice maker', status: 'planned' }]);
  expect(await things.itemProjects(lamp.id)).toEqual([]);

  await making.updateProject(planned.id, { name: planned.name, status: 'dropped' });
  expect((await things.itemProjects(icemaker.id)).map((p) => p.id)).toEqual([active.id]);
  await expect(inventory(db, ben, clock).itemProjects(icemaker.id)).rejects.toMatchObject({ name: 'Problem', status: 404 });
});
