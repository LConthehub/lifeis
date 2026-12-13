/**
 * Starts Life Is:  node src/main.ts
 *
 *   DATA_DIR               where the database is kept                         (./data)
 *   KEY_DIR                where the key that opens it is kept, apart from it  (DATA_DIR/keys)
 *   STATIC_DIR             the built pages to serve; left out, only /api is answered
 *   PORT, HOST             where to listen                                    (8008, every address)
 *   SESSION_IDLE_MINUTES   sign out after this long unused                    (15)
 *   TRUSTED_PROXY          addresses (or ranges, like 10.21.0.0/16) of proxies in front of Life Is, comma separated;
 *                          only from these is X-Forwarded-For read, to count wrong sign-in guesses per visitor and
 *                          to let a visitor on the home network make the first account through the proxy   (none)
 *   BACKUP_COPY_DIR        a folder on a second drive of this computer, where the second backup copy can be sent
 *                          (locked with the passphrase the person in charge chooses; the newest three are kept).
 *                          Left out, Settings offers only a WebDAV folder. The copy is off until turned on there   (none)
 */
import { createServer } from 'node:http';
import path from 'node:path';
import { createApp } from './app.ts';
import { patientFetcher, syncDue, webFetcher } from './connectionRoutes.ts';
import { followedDue, prepDue, recalls, recallsDue, remindersDue, remindHooks, routinesDue, tidyTrash } from '../../core/src/index.ts';
import { nhtsaBase } from './recallRoutes.ts';
import { browserPush } from './push.ts';
import { demoFromEnv, keepDemoFresh } from './demo.ts';
import { openDatabase } from './database.ts';
import { realPostbox } from './postbox.ts';
import { vault } from './vault.ts';
import { copyTools } from './backupCopyRoutes.ts';
import { copyDue } from '../../core/src/index.ts';

const dataDir = process.env.DATA_DIR || path.resolve('data');
const keyDir = process.env.KEY_DIR || path.join(dataDir, 'keys');
const port = Number(process.env.PORT || 8008);
const idle = Number(process.env.SESSION_IDLE_MINUTES || 15);

const database = await openDatabase(dataDir, keyDir);
// A demo (DEMO_MODE=1) is filled with a made-up household, reset each night, and reaches nothing outside.
const demo = demoFromEnv();
if (demo) await keepDemoFresh(database.db, demo, path.join(dataDir, 'lifeis.db')).ready;
const reach = { fetcher: webFetcher, sealer: vault(keyDir, 'media_source') };
const calendars = { fetcher: webFetcher, sealer: vault(keyDir, 'calendar_source') };
const mail = { postbox: realPostbox, sealer: vault(keyDir, 'mail_account') };
const push = browserPush(keyDir);
// The second backup copy: its passphrase and app password are sealed like the other saved secrets.
const backups = copyTools({ passphrase: vault(keyDir, 'backup_copy_passphrase'), secret: vault(keyDir, 'backup_copy_secret') }, process.env.BACKUP_COPY_DIR || undefined);
const server = createServer(createApp({
  db: database.db,
  // Locks each person's authenticator-app secret, with the same key folder as everything else kept locked.
  sealer: vault(keyDir, 'second_step'),
  // One line in the server's log for each step an AI app takes to sign in (see connectorNote in app.ts).
  note: (line: string) => console.log(line),
  ...(demo ? { demo } : {
    reach,
    photos: { fetcher: webFetcher, sealer: vault(keyDir, 'photo_library') },
    calendars,
    // Reading bank accounts through SimpleFIN. A walk-through sets SIMPLEFIN_ALLOW_LOCAL=1 to point it at a stand-in on this computer; nothing else does.
    bank: { fetcher: webFetcher, sealer: vault(keyDir, 'simplefin_access'), allowLocal: process.env.SIMPLEFIN_ALLOW_LOCAL === '1' },
    assistant: { fetcher: patientFetcher, sealer: vault(keyDir, 'assistant') },
    mail,
    push,
    backupCopy: backups,
    // Putting a .lifeis backup file back (restoreRoutes.ts): a safety copy of what is here goes in this folder first.
    restore: { safetyDir: path.join(dataDir, 'before-restore') },
    // Single sign-on through the household's own provider: off until the admin turns it on. Its client secret is sealed.
    sso: { fetcher: webFetcher, sealer: vault(keyDir, 'single_sign_on') },
  }),
  staticDir: process.env.STATIC_DIR || undefined,
  idleMinutes: Number.isInteger(idle) && idle >= 0 ? idle : 15,
}));
server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`Life Is is running on port ${port}`));

// Media servers that sync by themselves are looked at every five minutes, one sync at a time.
let syncing = false;
const timer = setInterval(async () => {
  if (syncing || demo) return;
  syncing = true;
  try {
    await syncDue(database.db, () => new Date(), reach);
    // Other calendars a person follows are read again once an hour.
    await followedDue(database.db, () => new Date(), calendars);
  } catch (problem) {
    console.error(problem);
  } finally {
    syncing = false;
  }
}, 5 * 60_000);
timer.unref();

// The morning reminders: looked at every minute, each person's sent once a day at their own time.
let reminding = false;
const reminderTimer = setInterval(async () => {
  if (reminding || demo) return;
  reminding = true;
  try {
    for (const r of await remindersDue(database.db, new Date(), { fetcher: webFetcher, mail, push: push.send })) {
      if (r.problems.length) console.error(`Reminders for person ${r.user}: ${r.problems.join('; ')}`);
    }
    // Prep steps ("thaw the chicken") go at their own time, by the same ways.
    for (const r of await prepDue(database.db, new Date(), { fetcher: webFetcher, mail, push: push.send })) {
      if (r.problems.length) console.error(`Prep reminders for person ${r.user}: ${r.problems.join('; ')}`);
    }
    // Routines with a clock time go at that time, by the same ways.
    for (const r of await routinesDue(database.db, new Date(), { fetcher: webFetcher, mail, push: push.send })) {
      if (r.problems.length) console.error(`Routine reminders for person ${r.user}: ${r.problems.join('; ')}`);
    }
  } catch (problem) {
    console.error(problem);
  } finally {
    reminding = false;
  }
}, 60_000);
reminderTimer.unref();

// The second backup copy: once a day, from 3 in the morning, if the person in charge turned it on. A failure is noted
// on its card and in the morning reminder; it never stops anything else.
let copying = false;
const copyTimer = setInterval(async () => {
  if (copying || demo) return;
  copying = true;
  try { await copyDue(database.db, new Date(), backups); } catch (problem) { console.error(problem); } finally { copying = false; }
}, 60_000);
copyTimer.unref();

// Recall alerts: for each person who turned them on, each car is asked about once a week, a person at a time.
let recalling = false;
const recallTimer = setInterval(async () => {
  if (recalling || demo) return;
  recalling = true;
  try {
    for (const person of await recallsDue(database.db, () => new Date())) {
      try { await recalls(database.db, person, () => new Date(), webFetcher, nhtsaBase()).check(); } catch (problem) { console.error(problem); }
    }
  } catch (problem) {
    console.error(problem);
  } finally {
    recalling = false;
  }
}, 60 * 60_000);
recallTimer.unref();

// The trash: what has been there 30 days is deleted for good, looked at once an hour (and whenever the Trash page opens).
const trashTimer = setInterval(async () => {
  try { await tidyTrash(database.db, new Date()); } catch (problem) { console.error(problem); }
}, 60 * 60_000);
trashTimer.unref();

// Webhook reminders: a chore come due or pantry food run low, told once each, looked at every 5 minutes.
const hookTimer = setInterval(async () => {
  if (demo) return;
  try { await remindHooks(database.db, webFetcher, new Date()); } catch (problem) { console.error(problem); }
}, 5 * 60_000);
hookTimer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      database.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
