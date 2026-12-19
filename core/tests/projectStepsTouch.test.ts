/** Changing a step counts as touching its project: updated_at moves, and "Don't forget" stops calling it left alone. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { dontForget } from '../src/dontForget.ts';
import { migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let now = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => now;
const OLD = '2046-02-01T09:00:00+00:00';
const stamp = async (id: number) => (await db.get<{ updated_at: string }>('SELECT updated_at FROM projects WHERE id = ?', [id]))!.updated_at;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  now = new Date(2046, 2, 5, 10, 0, 0);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')", [])).lastId;
});

it('moves updated_at when a step is added, renamed, checked or moved, but not removed', async () => {
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Garden shed', status: 'active' });
  const set = () => db.run('UPDATE projects SET updated_at = ? WHERE id = ?', [OLD, p.id]);
  await set();
  const withOne = await api.addStep(p.id, 'Buy boards');
  expect(await stamp(p.id)).not.toBe(OLD);
  const stepId = withOne.steps[0]!.id;
  const second = (await api.addStep(p.id, 'Paint')).steps[1]!.id;
  for (const change of [
    () => api.renameStep(stepId, 'Buy more boards'),
    () => api.checkStep(stepId, true),
    () => api.moveStep(second, 'up'),
  ]) {
    await set();
    await change();
    expect(await stamp(p.id)).not.toBe(OLD);
  }
  // A removed step can come back from the trash, which can't put the old date back, so removing leaves it.
  await set();
  await api.removeStep(second);
  expect(await stamp(p.id)).toBe(OLD);
});

it('stops "Don\'t forget" calling a project untouched once a step is checked', async () => {
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Garden shed', status: 'active' });
  const step = (await api.addStep(p.id, 'Buy boards')).steps[0]!.id;
  await db.run('UPDATE projects SET updated_at = ? WHERE id = ?', [OLD, p.id]);
  expect((await dontForget(db, owner, clock).lines()).some((l) => l.text.includes('Garden shed'))).toBe(true);
  await api.checkStep(step, true);
  expect((await dontForget(db, owner, clock).lines()).some((l) => l.text.includes('Garden shed'))).toBe(false);
});
