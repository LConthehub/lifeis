import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { cardClass } from '../components/ui';
import { inApp, linkedServer, onApple, onDevice, storeName, unlockTools } from '../where';
import { t, said } from '../lang.js';
import { PHONE_VOICE, phoneVoiceOffered, phoneVoiceOn } from '../device/phoneVoice';
import { LOCK, WATCH, WATCH_ANDROID, cookLockOn, lockCould, watchCould, watchIsAndroid, watchOn } from '../device/watchCook';
import { LOCK_ANDROID } from '../device/cookCard';
import { googleCode, googleCodeHere } from '../device/googleCode';

// "What this app sends": every outside connection, on or off, with its switch, its sentence, and a way to check for
// yourself. It only reads what Life Is already knows (the same answers Settings and the privacy check-up use).
// A connection's own sentence comes from the connection itself (its `sends`), never written here. The few that
// have none are shown with the words their own screen uses, and are marked as such.

const get = (address) => axios.get(address).then(({ data }) => data).catch(() => null);
const SERVER_WORDS = t('Life Is only reads from the server: nothing on it is ever changed.');
const PLAY_WORDS = t('One purchase, through {store}. No account needed, and nothing about you is sent by Life Is.', { store: t(storeName()) });

/** Every connection Life Is can make. `state`: on, off, ask (nothing to turn on: it happens only when you ask), sometimes (the app does it now and then) or always (Google's own code in the Android app: no switch, listed with what is on). `missing`: this copy of Life Is does not offer it. */
function connectionsFrom(d) {
  const rows = [];
  const add = (id, name, state, sends, to, extra = {}) => rows.push({ id, name, state, sends: said(sends), to, ...extra });
  const paused = d.paused ?? {};
  const w = d.weather;
  // Weather is not in the phone app keeping things on the phone, so it is not listed there (as with TMDB).
  if (!onDevice()) add('weather', t('Weather'), !w ? 'missing' : w.place ? 'on' : 'off', w?.service?.sends, '/settings/connections#weather');
  const m = d.mail;
  add('mail', t('Email'), !m ? 'missing' : m.accounts.length > 0 && !paused.mail ? 'on' : 'off', m?.service?.sends, '/settings/connections#mail');
  const l = d.lookups;
  add('lookups', t('Grocery lookups'), !l ? 'missing' : l.groceries ? 'on' : 'off', l?.grocery_service?.sends, '/settings/connections#lookups');
  add('lookups', t('Book lookups'), !l ? 'missing' : l.books ? 'on' : 'off', l?.service?.sends, '/settings/connections#lookups');
  // Not in the phone app keeping things on the phone either.
  if (!onDevice()) add('lookups', t('Film, music and game lookups'), !l ? 'missing' : l.titles ? 'on' : 'off', l?.title_services?.sends, '/settings/connections#lookups');
  if (!l || l.film_service) add('lookups', t('TMDB film lookups'), !l ? 'missing' : l.films ? 'on' : 'off', l?.film_service?.sends, '/settings/connections#lookups');
  if (!onDevice()) add('manual-lookup', t("Owner's manual lookups"), !l ? 'missing' : l.manuals ? 'on' : 'off', l?.manual_service?.sends, '/settings/connections#manual-lookup');
  const p = d.photos;
  add('photos', t('Photos from Immich'), !p ? 'missing' : p.connected && !paused.photos ? 'on' : 'off', p?.service?.sends, '/settings/connections#photos');
  add('media', t('Jellyfin or Emby'), !Array.isArray(d.servers) ? 'missing' : d.servers.length > 0 ? 'on' : 'off', null, '/media/connections', { says: SERVER_WORDS });
  add('books', t('Book servers'), !Array.isArray(d.libraries) ? 'missing' : d.libraries.length > 0 ? 'on' : 'off', null, '/media/connections', { says: SERVER_WORDS });
  const b = d.bank;
  add('bank', t('Bank accounts (SimpleFIN)'), !b || !b.available ? 'missing' : b.on && b.connection ? 'on' : 'off', b?.service?.sends, '/settings/connections#bank');
  const r = d.recalls;
  add('recalls', t('Recall alerts'), !r ? 'missing' : r.on ? 'on' : 'off', r?.service?.sends, '/settings/connections#recalls');
  const c = d.calendars;
  add('other-calendars', t('Other calendars'), !c ? 'missing' : c.calendars.length > 0 && !paused.calendars ? 'on' : 'off', c?.service?.sends, '/settings/calendars#other-calendars');
  const rem = d.reminders;
  if (rem?.can?.push) add('reminders', t('Reminders by browser notification'), rem.settings?.push ? 'on' : 'off', rem.services?.push?.sends, '/settings/reminders');
  if (rem?.can?.ntfy) add('reminders', t('Reminders by ntfy'), rem.settings?.ntfy ? 'on' : 'off', rem.services?.ntfy?.sends, '/settings/reminders');
  if (rem?.can?.mail_available) add('reminders', t('Reminders by email to yourself'), rem.settings?.email ? 'on' : 'off', rem.services?.email?.sends, '/settings/reminders');
  const bc = d.backupCopy;
  if (bc?.available) {
    add('backup-copy', t('A second backup copy'), bc.admin ? (bc.on ? 'on' : 'off') : 'admin', bc.sends, '/settings/data#backup-copy');
  }
  add('recipe-web', t('Recipes from a website'), !d.recipeWeb ? 'missing' : d.recipeWeb.available ? 'ask' : 'missing', d.recipeWeb?.service?.sends, '/settings/data#recipe-web');
  const a = d.assistant;
  add('assistant', t('AI assistant'), !a ? 'missing' : a.enabled ? 'on' : 'off', a?.service?.sends, '/settings/ai#assistant', { ai: true });
  const k = d.connector;
  if (!k || k.available !== false) add('ai-apps', t('Use Life Is from your AI app'), !k ? 'missing' : k.household_on ? 'on' : 'off', k?.service?.sends, '/settings/ai#ai-apps', { ai: true });
  const h = d.webhooks;
  add('webhooks', t('Webhooks'), !h || !h.can_send ? 'missing' : h.hooks.some((x) => x.on) ? 'on' : 'off', h?.sends, '/settings/tools#webhooks');
  // Single sign-on lives on a Life Is the person hosts. Its sentence says what is sent while someone signs in that way.
  const sso = d.sso;
  if (!onDevice() && !linkedServer() && (!sso || sso.available)) {
    add('single-sign-on', t('Single sign-on'), !sso ? 'missing' : sso.on ? 'on' : sso.settings ? 'off' : 'admin', sso?.sends, '/settings/account#single-sign-on');
  }
  // The Android app only, and kept on the phone: the phone's own voice typing for the mic in search.
  if (phoneVoiceOffered()) add('voice-search', t('Voice search'), phoneVoiceOn() ? 'on' : 'off', PHONE_VOICE.sends, '/settings/connections#voice-search');
  // The Android app only: the voice file a phone may need before it can turn speech into words by itself (Search.jsx).
  if (inApp() && !onApple()) add('voice-file', t('Voice file for search'), 'ask', t('If your phone needs a voice file, you can tap Get the voice file. Your phone then downloads it, usually from Google. What you say stays on the phone.'), null);
  // The Android app only: Google's purchase and built-in AI code reports to Google by itself (device/googleCode.js).
  if (googleCodeHere()) { const g = googleCode(); add('google-code', g.name, 'always', g.sends, null, { note: g.noSwitch }); }
  // The phone apps only (device/askReview.js).
  if (inApp()) add('rating', t("The store's rating box"), 'sometimes', t('Now and then, after you finish cooking, the app asks {store} to show its rating box. Life Is sends nothing about you. If you leave a rating, it goes to the store.', { store: t(storeName()) }), null);
  // What Apple's own link copies to a watch (the iPhone app only), or Google's (the Android app only). See device/watchCook.js.
  if (watchCould() && !watchIsAndroid()) add('apple-watch', t('Apple Watch'), watchOn() ? 'on' : 'off', WATCH.sends, '/settings/connections#apple-watch');
  if (watchCould() && watchIsAndroid()) add('watch', t('Android watch'), watchOn() ? 'on' : 'off', WATCH_ANDROID.sends, '/settings/connections#watch');
  // Cooking on the Lock Screen is on both phones.
  if (lockCould()) add('cooking-lock-screen', t('Cooking on the Lock Screen'), cookLockOn() ? 'on' : 'off', watchCould() && !watchIsAndroid() ? LOCK.sends : LOCK_ANDROID.sends, '/settings/connections#cooking-lock-screen');
  if (onDevice() && unlockTools()) add('unlock', t('Unlock Life Is, through {store}', { store: t(storeName()) }), 'ask', null, '/settings/data#unlock', { says: onApple() ? `${PLAY_WORDS} ${t('The free trial starts there too, for $0.')}` : PLAY_WORDS });
  return rows;
}

const BADGE = { on: t('On'), off: t('Off'), ask: t('Only when you ask'), sometimes: t('Now and then'), always: t('By itself'), admin: t('Set by the person in charge'), missing: t('Not offered here') };

/** On, or running by itself with no switch. */
const isOn = (c) => c.state === 'on' || c.state === 'always';

function Row({ c }) {
  const lit = isOn(c);
  return (
    <li className="space-y-1 py-3" data-connection={c.id} data-state={c.state}>
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 font-medium text-gray-800 dark:text-life-50">{c.name}</h3>
        <span className={`rounded px-1.5 text-[11px] ${lit ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`}>{BADGE[c.state]}</span>
      </div>
      <div className="space-y-1 text-sm text-gray-700 dark:text-life-100">
        {c.state === 'missing' && <p>{t('This copy of Life Is does not offer it, so nothing is sent.')}</p>}
        {c.state === 'admin' && <p>{t('Only the person in charge of this Life Is can see or change it.')}</p>}
        {c.sends && c.state !== 'missing' && c.state !== 'admin' && <p data-sends><span className="font-medium">{t('What it sends:')}</span> {c.sends}</p>}
        {c.sends && c.state === 'admin' && <p data-sends><span className="font-medium">{t('What it would send:')}</span> {c.sends}</p>}
        {!c.sends && c.says && c.state !== 'missing' && <p data-says><span className="font-medium">{t('What its own screen says:')}</span> {c.says} {t('It has no sentence of its own yet.')}</p>}
        {c.state === 'ask' && c.sends && <p>{t('There is nothing to turn on. It happens only when you ask.')}</p>}
        {c.state === 'sometimes' && <p>{t('There is nothing to turn on. You can close the box.')}</p>}
        {c.state === 'always' && c.note && <p>{c.note}</p>}
      </div>
      {c.to && c.state !== 'missing' && c.state !== 'admin' ? <Link to={c.to} className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{c.state === 'ask' ? t('See where it is used') : t('Change {name}', { name: c.name.toLowerCase() })}</Link> : null}
    </li>
  );
}

function CheckForYourself() {
  const device = onDevice();
  const linked = linkedServer();
  return (
    <section className={cardClass} data-part="check" aria-labelledby="part-check">
      <h2 id="part-check" className="font-semibold text-life-800 dark:text-life-50">{t('Check for yourself')}</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t("You do not have to take this page's word for it.")}</p>
      {device ? (
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-gray-700 dark:text-life-100" data-check="device">
          <li>{t('This phone keeps what you write on the phone. Life Is sends nothing unless a connection above says On.')}</li>
          {googleCodeHere() && <li>{t("Google's own code in this app contacts Google by itself, so your phone's settings will show a little data use even with every connection off.")}</li>}
          <li>{t("Your phone's own settings show what an app uses the network for. On Android, open Settings, then Apps, then Life Is, and look at its mobile and Wi-Fi data. The exact words differ by phone maker. Use Life Is for a while with every connection off, then look again.")}</li>
          <li>{t('Turn on airplane mode and open Life Is. What you wrote on this phone is still there. Only a connection that is on needs the internet.')}</li>
        </ol>
      ) : (
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-gray-700 dark:text-life-100" data-check="server">
          {linked && <li>{t('This app is signed in to a Life Is on a server. The outside connections are made by that server, not by this phone.')}</li>}
          <li>{t('Start with the switches above. A connection that is off asks nothing. One that is on sends what its sentence says.')}</li>
          <li>{t("The pages of Life Is load from your own Life Is address and have no outside addresses in them. To see it, open your browser's developer tools (often the F12 key), choose Network, and use Life Is: the requests go to your Life Is only.")}</li>
          <li>{t("The outside requests are made by the server that runs Life Is, not by your browser. Life Is does not keep a list of them. To see them, use a tool of your own on your network: your router's or firewall's list of connections or name lookups for that server, or a filter such as Pi-hole. With every connection above off, Life Is itself should ask for nothing.")}</li>
          <li>{t("To be sure, block that server's outside access at your firewall. What you wrote stays on your server and keeps working. A connection that is on will say it cannot reach its service.")}</li>
        </ol>
      )}
    </section>
  );
}

export default function WhatSends() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      get('/api/paused'), get('/api/weather'), get('/api/mail'), get('/api/lookups'), get('/api/photos'), get('/api/connections'), get('/api/libraries'),
      get('/api/money/simplefin'), get('/api/recalls'), get('/api/calendar/others'), get('/api/reminders'), get('/api/backup-copy'),
      get('/api/kitchen/recipes/from-web'), get('/api/assistant'), get('/api/connector'), get('/api/webhooks'), get('/api/auth/sso'),
    ]).then(([paused, weather, mail, lookups, photos, servers, libraries, bank, recalls, calendars, reminders, backupCopy, recipeWeb, assistant, connector, webhooks, sso]) => {
      if (live) setData({ paused, weather, mail, lookups, photos, servers, libraries, bank, recalls, calendars, reminders, backupCopy, recipeWeb, assistant, connector, webhooks, sso });
    });
    return () => { live = false; };
  }, []);

  if (!data) return <p className="text-sm text-gray-600 dark:text-life-200" role="status">{t('Checking…')}</p>;
  const all = connectionsFrom(data);
  const on = all.filter(isOn);
  // The AI parts stay out of sight here until they are on. They are still here, behind "More". (Settings has an AI group of its own.)
  const quietAi = all.filter((c) => c.ai && !isOn(c));
  const rest = all.filter((c) => !isOn(c) && !c.ai);
  return (
    <div className="space-y-4" data-what-sends>
      <div>
        <Link to="/privacy-check" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('‹ Privacy check-up')}</Link>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('What this app sends')}</h1>
        <p className="text-sm text-gray-600 dark:text-life-200">{t('Every outside connection Life Is can make, on or off. Each has its own sentence about what it sends, and a link to its switch. This page only reads.')}</p>
      </div>

      <section className={cardClass} data-part="on" aria-labelledby="part-on">
        <h2 id="part-on" className="font-semibold text-life-800 dark:text-life-50">{t('On ({n})', { n: on.length })}</h2>
        <ul className="mt-1 divide-y divide-life-100 dark:divide-life-700">
          {on.length === 0 && <li className="py-3 text-sm text-gray-700 dark:text-life-100">{t('Nothing is on, so Life Is sends nothing outside.')}</li>}
          {on.map((c) => <Row key={c.name} c={c} />)}
        </ul>
      </section>

      <section className={cardClass} data-part="off" aria-labelledby="part-off">
        <h2 id="part-off" className="font-semibold text-life-800 dark:text-life-50">{t('Off, or only when you ask ({n})', { n: rest.length })}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('Nothing is sent for the ones marked Off.')}</p>
        <ul className="mt-1 divide-y divide-life-100 dark:divide-life-700">{rest.map((c) => <Row key={c.name} c={c} />)}</ul>
        {quietAi.length > 0 && (
          <details className="mt-2" data-more>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm text-life-600 underline dark:text-life-200">{t('More')}</summary>
            <ul className="divide-y divide-life-100 dark:divide-life-700">{quietAi.map((c) => <Row key={c.name} c={c} />)}</ul>
          </details>
        )}
      </section>

      <CheckForYourself />
    </div>
  );
}
