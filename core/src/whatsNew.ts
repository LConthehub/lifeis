/**
 * "What's new", shown once to each person after an update (the words are the page's: frontend/src/whatsNew.js).
 *
 * All that is kept is the name of the last note the person closed, with their other settings. Migration 149 gives everyone who was
 * already here a mark of 'before', so they see the first note. A sign-in made later has no mark: they are new, so the page
 * shows them nothing and just writes down the note of the day (seen), and they see the next one.
 */
import type { Db } from './db.ts';
import { Problem } from './problem.ts';

export const WHATS_NEW_SETTING = 'whats_new';

export function whatsNew(db: Db, owner: number) {
  return {
    /** The last note this person closed, 'before' for someone from before there were any, or null for someone new. */
    async view(): Promise<{ last: string | null }> {
      const row = await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, WHATS_NEW_SETTING]);
      return { last: row?.value ?? null };
    },
    async seen(note: string): Promise<{ last: string }> {
      if (!/^[a-z0-9-]{1,40}$/.test(note)) throw new Problem(400, 'That is not one of the notes');
      await db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [owner, WHATS_NEW_SETTING, note]);
      return { last: note };
    },
  };
}
