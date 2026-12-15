/** Turning an adult off: no reminders reach them any way, their keys for a kid end, the kid sign-ins are left for the admin to change, and a provider link stays while they are off. */
import { beforeEach, expect, it } from 'vitest';
import type { Answer, Fetcher } from '../src/connections.ts';
import type { Db } from '../src/db.ts';
import type { Outgoing, Postbox } from '../src/mail.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { reminders, remindersDue, type PushSender } from '../src/reminders.ts';
import { prepDue } from '../src/prep.ts';
import { routinesDue } from '../src/routines.ts';
import { recallsDue } from '../src/recalls.ts';
import { turnOffAdult, turnOnAdult } from '../src/turnOff.ts';
import { familyScreen } from '../src/familyScreen.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let admin: number;
let jo: number;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;
let posted: string[];
let pushed: string[];
let mailed: Outgoing[];
const fetcher: Fetcher = async (url) => { posted.push(url); return { status: 200, type: 'text/plain', json: async () => ({}), bytes: async () => new Uint8Array() } as Answer; };
const postbox: Postbox = { check: async () => {}, list: async () => ({ messages: [], unread: 0 }), read: async () => null, mark: async () => {}, send: async (_s, m) => { mailed.push(m); } };
const sealer = { seal: (s: string) => `sealed:${s}`, unseal: (s: string) => s.replace(/^sealed:/, '') };
const push: PushSender = async (to) => { pushed.push(to.endpoint); return 'sent'; };
const tools = { fetcher, mail: { postbox, sealer }, push };

async function person(name: string, extra = ''): Promise<number> {
  return (await db.run(`INSERT INTO users (username, password_hash, created_at${extra ? ', kind, made_by' : ''}) VALUES (?, 'x', 'now'${extra ? ', ?, ?' : ''})`, extra ? [name, ...extra.split(',')] : [name])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  admin = await person('admin');
  await db.run('UPDATE users SET is_admin = 1 WHERE id = ?', [admin]);
  jo = await person('jo');
  time = new Date(2046, 2, 5, 10, 0, 0);
  posted = []; pushed = []; mailed = [];
});

async function remindJo() {
  const mine = reminders(db, jo, clock, tools);
  await mine.save({ time: '07:30', zone: 'UTC', ntfy: { server: 'https://ntfy.sh', topic: 'lifeis-jo-topic', detail: 'full' } });
  await mine.addBrowser({ endpoint: 'https://push.example/abcdefghijk', p256dh: 'B'.repeat(40), auth: 'a'.repeat(16), label: 'Phone' });
  await upkeep(db, jo, clock).create({ name: 'Water the plants', every_n: 1, every_unit: 'week' });
  return mine;
}

it('a turned-off adult gets no reminder any way: not the morning round, not a send, and their phone push is forgotten', async () => {
  const mine = await remindJo();
  await turnOffAdult(db, admin, jo, clock);
  expect(await db.get('SELECT 1 AS x FROM push_subscriptions WHERE user_id = ?', [jo])).toBeUndefined();
  const at = new Date(Date.UTC(2046, 2, 5, 12, 31));
  expect(await remindersDue(db, at, tools)).toEqual([]);
  expect(await prepDue(db, at, tools)).toEqual([]);
  expect(await routinesDue(db, at, tools)).toEqual([]);
  expect(await mine.send(await mine.digest())).toEqual({ sent: [], problems: [] });
  expect(await mine.send(await mine.digest(), 'ntfy')).toEqual({ sent: [], problems: [] });
  expect(posted).toEqual([]);
  expect(pushed).toEqual([]);
  expect(mailed).toEqual([]);
  // Turned back on, the morning round reaches them again (their settings were never touched).
  await turnOnAdult(db, admin, jo);
  expect((await remindersDue(db, at, tools)).map((r) => r.user)).toEqual([jo]);
});

it('recall checks skip a turned-off adult', async () => {
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'recalls_on', '1')", [jo]);
  const before = await recallsDue(db, () => time);
  await turnOffAdult(db, admin, jo, clock);
  const after = await recallsDue(db, () => time);
  expect(after).not.toContain(jo);
  expect(before).toContain(jo);
});

it('keys made for a kid by a turned-off adult end, and the kid sign-ins they made are named so the admin can change those passwords', async () => {
  const kid = await person('kiddo', `kid,${jo}`);
  const helper = await person('sitter', `helper,${jo}`);
  const hallway = await person('hallway', `family,${jo}`);
  expect((await familyScreen(db, hallway, clock).week()).lines).toEqual([]);
  await db.run("INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, 'screen', '2099-01-01', 'now')", [hallway]);
  await db.run("INSERT INTO api_keys (owner_id, made_by, name, key_hash, hint, grants, created_at) VALUES (?, ?, 'Kid key', 'h1', 'abcd', '{}', 'now')", [kid, jo]);
  await db.run("INSERT INTO api_keys (owner_id, name, key_hash, hint, grants, created_at) VALUES (?, 'Mine', 'h2', 'abcd', '{}', 'now')", [jo]);
  await db.run("INSERT INTO api_keys (owner_id, name, key_hash, hint, grants, created_at) VALUES (?, 'Not theirs', 'h3', 'abcd', '{}', 'now')", [admin]);
  const done = await turnOffAdult(db, admin, jo, clock);
  expect((await db.all<{ name: string; is_on: number }>('SELECT name, is_on FROM api_keys ORDER BY id')).map((k) => [k.name, k.is_on])).toEqual([['Kid key', 0], ['Mine', 0], ['Not theirs', 1]]);
  // Their kid and helper sign-ins keep working (they are not ended), and the admin is told whose passwords to change.
  expect(done.change_passwords.sort()).toEqual(['hallway', 'kiddo', 'sitter']);
  // A family screen shows its maker's things: it is signed out and shows nothing until they are back on.
  expect(await db.get('SELECT 1 AS x FROM sessions WHERE user_id = ?', [hallway])).toBeUndefined();
  await expect(familyScreen(db, hallway, clock).week()).rejects.toThrow('turned off');
  expect(await db.get('SELECT 1 AS x FROM users WHERE id IN (?, ?) AND turned_off_at IS NOT NULL', [kid, helper])).toBeUndefined();
});

it('the provider link stays while someone is off, and is dropped when they are turned back on', async () => {
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'sso_link', 'https://id.example.org|u-jo')", [jo]);
  await turnOffAdult(db, admin, jo, clock);
  expect(await db.get('SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = ?', [jo, 'sso_link'])).toBeDefined();
  await turnOnAdult(db, admin, jo);
  expect(await db.get('SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = ?', [jo, 'sso_link'])).toBeUndefined();
});
