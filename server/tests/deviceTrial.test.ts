/** The free trial on a phone, as the app's own answers keep it: when it begins, and what a backup does to it. */
import { expect, it } from 'vitest';
import { migrate, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';

type Reply = { status: number; data: any };

async function phone(keep: { fails?: boolean } = {}, start: { trial?: string | null; unlocked?: boolean; claim?: boolean } = {}) {
  const db: Db = memoryDb();
  await migrate(db);
  const kept: { trial_started: string | null; unlocked: boolean } = { trial_started: start.trial ?? null, unlocked: start.unlocked ?? false };
  const held = {
    read: async () => ({ trial_started: kept.trial_started, unlocked: kept.unlocked, ...(start.claim ? { claim: true } : {}) }),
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

it('on the iPhone waits for the free trial item: a covered change is refused until it is claimed, then goes', async () => {
  const { answer, kept, state } = await phone({}, { claim: true });
  const access = (await answer('GET', '/api/access')).data;
  expect(access.state).toBe('unstarted');
  expect(access.claim).toBe(true);
  const refused = await answer('POST', '/api/projects', { name: 'Shelf' });
  expect(refused.status).toBe(402);
  expect(refused.data.detail).toMatch(/^Start the free trial first/);
  expect(kept.trial_started).toBeNull(); // a refused change never starts it
  expect((await answer('GET', '/api/projects')).data).toHaveLength(0);
  // Claiming the item (unlock.js) keeps the day; the app reads it again.
  kept.trial_started = new Date().toISOString();
  await answer('POST', '/api/access/refresh');
  expect(await state()).toBe('trial');
  expect((await answer('POST', '/api/projects', { name: 'Shelf' })).status).toBe(201);
});

it('off the iPhone the answer says nothing of a claim', async () => {
  const { answer } = await phone();
  expect((await answer('GET', '/api/access')).data.claim).toBeUndefined();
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

// A backup carries the day the trial began, so a new phone cannot start a fresh 14 days by restoring it.
const PASS = 'correct horse battery';
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
async function backupOf(trial: string | null, unlocked = false) {
  const old = await phone({}, { trial, unlocked });
  const res = await old.answer('POST', '/api/device/backup', { passphrase: PASS });
  return btoa(String.fromCharCode(...(res.data as Uint8Array)));
}
const restore = (p: Awaited<ReturnType<typeof phone>>, file: string) => p.answer('POST', '/api/device/restore', { passphrase: PASS, file });

it('a new phone takes the trial day from the backup, so the trial does not start over', async () => {
  const file = await backupOf(ago(10));
  const fresh = await phone();
  expect((await restore(fresh, file)).status).toBe(200);
  expect(Math.abs(Date.parse(fresh.kept.trial_started!) - Date.parse(ago(10)))).toBeLessThan(5000);
  expect(await fresh.state()).toBe('trial');
  expect((await fresh.answer('GET', '/api/access')).data.days_left).toBe(4);
});

it('a restore keeps the earlier day: a later day in the backup does not extend the trial', async () => {
  const later = await backupOf(ago(2));
  const mine = ago(9);
  const p = await phone({}, { trial: mine });
  await restore(p, later);
  expect(p.kept.trial_started).toBe(mine);
  // And an earlier one in the backup shortens it.
  const earlier = await backupOf(ago(12));
  await restore(p, earlier);
  expect(Math.abs(Date.parse(p.kept.trial_started!) - Date.parse(ago(12)))).toBeLessThan(5000);
});

it('a backup made before the day was carried restores as it always did', async () => {
  const none = await backupOf(null);
  const p = await phone({}, { trial: ago(3) });
  const before = p.kept.trial_started;
  expect((await restore(p, none)).status).toBe(200);
  expect(p.kept.trial_started).toBe(before);
  const fresh = await phone();
  await restore(fresh, none);
  expect(fresh.kept.trial_started).toBeNull();
  expect(await fresh.state()).toBe('unstarted');
});

it('restoring never touches the unlock', async () => {
  const file = await backupOf(ago(30), true);
  const bought = await phone({}, { trial: null, unlocked: true });
  await restore(bought, file);
  expect(bought.kept.unlocked).toBe(true);
  expect(await bought.state()).toBe('unlocked');
  // A backup from an unlocked phone does not unlock a phone that has not paid, and an old day just ends its trial.
  const unpaid = await phone();
  await restore(unpaid, file);
  expect(unpaid.kept.unlocked).toBe(false);
  expect(await unpaid.state()).toBe('ended');
});
