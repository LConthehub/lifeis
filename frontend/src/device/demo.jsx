/**
 * The demo that runs entirely in a visitor's browser (built by scripts/build-browser-demo.mjs, served as plain files).
 *
 * The phone app's way of working (device/answer.js: the pages' requests are answered inside the page, from a
 * database kept in the browser), started already filled with the sample year the hosted demo has (the same
 * fillHousehold, built for today), with no sign-in, no first-run questions, no trial and no unlock. It has no way
 * out: no fetcher is handed to the handlers, so nothing that looks something up can be turned on.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { migrate } from '../../../core/src/index.ts';
import { fillHousehold } from '../../../server/src/demoFill.ts';
import App from '../App';
import '../index.css';
import '../look.css';
import '../themes.css';
import '../themeTouches.css';
import { answerInside } from './adapter.js';
import { deviceAnswers } from './answer.js';
import { openDeviceDatabase } from './database.js';
import { t } from '../lang.js';

const root = ReactDOM.createRoot(document.getElementById('root'));
const pad = (n) => String(n).padStart(2, '0');
const todayHere = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Empty every table, then fill the sample household for today. */
async function fill(db) {
  const tables = (await db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((row) => row.name);
  await db.run('PRAGMA foreign_keys = OFF');
  try {
    for (const table of tables) await db.run(`DELETE FROM "${table}"`);
    await db.run('DELETE FROM sqlite_sequence').catch(() => {});
  } finally { await db.run('PRAGMA foreign_keys = ON'); }
  const now = new Date().toISOString().slice(0, 19) + '+00:00';
  // No password is kept: 'none' can never match one.
  const me = await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('demo', 'none', 1, 1, ?)", [now]);
  await fillHousehold(db, me.lastId, todayHere(), async () => 'none');
}

async function start() {
  root.render(<p style={{ padding: 24, fontFamily: 'sans-serif' }}>{t('Setting up a made-up household. The first time takes a few seconds.')}</p>);
  const times = { page: Math.round(performance.now()) };
  const { db, saved } = await openDeviceDatabase();
  times.opened = Math.round(performance.now());
  await migrate(db);
  times.migrated = Math.round(performance.now());
  if (!(await db.get('SELECT id FROM users LIMIT 1'))) { await fill(db); await saved(); }
  times.filled = Math.round(performance.now());
  // No fetcher, no trial (held is null), no unlock: every part works, and nothing reaches outside.
  answerInside(await deviceAnswers(db, {}, null, { demo: { in_browser: true } }));
  window.lifeisDevice = { saved };
  window.lifeisDemo = {
    /** Milliseconds since the page began, at each step of opening (for the walk-through). */
    times,
    /** Puts the sample data back, then opens the front page. */
    async startOver() {
      await fill(db);
      await saved();
      window.location.replace(window.location.pathname);
    },
  };
  root.render(<React.StrictMode><App /></React.StrictMode>);
}

// A first visit can trip once (the database part is still arriving); a second try nearly always opens.
start().catch((first) => { console.error(first); return start(); }).catch((problem) => {
  console.error(problem);
  root.render(<p style={{ padding: 24, fontFamily: 'sans-serif' }}>{t("Life Is couldn't open the demo in this browser.")} {String(problem?.message ?? problem)}</p>);
});
