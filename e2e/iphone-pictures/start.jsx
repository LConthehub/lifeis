/**
 * For pictures only (e2e/iphone-pictures). Copied into frontend/src/device on GitHub's Mac, never part of the app.
 * The first time, it fills this phone's own database with the demo's made-up household; then the app starts as always.
 */
import { Capacitor } from '@capacitor/core';
import { migrate } from '../../../core/src/index.ts';
import { fillHousehold } from '../../../server/src/demoFill.ts';
import { kept } from './kept.js';

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function fill() {
  window.picturesStage = 'opening the database';
  const { openNativeDatabase } = await import('./nativeDatabase.js');
  const { db } = await openNativeDatabase();
  await db.get('PRAGMA synchronous').catch(() => {});
  await migrate(db);
  if (!(await db.get('SELECT id FROM users LIMIT 1'))) {
    window.picturesStage = 'filling';
    const now = new Date().toISOString().slice(0, 19) + '+00:00';
    const me = await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('demo', 'none', 1, 1, ?)", [now]);
    await fillHousehold(db, me.lastId, today(), async () => 'none');
    // The phone apps leave out the health pages (storeHold.js), so what the demo has for them goes: Home would list some of it.
    await db.run("DELETE FROM routines WHERE name = 'Medicines'");
    for (const table of ['medicines', 'checkups', 'checkins', 'care_people']) await db.run(`DELETE FROM ${table}`);
  }
  // Unlocked, so no trial line shows in the pictures.
  await kept.set('unlocked', true);
  await kept.set('place', { kind: 'device' });
  // Read back: without a working keychain nothing above is kept.
  if (!(await kept.get('place'))) throw new Error('The keychain kept nothing');
}

async function start() {
  window.picturesKept = kept;
  if (Capacitor.isNativePlatform() && !(await kept.get('place'))) await fill();
  window.picturesStage = 'ready';
  await import('./main.jsx');
}
start().catch((problem) => { console.error(problem); window.picturesStage = `failed: ${problem?.stack ?? problem?.message ?? problem}`; });
