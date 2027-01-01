import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { cardClass } from '../components/ui';
import { inApp, onDevice } from '../where';
import { PHONE_VOICE, phoneVoiceOffered, phoneVoiceOn } from '../device/phoneVoice';
import { LOCK, WATCH, cookLockOn, lockCould, watchCould, watchOn } from '../device/watchCook';
import { LOCK_ANDROID } from '../device/cookCard';
import { HOME_WIDGET, homeWidgetOffered, homeWidgetOn } from '../device/homeWidget';
import { hideNowOn } from '../screenGuard';
import { googleCode, googleCodeHere } from '../device/googleCode';
import { isBrowserDemo } from '../browserDemo.js';
import { dateLocale, plural, t, said } from '../lang.js';

// The privacy check-up: one short checklist of what other people could see. It only reads what Life Is already
// knows. Every line has a link to the switch that changes it, and nothing here changes anything by itself.

const get = (address) => axios.get(address).then(({ data }) => data).catch(() => null);
const IDLE_WORDS = { 5: t('5 minutes'), 15: t('15 minutes'), 30: t('30 minutes'), 60: t('1 hour'), 120: t('2 hours'), 480: t('8 hours') };
const dayWords = (value) => {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', year: 'numeric' });
};


function Line({ on, title, children, to, change }) {
  return (
    <li className="space-y-1 py-3" data-line>
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 font-medium text-gray-800 dark:text-life-50">{title}</h3>
        {on !== undefined && <span className={`rounded px-1.5 text-[11px] ${on ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`}>{on ? t('On') : t('Off')}</span>}
      </div>
      <div className="space-y-1 text-sm text-gray-700 dark:text-life-100">{children}</div>
      {to && <Link to={to} className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{change}</Link>}
    </li>
  );
}

function Part({ id, title, children }) {
  return (
    <section className={cardClass} data-part={id} aria-labelledby={`part-${id}`}>
      <h2 id={`part-${id}`} className="font-semibold text-life-800 dark:text-life-50">{title}</h2>
      <ul className="mt-1 divide-y divide-life-100 dark:divide-life-700">{children}</ul>
    </section>
  );
}

/** Every outside connection that is on, with what it sends, and a count of the ones that are off. */
function connectionsFrom({ weather, mail, lookups, photos, bank, recalls, assistant, calendars, connector, backupCopy, paused }) {
  const rows = [];
  const add = (id, name, on, sends, to) => rows.push({ id, name, on, sends: said(sends), to });
  if (weather && !onDevice()) add('weather', t('Weather'), Boolean(weather.place), weather.service?.sends, '/settings/connections#weather');
  if (mail) add('mail', t('Email'), mail.accounts.length > 0 && !paused?.mail, mail.service?.sends, '/settings/connections#mail');
  if (lookups) {
    add('lookups', t('Grocery lookups'), Boolean(lookups.groceries), lookups.grocery_service?.sends, '/settings/connections#lookups');
    add('lookups', t('Book lookups'), Boolean(lookups.books), lookups.service?.sends, '/settings/connections#lookups');
    if (lookups.title_services) add('lookups', t('Film, music and game lookups'), Boolean(lookups.titles), lookups.title_services.sends, '/settings/connections#lookups');
    if (lookups.manual_service) add('manual-lookup', t("Owner's manual lookups"), Boolean(lookups.manuals), lookups.manual_service.sends, '/settings/connections#manual-lookup');
    if (lookups.film_service) add('lookups', t('TMDB film lookups'), Boolean(lookups.films), lookups.film_service.sends, '/settings/connections#lookups');
  }
  if (photos) add('photos', t('Photos from Immich'), photos.connected && !paused?.photos, photos.service?.sends, '/settings/connections#photos');
  if (bank) add('bank', t('Bank accounts (SimpleFIN)'), Boolean(bank.on && bank.connection), bank.service?.sends, '/settings/connections#bank');
  // The phone apps only, kept on the phone: what the widget shows to anyone who sees the Home Screen.
  if (homeWidgetOffered()) add('home-widget', t('Home Screen widget'), homeWidgetOn(), HOME_WIDGET.sends, '/settings/connections#home-widget');
  if (recalls) add('recalls', t('Recall alerts'), Boolean(recalls.on), recalls.service?.sends, '/settings/connections#recalls');
  if (calendars) add('other-calendars', t('Other calendars'), calendars.calendars.length > 0 && !paused?.calendars, calendars.service?.sends, '/settings/calendars#other-calendars');
  if (backupCopy?.available && backupCopy.admin) add('backup-copy', t('A second backup copy'), Boolean(backupCopy.on), backupCopy.sends, '/settings/data#backup-copy');
  if (assistant) add('assistant', t('AI assistant'), Boolean(assistant.enabled), assistant.service?.sends, '/settings/ai#assistant');
  // The Android app only, kept on the phone: the phone's own voice typing for the mic in search.
  if (phoneVoiceOffered()) add('voice-search', t('Voice search'), phoneVoiceOn(), PHONE_VOICE.sends, '/settings/connections#voice-search');
  // The iPhone app only: what Apple's own link copies to a watch (device/watchCook.js). Cooking on the Lock Screen is on both phones.
  if (watchCould()) add('apple-watch', t('Apple Watch'), watchOn(), WATCH.sends, '/settings/connections#apple-watch');
  if (lockCould()) add('cooking-lock-screen', t('Cooking on the Lock Screen'), cookLockOn(), watchCould() ? LOCK.sends : LOCK_ANDROID.sends, '/settings/connections#cooking-lock-screen');
  if (connector && connector.available !== false) add('ai-apps', t('Use Life Is from your AI app'), Boolean(connector.household_on), connector.service?.sends, '/settings/ai#ai-apps');
  return rows;
}

export default function PrivacyCheck() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      get('/api/manual'), get('/api/privacy/people'), get('/api/account'), get('/api/reminders'), get('/api/paused'),
      get('/api/weather'), get('/api/mail'), get('/api/lookups'), get('/api/photos'), get('/api/money/simplefin'),
      get('/api/recalls'), get('/api/assistant'), get('/api/calendar/others'), get('/api/connector'), get('/api/backup-copy'),
    ]).then(([manual, people, account, reminders, paused, weather, mail, lookups, photos, bank, recalls, assistant, calendars, connector, backupCopy]) => {
      if (live) setData({ manual, people, account, reminders, paused, weather, mail, lookups, photos, bank, recalls, assistant, calendars, connector, backupCopy });
    });
    return () => { live = false; };
  }, []);

  if (!data) return <p className="text-sm text-gray-600 dark:text-life-200" role="status">{t('Checking…')}</p>;
  const { manual, people, account, reminders, paused } = data;
  const share = manual?.share;
  const connections = connectionsFrom({ ...data, paused });
  const open = connections.filter((c) => c.on);
  // The AI parts stay out of sight until they are on, as they do in Settings.
  const closed = connections.filter((c) => !c.on && !['assistant', 'ai-apps'].includes(c.id));
  const ways = reminders?.settings;

  return (
    <div className="space-y-4" data-privacy-check>
      <div>
        <Link to="/settings" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('‹ Settings')}</Link>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Privacy check-up')}</h1>
        <p className="text-sm text-gray-600 dark:text-life-200">{t('What other people could see. This page only reads. Each line has a link to the switch that changes it.')}</p>
      </div>

      <Part id="guest" title={t('What a guest sees')}>
        <Line on={Boolean(share?.on)} title={t('The house manual link')} to="/manual" change={t('Change it in the house manual')}>
          {share?.on
            ? <p>{share.expires_on ? t('Anyone who has the link can read the manual without signing in, until {date}.', { date: dayWords(share.expires_on) }) : t('Anyone who has the link can read the manual without signing in, with no end day.')} {share.pets ? t('It includes your pets.') : t('It leaves your pets out.')} {t('Entries marked private are never shown.')}</p>
            : <p>{t('No link is on, so a guest sees nothing of your Life Is.')}</p>}
        </Line>
      </Part>

      {people && (
        <Part id="people" title={t('What the other people who sign in see')}>
          {people.others === 0 ? (
            <Line title={t('Nobody else signs in here')}>
              <p>{t('Only you have an account, so nothing here is seen by anyone else.')}</p>
            </Line>
          ) : (
            <>
              <Line title={t('Your lists')} to="/media/lists" change={t('Change who sees a list')}>
                <p>{people.shared_lists.length ? t('Shared with everyone who signs in: {list}.', { list: people.shared_lists.join(', ') }) : t('None of your lists is shared.')}</p>
              </Line>
              <Line title={t('Your spending categories')} to="/money" change={t('Change who sees a category')}>
                <p>{people.shared_categories.length ? t('Shared by name: {list}.', { list: people.shared_categories.map((c) => t('{name} ({people})', { name: c.name, people: plural(c.people, '{n} person', '{n} people') })).join(', ') }) : t('None of your categories is shared.')}</p>
              </Line>
              <Line title={t('Things kept private')} to="/things" change={t('Change who sees a thing')}>
                <p>{people.shared_private_things ? plural(people.shared_private_things, '{n} private thing is shared with people you chose.', '{n} private things are shared with people you chose.') : t('No private thing is shared.')}</p>
              </Line>
              <Line title={t('Trips')} to="/plans/trips" change={t('Change a trip')}>
                <p>{people.shared_trips.length ? t('Other people see the name and days of: {list}.', { list: people.shared_trips.join(', ') }) : t('No trip is shared.')}{people.private_trips ? ` ${plural(people.private_trips, '{n} trip is marked private.', '{n} trips are marked private.')}` : ''}</p>
              </Line>
              <Line title={t('Everything else')} to="/settings/people#people" change={t('See who has an account')}>
                <p>{plural(people.others, '{n} other person signs in here. Things you keep, recipes, the pantry and the calendar are in the same household.', '{n} other people sign in here. Things you keep, recipes, the pantry and the calendar are in the same household.')}</p>
              </Line>
            </>
          )}
        </Part>
      )}

      <Part id="screen" title={t('What shows when the app is left open')}>
        {onDevice() ? (
          <Line title={t('This device')}>
            <p>{t("Life Is on this device has no sign-in of its own. The phone's own screen lock is what keeps others out.")}</p>
          </Line>
        ) : (
          <Line title={t('Signing out by itself')} to="/settings/account#idle" change={t('Change the sign-out time')}>
            {!account ? <p>{t("Couldn't read this just now.")}</p>
              : account.idle_minutes === 0 ? <p>{t('Never. Whatever page is on the screen stays there until someone closes it.')}</p>
                : <p>{t('After {time} without use. A notice comes a minute before, then the screen clears and you are signed out. Until then, the page on the screen stays readable.', { time: IDLE_WORDS[account.idle_minutes] ?? t('{n} minutes', { n: account.idle_minutes }) })}</p>}
          </Line>
        )}
        {!isBrowserDemo && (
          <Line on={hideNowOn()} title={t('Hide now')} to="/settings/account#hide-now" change={t('Change it')}>
            {onDevice()
              ? <p>{t('A Hide button in the top bar covers the screen. It only covers: anyone with this phone can uncover it.')}</p>
              : <p>{t('A Hide button in the top bar covers the screen and signs you out, here and in every other tab of this browser.')}</p>}
          </Line>
        )}
      </Part>

      <Part id="reminders" title={t('What reminders show on a locked phone')}>
        {!ways ? <Line title={t('Reminders')}><p>{t("Couldn't read this just now.")}</p></Line> : (
          <>
            {!inApp() && !reminders.can?.push && !reminders.can?.ntfy && !reminders.can?.mail_available && (
              <Line title={t('None')}><p>{t("This Life Is can't send reminders to a phone, so nothing shows on a lock screen.")}</p></Line>
            )}
            {inApp() && (
              <Line on={ways.phone} title={t('On this phone')} to="/settings/reminders" change={t('Change it in Reminders')}>
                <p>{!ways.phone ? t('Off. Nothing is shown.') : ways.say?.phone === true
                  ? t('Says what each thing is, such as the name of a thing, a checkup or a step. Anyone who sees the lock screen can read it.')
                  : t('Says only how many things are due. A cooking timer says only that a timer is done.')}</p>
              </Line>
            )}
            {reminders.can?.push && (
              <Line on={ways.push} title={t('This browser, and others you allow')} to="/settings/reminders" change={t('Change it in Reminders')}>
                <p>{!ways.push ? t('Off. Nothing is shown.') : !ways.say ? said(reminders.services?.push?.sends) : ways.say.push === true
                  ? t('Says what each thing is, so anyone who sees a locked screen can read it. Your browser maker sees that a message went, not what it says.')
                  : t('Says only how many things are due. A cooking timer says only that a timer is done. Your browser maker sees that a message went, not what it says.')}</p>
              </Line>
            )}
            {reminders.can?.ntfy && (
              <Line on={Boolean(ways.ntfy)} title="ntfy" to="/settings/reminders" change={t('Change it in Reminders')}>
                <p>{ways.ntfy ? (ways.ntfy.detail === 'full' ? t('Says what each thing is, so it can be read on a locked phone.') : t('Says only how many things are due. A cooking timer says only that a timer is done.')) : t('Off. Nothing is shown.')}</p>
              </Line>
            )}
            {reminders.can?.mail_available && (
              <Line on={ways.email} title={t('Email')} to="/settings/reminders" change={t('Change it in Reminders')}>
                <p>{ways.email ? t('Sent to your own address. A locked phone shows whatever its mail app shows for a new message.') : t('Off. Nothing is sent.')}</p>
              </Line>
            )}
          </>
        )}
      </Part>

      <Part id="connections" title={t('Which outside connections are on')}>
        {open.length === 0 && <Line title={t('None')}><p>{t('Nothing is on, so Life Is sends nothing outside.')}</p></Line>}
        {open.map((c) => (
          <Line key={c.name} on title={c.name} to={c.to} change={t('Change {name}', { name: c.name.toLowerCase() })}>
            <p><span className="font-medium">{t('What it sends:')}</span> {c.sends}</p>
          </Line>
        ))}
        {googleCodeHere() && (
          <Line title={googleCode().name}>
            <p><span className="font-medium">{t('What it sends:')}</span> {googleCode().sends}</p>
            <p>{googleCode().noSwitch}</p>
          </Line>
        )}
        {closed.length > 0 && (
          <Line title={t('Off: {n}', { n: closed.length })} to="/settings/connections" change={t('See them in Connections')}>
            <p>{t('{list}. Nothing is sent for these.', { list: closed.map((c) => c.name).join(', ') })}</p>
          </Line>
        )}
        <li className="py-2">
          <Link to="/what-this-app-sends" className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200" data-what-sends-link>{t('See every connection, with its sentence and how to check for yourself')}</Link>
        </li>
      </Part>
    </div>
  );
}
