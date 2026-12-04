/** The free trial on a phone, as the app's own answers keep it: when it begins, and what a backup does to it. */
import { expect, it } from 'vitest';
import { migrate, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';

type Reply = { status: number; data: any };

async function phone(keep: { fails?: boolean } = {}) {
  const db: Db = memoryDb();
  await migrate(db);
  const kept: { trial_started: string | null } = { trial_started: null };
  const held = {
    read: async () => ({ trial_started: kept.trial_started, unlocked: false }),
    begin: async (iso: string) => { if (keep.fails) throw new Error('the keystore is busy'); kept.trial_started = iso; },
  };
  const answer = (await deviceAnswers(db, {}, held)) as (method: string, address: string, body?: unknown) => Promise<Reply>;
  const state = async () => (await answer('GET', '/api/access')).data.state as string;
  return { answer, kept, state };
}

it('begins the trial when something is really written, not when a save is refused', async () => {
  const { answer, kept, state } = await phone();
  expect((await answer('POST', '/api/projects', {})).status).toBe(422); // a form left blank
  expect(kept.trial_started).toBeNull();
  expect(await state()).toBe('unstarted');
  expect((await answer('GET', '/api/projects')).status).toBe(200); // looking doesn't start it either
  expect(kept.trial_started).toBeNull();
  expect((await answer('POST', '/api/projects', { name: 'Shelf' })).status).toBe(201);
  expect(kept.trial_started).not.toBeNull();
  expect(await state()).toBe('trial');
  // A second thing written does not move the day it began.
  const began = kept.trial_started;
  expect((await answer('POST', '/api/projects', { name: 'Bench' })).status).toBe(201);
  expect(kept.trial_started).toBe(began);
});

it('keeps what was written when the phone cannot note the day, and tries again at the next change', async () => {
  const keep = { fails: true };
  const { answer, kept, state } = await phone(keep);
  expect((await answer('POST', '/api/projects', { name: 'Shelf' })).status).toBe(201);
  expect(kept.trial_started).toBeNull();
  expect(await state()).toBe('unstarted');
  keep.fails = false;
  expect((await answer('POST', '/api/projects', { name: 'Bench' })).status).toBe(201);
  expect(kept.trial_started).not.toBeNull();
  expect((await answer('GET', '/api/projects')).data).toHaveLength(2);
});
