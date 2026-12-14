/**
 * Putting a backup file (.lifeis) back on a Life Is the person hosts: /api/backup/restore.
 *
 * Only the admin, who types their own password again. The file is opened and checked first (the passphrase, the file,
 * the version) so a wrong one changes nothing. Then a safety copy of what is here now is saved in the data folder
 * (before-restore, locked with the same passphrase), and only then is everything here replaced, all of it or none
 * of it (core/'s restoreBackup). A safety copy is never deleted by Life Is.
 *
 * Not offered in the demo, nor in the phone app (which has its own).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkBackup, makeBackup, restoreBackup, type Db } from '../../core/src/index.ts';
import * as auth from './auth.ts';
import { read, Refusal, type Context, type Route } from './http.ts';

export type RestoreTools = { safetyDir: string };

/** The most a restore upload may be (the file is sent as text, which is a third larger than the file itself). */
export const MAX_RESTORE_BODY_BYTES = 320 * 1024 * 1024;
export const RESTORE_PATH = /^\/api\/backup\/restore$/;

export function restoreRoutes(db: Db, tools: RestoreTools | undefined): Route[] {
  const refuseWait = (wait: number) => { if (wait) throw new Refusal(429, `Too many failed attempts. Try again in ${wait} seconds.`); };
  /** The admin's password again: this replaces everything. A wrong one is counted like one at sign-in. */
  async function confirmPassword(c: Context, password: string): Promise<void> {
    const counted = auth.countedFor(c.user.username, c.ip, c.shared);
    refuseWait(await auth.secondsToWait(db, counted, c.clock));
    const found = await auth.checkLogin(db, c.user.username, password);
    if (!found || found.id !== c.user.id) {
      await auth.countFailure(db, counted, c.clock);
      throw new Refusal(400, 'That password is wrong');
    }
  }
  const stampOf = (at: Date) => at.toISOString().replace(/[:T]/g, '-').slice(0, 19);

  return [
    ['GET', /^\/api\/backup\/restore$/, async (c) => ({ json: { available: Boolean(tools), admin: Boolean(c.user.is_admin) } })],
    ['POST', RESTORE_PATH, async (c) => {
      if (!tools) throw new Refusal(403, "A backup can't be put back here.");
      if (!c.user.is_admin) throw new Refusal(403, 'Only the admin can put a backup back.');
      const password = read.text(c.body, 'password');
      const passphrase = read.text(c.body, 'passphrase');
      if (typeof c.body.file !== 'string' || !c.body.file) throw new Refusal(422, 'Choose the backup file');
      let file: Uint8Array;
      try { file = new Uint8Array(Buffer.from(c.body.file, 'base64')); } catch { throw new Refusal(400, "That file isn't a Life Is backup"); }
      await confirmPassword(c, password);
      // Look at the file first: nothing is set aside or replaced for one that can't be opened.
      const found = await checkBackup(file, passphrase);
      // Set aside what is here now, in a file the same passphrase opens. If that can't be written, nothing is replaced.
      const name = `lifeis-before-restore-${stampOf(c.clock())}.lifeis`;
      try {
        await mkdir(tools.safetyDir, { recursive: true });
        await writeFile(path.join(tools.safetyDir, name), await makeBackup(db, passphrase, c.clock));
      } catch (problem) {
        console.error(problem);
        throw new Refusal(500, "Life Is couldn't save a copy of what is here first, so nothing was changed.");
      }
      const done = await restoreBackup(db, file, passphrase, c.clock, { hosted: true, adminPasswordHash: await auth.hashPassword(password) });
      return { json: { made_at: done.made_at, rows: done.rows, safety_copy: name, backup_made_at: found.made_at, signin_as: done.signin_as, ended_access: done.ended_access } };
    }],
  ];
}
