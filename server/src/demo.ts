/**
 * Demo mode: a copy of Life Is filled with a made-up household, for anyone to try.
 *
 * Turned on with DEMO_MODE=1 (see docker-compose.demo.yml). Then:
 * - The database is emptied and refilled with sample recipes, things, upkeep, pets and the rest, dated around
 *   today, when it starts and again every night, so visitors can change anything.
 * - Visitors sign in as DEMO_USERNAME / DEMO_PASSWORD, an ordinary account; the sign-in page offers it. The
 *   admin account gets a random password nobody knows, so nobody can add people.
 * - Changing the demo password is refused, so one visitor can't lock the others out.
 * - Nothing reaches outside: no email, look-ups, weather, calendars to follow or reminders to send. And the
 *   house manual can't be shared by link, so the demo can't be used to put words on a public page.
 *
 * Never point DEMO_MODE at a real database: a reset deletes everything in it.
 */
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import type { Db } from '../../core/src/index.ts';
import * as auth from './auth.ts';
import { fillBig } from './bigHousehold.ts';
import { clockOn, fillHousehold } from './demoFill.ts';

export type Demo = { username: string; password: string; /** Only for walk-throughs: a big made-up household (see bigHousehold.ts) instead of the family. Visitors never get this. */ big?: boolean };

/** The demo's sign-in, from the environment; null when this isn't a demo. Refuses to start one without a password. */
export function demoFromEnv(env: NodeJS.ProcessEnv = process.env): Demo | null {
  if (env.DEMO_MODE !== '1') return null;
  const username = (env.DEMO_USERNAME || 'demo').trim().toLowerCase();
  const password = env.DEMO_PASSWORD || '';
  if (password.length < auth.MIN_PASSWORD_LENGTH) throw new Error(`DEMO_PASSWORD must be set (at least ${auth.MIN_PASSWORD_LENGTH} characters) when DEMO_MODE=1`);
  return env.DEMO_BIG === '1' ? { username, password, big: true } : { username, password };
}

const pad = (n: number) => String(n).padStart(2, '0');
const realToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export { clockOn };

/** Empty every table and fill the database with the sample household. */
export async function resetDemo(db: Db, demo: Demo, options: { today?: string } = {}): Promise<void> {
  const today = options.today ?? realToday();
  const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((t) => t.name);
  await db.run('PRAGMA foreign_keys = OFF');
  try {
    for (const table of tables) await db.run(`DELETE FROM "${table}"`);
    await db.run('DELETE FROM sqlite_sequence').catch(() => {});
  } finally {
    await db.run('PRAGMA foreign_keys = ON');
  }
  const now = clockOn(today)().toISOString();
  await db.run('INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES (?, ?, 1, 1, ?)', ['demo-admin', await auth.hashPassword(randomBytes(24).toString('base64url')), now]);
  const made = await db.run('INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES (?, ?, 0, 1, ?)', [demo.username, await auth.hashPassword(demo.password), now]);
  // Thousands of small writes: waiting for the disk after each one would take a minute, so the wait is off while it is filled and back on after.
  const waited = (await db.get<{ synchronous: number }>('PRAGMA synchronous'))?.synchronous ?? 2;
  await db.run('PRAGMA synchronous = OFF');
  try {
    if (demo.big) await fillBig(db, made.lastId, today); else await fillHousehold(db, made.lastId, today, async () => auth.hashPassword(randomBytes(24).toString('base64url')));
  } finally {
    await db.run(`PRAGMA synchronous = ${waited}`);
  }
}


/**
 * Keeps a demo fresh: reset when it starts, every night at `hour` UTC, and at once if visitors have filled
 * it past `maxBytes` (photos and papers are kept in the database).
 */
export function keepDemoFresh(db: Db, demo: Demo, file: string, options: { hour?: number; maxBytes?: number } = {}): { ready: Promise<void>; stop(): void } {
  const hour = options.hour ?? 9;      // 9:00 UTC is the middle of the night in the Americas
  const maxBytes = options.maxBytes ?? 200_000_000;
  let last = '';
  let busy = false;
  const reset = async (why: string) => {
    if (busy) return;
    busy = true;
    try { await resetDemo(db, demo); last = new Date().toISOString().slice(0, 10); console.log(`Demo data was reset (${why})`); } catch (problem) { console.error('The demo could not be reset:', problem); } finally { busy = false; }
  };
  const ready = reset('starting up');
  const timer = setInterval(() => {
    const now = new Date();
    const size = (() => { try { return statSync(file).size; } catch { return 0; } })();
    if (size > maxBytes) void reset('it had grown too large');
    else if (now.getUTCHours() === hour && now.toISOString().slice(0, 10) !== last) void reset('the nightly reset');
  }, 5 * 60_000);
  timer.unref();
  return { ready, stop: () => clearInterval(timer) };
}
