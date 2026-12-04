/**
 * Where the phone remembers when the free trial began: in two places, so neither clearing the app's data nor
 * bringing a backup back can start it over.
 *
 * One is the phone's keystore (wiped when the app's data is cleared). The other is a row in the database's
 * settings table, which every backup carries. Whichever holds the EARLIER valid day wins, and the other is
 * brought up to match. So a backup can only ever make the trial older, never new. A backup made before this
 * row existed has none, and then the keystore's day simply stands.
 *
 * Whether Life Is is unlocked is not kept here; that comes from Google Play only.
 */
import type { Queries } from './db.ts';

export const TRIAL_KEY = 'phone_trial_started';

/** The earliest of the days that are real dates, as they were written; null when none is. */
export function earliestDay(...days: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const day of days) {
    if (day === null || day === undefined) continue;
    // Whatever the phone's keystore hands back is read as text.
    const text = String(day);
    const at = Date.parse(text);
    if (Number.isNaN(at) || at >= bestAt) continue;
    best = text;
    bestAt = at;
  }
  return best;
}

/** The keystore's side of it: the phone's own small, private store (kept.js). */
export type TrialKeystore = { get(): Promise<string | null>; set(day: string): Promise<unknown> };

/** { read, begin } for the device's answers: read the day the trial began (or null), and write it down when it begins. */
export function trialKept(db: Queries, keystore: TrialKeystore) {
  const fromDatabase = async () => (await db.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [TRIAL_KEY]))?.value ?? null;
  const toDatabase = (day: string) => db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [TRIAL_KEY, day]);
  /** Puts the earliest day in both places, wherever one is missing or later. Either place failing is not fatal. */
  async function settle(day: string | null, inKeystore: string | null, inDatabase: string | null) {
    if (!day) return;
    const tasks: Promise<unknown>[] = [];
    if (inKeystore !== day && Date.parse(inKeystore ?? '') !== Date.parse(day)) tasks.push(keystore.set(day));
    if (inDatabase !== day && Date.parse(inDatabase ?? '') !== Date.parse(day)) tasks.push(toDatabase(day));
    const done = await Promise.allSettled(tasks);
    if (done.length > 0 && done.every((d) => d.status === 'rejected')) throw (done[0] as PromiseRejectedResult).reason;
  }
  return {
    async read(): Promise<string | null> {
      const [inKeystore, inDatabase] = await Promise.all([keystore.get().catch(() => null), fromDatabase().catch(() => null)]);
      const day = earliestDay(inKeystore, inDatabase);
      await settle(day, inKeystore, inDatabase).catch((problem) => console.error(problem));
      return day;
    },
    async begin(day: string): Promise<void> {
      const [inKeystore, inDatabase] = await Promise.all([keystore.get().catch(() => null), fromDatabase().catch(() => null)]);
      await settle(earliestDay(day, inKeystore, inDatabase), inKeystore, inDatabase);
    },
  };
}
