/**
 * Life Is with no server: the pages' requests are answered here, inside the app.
 *
 * The pages ask for "/api/kitchen/recipes" exactly as they do of a server. Here that request never leaves
 * the device: it is handed to the same handlers the server uses (server/src/everydayRoutes.ts), which read
 * and write the database on the device.
 *
 * There is no sign-in, because there is nobody to tell apart: the device belongs to one person, and the
 * device's own lock is the front door. So the few addresses about accounts answer for that one person.
 */
import { accessNow, decide, earlierTrial, finishesProject, displayName, kitchen, makeBackup, restoreBackup, ENDED_MESSAGE, FREE_RECIPES, Problem, recipesKept, setRecipeLimit, WARN_FROM } from '../../../core/src/index.ts';
import { everydayRoutes } from '../../../server/src/everydayRoutes.ts';
import { Refusal } from '../../../server/src/http.ts';
import { t } from '../lang.js';

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; };
const clock = Object.assign(() => new Date(), { today });
/**
 * Weather is left out of the app keeping things on the phone: Open-Meteo's free service is for non-commercial use,
 * and the app is sold. The core is told to hold it back (so a place saved in a backup from a hosted Life Is is never
 * used and nothing can turn it on), and as a second lock the phone's way out refuses any open-meteo.com address.
 */
export const withoutOpenMeteo = (fetcher) => fetcher && (async (url, ...rest) => {
  if (/(^|\.)open-meteo\.com$/i.test(new URL(url).hostname)) throw new Error(t('Weather is not in the phone app'));
  return fetcher(url, ...rest);
});
/**
 * Film, music and game lookups are left out the same way: MusicBrainz's free service is for non-commercial use, and
 * UPCitemdb's terms do not say. A switch turned on earlier, or brought in a backup, no longer does anything here.
 */
export const withoutTitleServices = (fetcher) => fetcher && (async (url, ...rest) => {
  if (/(^|\.)(musicbrainz\.org|upcitemdb\.com)$/i.test(new URL(url).hostname)) throw new Error(t('Film, music and game lookups are not in the phone app'));
  return fetcher(url, ...rest);
});
/**
 * Owner's manual lookups are left out too (owner, Dec 26, 2026): the Internet Archive's terms are unclear for an app that is
 * sold. A switch brought in a backup does nothing here, and only its search is refused, so a recipe page kept on
 * web.archive.org can still be brought in. A link to a manual already kept still shows: it sends nothing by itself.
 */
export const withoutManualSearch = (fetcher) => fetcher && (async (url, ...rest) => {
  const { hostname, pathname } = new URL(url);
  if (/^(www\.)?archive\.org$/i.test(hostname) && /^\/+(advancedsearch|search|services)\b/i.test(pathname)) throw new Error(t("Owner's manual lookups are not in the phone app"));
  return fetcher(url, ...rest);
});
const notHere = async () => { throw new Refusal(400, t("There are no accounts or passwords when Life Is keeps everything on this device. Its lock is the device's own.")); };

/** The one person this device belongs to. Made the first time the app opens. */
async function owner(db) {
  const found = await db.get('SELECT id, username FROM users ORDER BY id LIMIT 1');
  if (found) return { id: found.id, username: found.username, name: (await displayName(db, found.id).get()).name, is_admin: true };
  // No password is kept: 'none' can never match one.
  const made = await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('me', 'none', 1, 1, ?)", [new Date().toISOString().slice(0, 19) + '+00:00']);
  return { id: made.lastId, username: 'me', name: 'me', is_admin: true };
}

/**
 * `held` is where the app remembers, outside the database, when the free trial began and whether Life Is has
 * been unlocked: { read(): Promise<{trial_started, unlocked, asks_first}>, begin(iso): Promise<void> }. Without it (the
 * tests of other things), everything is open. `asks_first` is the iPhone and iPad app: there the trial never begins by itself.
 * `extras.demo`, when given, is what the sign-in status says about a demo (the one that runs in a browser, demo.jsx).
 */
export async function deviceAnswers(db, outside = {}, held = null, extras = {}) {
  const user = await owner(db);
  // What the device calls its person changes while the app is open, so the sign-in answer is read fresh.
  const shownUser = async () => ({ ...user, name: (await displayName(db, user.id).get()).name });
  let standing = held ? await held.read() : { trial_started: null, unlocked: true };
  const access = () => accessNow(standing, new Date());
  // Free recipes before the unlock: the 14-day trial does not lift the limit, only the unlock does.
  const recipeRoom = () => setRecipeLimit(standing.unlocked ? null : FREE_RECIPES);
  recipeRoom();
  const accessAnswer = async () => ({ json: { ...access(), recipes: standing.unlocked ? null : { kept: await recipesKept(db), free: FREE_RECIPES, warn_from: WARN_FROM } } });
  const account = async () => ({ json: { idle_minutes: 0, idle_choices: [0] } });
  const limited = { ...outside, noWeather: true, noTitles: true, noManuals: true, ...(outside.fetcher ? { fetcher: withoutManualSearch(withoutTitleServices(withoutOpenMeteo(outside.fetcher))) } : {}) };
  const routes = [
    ['GET', /^\/api\/health$/, async () => ({ json: { status: 'ok' } })],
    ['GET', /^\/api\/access$/, accessAnswer],
    // After a purchase, a restore or a refund: read what the device remembers again.
    ['POST', /^\/api\/access\/refresh$/, async () => { if (held) standing = await held.read(); recipeRoom(); return accessAnswer(); }],
    ['GET', /^\/api\/auth\/status$/, async () => ({ json: { setup_required: false, local: true, on_device: true, user: await shownUser(), ...(extras.demo ? { demo: extras.demo } : {}) } })],
    ['POST', /^\/api\/auth\/logout$/, async () => ({ status: 204 })],
    ['POST', /^\/api\/auth\/(setup|login|change-password)$/, notHere],
    ['POST', /^\/api\/users$/, notHere],
    ['GET', /^\/api\/account$/, account],
    ['PUT', /^\/api\/account$/, account],
    // Everything on this device as one file only a passphrase opens, and bringing such a file back.
    ['POST', /^\/api\/device\/backup$/, async (c) => ({ body: await makeBackup(db, c.body.passphrase, clock, standing.trial_started), headers: { 'Content-Type': 'application/octet-stream' } })],
    ['POST', /^\/api\/device\/restore$/, async (c) => {
      if (typeof c.body.file !== 'string') throw new Refusal(422, t('Choose the backup file'));
      let bytes;
      try { bytes = Uint8Array.from(atob(c.body.file), (ch) => ch.charCodeAt(0)); } catch { throw new Refusal(400, t("That file isn't a Life Is backup")); }
      const done = await restoreBackup(db, bytes, c.body.passphrase);
      // The trial day travels in the backup. Keep the earlier of it and this phone's own, so bringing a backup
      // back never lengthens the trial. A backup with no day (made before this) changes nothing. The unlock is not touched.
      if (held) standing = await held.read();
      recipeRoom();
      const day = earlierTrial(standing.trial_started, done.trial_started);
      if (held && day && day !== standing.trial_started) {
        await held.begin(day).then(() => { standing = { ...standing, trial_started: day }; }).catch((problem) => console.error(problem));
      }
      return { json: done };
    }],
    ...everydayRoutes(db, limited),
  ];

  /** Answers one request: { status, data, headers }. Never throws for a refusal; that is an answer too. */
  return async function answer(method, address, body) {
    const url = new URL(address, 'http://lifeis');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    let reply;
    try {
      const here = routes.filter(([, pattern]) => pattern.test(path));
      if (here.length === 0) throw new Refusal(404, 'Not found');
      const route = here.find(([m]) => m === method);
      if (!route) throw new Refusal(405, 'Method not allowed');
      // The parts the unlock covers: the trial begins at the first thing written, and once it has ended they
      // can be read but not changed. Nothing is ever hidden.
      const context = {
        path, query: url.searchParams, id: Number(route[1].exec(path)[1] ?? 0), body: body && typeof body === 'object' ? body : {},
        user, kitchen: kitchen(db, user.id, clock), clock, token: undefined, ip: '', https: true, local: true,
      };
      let allowed = decide(access(), method, path, body && typeof body === 'object' ? body : undefined);
      // Setting a project Finished sends the whole project again, so it is only finishing if nothing else about it changed.
      if ((allowed === 'read_only' || allowed === 'ask') && method === 'PUT' && /^\/api\/projects\/[0-9]+$/.test(path)) {
        const look = routes.find(([m, pattern]) => m === 'GET' && pattern.test(path));
        const kept = look ? (await look[2](context)).json : null;
        if (finishesProject(context.body, kept)) allowed = 'go';
      }
      if (allowed === 'read_only') throw new Refusal(402, ENDED_MESSAGE);
      // On the iPhone the person starts the trial. Nothing has been done yet: adapter.js asks, and sends the same request again after a yes.
      // 428 and not 402, which pages read as "the trial has ended" or "the free recipes are full".
      if (allowed === 'ask') return { status: 428, data: { detail: t('Not saved yet. This part needs the free trial or the unlock. Try again to choose, or open Settings.'), trial_ask: true }, headers: {} };
      reply = await route[2](context);
      // The trial begins once something has really been written: a save that was refused (a form left blank) does not start it.
      if (allowed === 'start' && (reply.status ?? 200) < 300 && !standing.trial_started) {
        standing = { ...standing, trial_started: new Date().toISOString() };
        // If the device cannot keep the day just now, what was written still stands, and the next change tries again.
        await held.begin(standing.trial_started).catch((problem) => { console.error(problem); standing = { ...standing, trial_started: null }; });
      }
    } catch (problem) {
      // `trial_ended` lets the pages tell the end of the free trial from any other refusal, in any language (it opens the unlock dialog).
      if (problem instanceof Problem || problem instanceof Refusal) reply = { status: problem.status, json: { detail: problem.message, ...(problem.message === ENDED_MESSAGE ? { trial_ended: true } : {}) } };
      else { console.error(problem); reply = { status: 500, json: { detail: t("That didn't work. Try again in a moment.") } }; }
    }
    return { status: reply.status ?? 200, data: reply.json !== undefined ? reply.json : reply.body ?? '', headers: reply.headers ?? {} };
  };
}
