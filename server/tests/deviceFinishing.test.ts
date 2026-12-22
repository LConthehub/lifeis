/** On a phone after the 14 free days: finishing still works through the app's own answers, adding and changing say why not. */
import { expect, it } from 'vitest';
import { migrate, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';

type Reply = { status: number; data: any };

async function phoneAt(trial: string | null) {
  const db: Db = memoryDb();
  await migrate(db);
  const kept = { trial_started: trial, unlocked: false };
  const held = { read: async () => ({ ...kept }), begin: async (iso: string) => { kept.trial_started = iso; } };
  const answer = (await deviceAnswers(db, {}, held)) as (method: string, address: string, body?: unknown) => Promise<Reply>;
  /** Moves the day the trial began, as a long wait would, and has the app read it again. */
  const wait = async (days: number) => { kept.trial_started = new Date(Date.now() - days * 86_400_000).toISOString(); await answer('POST', '/api/access/refresh'); };
  return { answer, wait };
}

it('lets a project be set Finished, and reopened, after the trial; a rename with it is refused', async () => {
  const { answer, wait } = await phoneAt(null);
  const made = (await answer('POST', '/api/projects', { name: 'Shelf', status: 'active', notes: 'Oak' })).data;
  const whole = (status: string, more: object = {}) => ({ name: 'Shelf', activity: null, status, due_on: null, notes: 'Oak', ...more });
  await wait(20);
  expect((await answer('GET', '/api/access')).data.state).toBe('ended');
  expect((await answer('PUT', `/api/projects/${made.id}`, whole('done', { name: 'Big shelf' }))).status).toBe(402);
  expect((await answer('PUT', `/api/projects/${made.id}`, whole('paused'))).status).toBe(402);
  const finished = await answer('PUT', `/api/projects/${made.id}`, whole('done'));
  expect(finished.status).toBe(200);
  expect(finished.data.status).toBe('done');
  const reopened = await answer('PUT', `/api/projects/${made.id}`, whole('active'));
  expect(reopened.status).toBe(200);
  expect(reopened.data.status).toBe('active');
});

it('answers a refused change with the trial_ended mark, and a finishing request with a normal answer', async () => {
  const ago = new Date(Date.now() - 20 * 86_400_000).toISOString();
  const { answer } = await phoneAt(ago);
  const refused = await answer('POST', '/api/projects', { name: 'Bench' });
  expect(refused.status).toBe(402);
  expect(refused.data.trial_ended).toBe(true);
  expect(refused.data.detail).toMatch(/free trial of Life Is has ended/);
  // Finishing is never the refusal (here the job does not exist, so it is a plain 404, not a 402).
  expect((await answer('POST', '/api/things/upkeep/999/done', {})).status).not.toBe(402);
  expect((await answer('POST', '/api/projects/costs/999/pay', {})).status).not.toBe(402);
  expect((await answer('POST', '/api/media/copies/999/check-in')).status).not.toBe(402);
  expect((await answer('PUT', '/api/plans/items/999', { done: true })).status).not.toBe(402);
  expect((await answer('PUT', '/api/plans/items/999', { label: 'x' })).status).toBe(402);
});
