import { Fragment, useEffect, useRef, useState } from 'react';
import CopyButton from '../components/Copy';
import Icon from '../components/Icon';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { OnOffBox, ForgetIt, usePaused } from '../components/OnOff';
import { Field, HowThisWorks, actionClass, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from '../components/ui';
import { useAi } from '../components/useAi';
import { hideNowOn, setHideNowOn } from '../screenGuard';
import { isBrowserDemo } from '../browserDemo.js';
import { LifeAreasPicker } from '../components/LifeAreas';
import PartsSwitches from '../components/PartsSwitches';
import AutoBackup from '../components/AutoBackup';
import LeaveServer from '../components/LeaveServer';
import { inApp, linkedServer, oldData, onDevice, serverOrigin, unlockTools } from '../where';
import Art from '../components/Art';
import { ConnectorService } from '../components/Connector';
import { AssistantService, HideAi } from '../components/Assistant';
import { RemindersSettings } from '../components/Reminders';
import { RecallAlertsService } from '../components/Recalls';
import { BankReadingService } from '../components/BankReading';
import { PeopleSignIn, SignInSecurity } from '../components/Security';
import SingleSignOn from '../components/SingleSignOn';
import { HouseholdPeople } from '../components/HouseholdPeople';
import { PersonalKeys } from '../components/Keys';
import { ApiKeys } from '../components/ApiKeys';
import { AllergySetup } from '../components/Allergies';
import Trash from '../components/Trash';
import { WebhooksService } from '../components/Webhooks';
import YourFiles, { CopyNotice, noteCopyMade } from '../components/YourFiles';
import BusyLink from '../components/BusyLink';
import UnlockButtons from '../components/UnlockButtons';
import { UnlockRow } from '../components/UnlockSpots';
import TrialWords from '../components/TrialWords';
import SecondCopy from '../components/SecondCopy';
import RestoreBackup from '../components/RestoreBackup';
import HomeboxIn from '../components/HomeboxIn';
import ServiceRow from '../components/ServiceRow';
import { rich } from '../components/Rich';
import { TickerSwitch } from '../components/Ticker';
import ThemePicker from '../components/ThemePicker';
import { LANGUAGES, dateLocale, language, plural, setLanguage, t, said as sayIt } from '../lang.js';
import { PhoneVoiceService } from '../components/PhoneVoice';
import { phoneVoiceOffered } from '../device/phoneVoice';
import { ShareCardsService } from '../components/ShareCards';
import { CookLockService, WatchService } from '../components/WatchSwitch';
import { watchCould } from '../device/watchCook';
import { shareCardsOffered } from '../device/shareCards';

const IDLE_TEXT = { 5: t('5 minutes'), 15: t('15 minutes'), 30: t('30 minutes'), 60: t('1 hour'), 120: t('2 hours'), 480: t('8 hours'), 0: t('Stay signed in') };

// ==================== LAYOUT ====================

// Settings are split into groups, one shown at a time. Each section has an id, so a link
// like /settings#unlock (or /settings/data#unlock) opens the right group and scrolls to it. `words` are extra
// search terms for the filter box. `when` leaves a section out where it doesn't apply (the app, a server).
const server = () => !onDevice();
const GROUPS = [
  {
    id: 'home', label: t('Your home'), icon: 'home',
    sections: [
      { id: 'your-name', title: t('Your name'), words: 'name call display nickname greeting called', render: () => <YourName /> },
      { id: 'life', title: t('What Life Is looks after'), words: 'sections areas sewing garden cookware clothing money spending show hide', render: ({ onLifeChanged }) => <Titled title={t('What Life Is looks after')} hint={t('Decides which sections and kinds show first. Nothing is removed by unchecking.')}><LifeAreasPicker onSaved={onLifeChanged} /></Titled> },
      { id: 'parts', title: t('Parts of Life Is'), words: 'parts sections switch turn off on hide show tuck away inventory things places pantry meals calendar house manual household in charge', render: ({ onLifeChanged }) => <Titled title={t('Parts of Life Is')} hint={t('Turn off what you don’t use. Nothing is deleted, and turning it on brings it all back.')}><PartsSwitches onSaved={onLifeChanged} /></Titled> },
      { id: 'tags', title: t('Tags'), words: 'tags labels organize nest merge rename categories', render: () => <TagsSetting /> },
      { id: 'snap', title: t('SNAP / EBT'), words: 'snap ebt food stamps groceries tag eligible counts benefits shopping', render: () => <SnapSetting /> },
      { id: 'allergies', title: t('Allergies'), words: 'allergy allergies allergen label dairy eggs peanuts nuts wheat soy fish shellfish sesame swap swaps food check', render: () => <section className={cardClass}><AllergySetup /></section> },
      { id: 'mail-page', title: t('Mail'), words: 'mail inbox email letters messages read', render: () => <MailSetting /> },
      { id: 'look', title: t('Look'), words: 'theme themes dark mode light night day colour color appearance device system brown cream mushroom language plain cyberpunk schoolroom terminal cutesy azalea swamp princess pink magnolia font ticker moving line scroll', render: () => <Look /> },
    ],
  },
  {
    id: 'people', label: t('People'), icon: 'care',
    sections: [
      { id: 'household', title: t('Your household'), words: 'children pets kids person in charge step down join same copies add rename remove adults', when: server, render: () => <HouseholdPeople /> },
      { id: 'people', title: t('People in this Life Is'), words: 'user account add family person locked out two-step passkey', when: (user) => server() && user.is_admin, render: () => <div className="space-y-4"><AddPerson /><PeopleSignIn /></div> },
    ],
  },
  {
    id: 'reminders', label: t('Reminders'), icon: 'reminder',
    sections: [
      { id: 'reminders', title: t('Reminders that reach you'), words: 'notify notification notifications push ntfy email digest morning alert remind phone browser', render: () => <Titled title={t('Reminders that reach you')}><RemindersSettings /></Titled> },
    ],
  },
  {
    id: 'calendars', label: t('Calendars'), icon: 'date',
    sections: [
      { id: 'calendar-link', title: t('Your phone’s calendar'), words: 'apple google ical ics subscribe link feed outlook', when: server, render: () => <CalendarLink /> },
      { id: 'busy-link', title: t('A link to your busy times'), words: 'busy free share link planning schedule availability times', when: server, render: () => <BusyLink /> },
      { id: 'other-calendars', title: t('Other calendars'), words: 'follow ical ics busy google apple work', render: () => <Plain><OtherCalendarsService /></Plain> },
    ],
  },
  {
    id: 'connections', label: t('Connections'), icon: 'link', jump: false,
    hint: t('Each one is off until you turn it on, and says what it sends.'),
    how: [t('Life Is keeps what you write on this computer and works without any of these. Any of them can be turned off again.'), t("The one other time Life Is reaches out is when you paste a recipe's web address: it fetches that one page.")],
    sections: [
      { id: 'what-sends', title: t('What this app sends'), words: 'sends privacy outside connections network internet check what leaves list every sentence switch', render: () => <Link to="/what-this-app-sends" className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200" data-what-sends>{t('See everything this app sends →')}</Link> },
      // Open-Meteo's free service is for non-commercial use, so weather is offered only on a Life Is the person hosts (like TMDB below).
      { id: 'weather', under: t('Everyday'), title: t('Weather'), words: 'forecast open-meteo town place', when: server, render: () => <Rowed><WeatherService /></Rowed> },
      { id: 'mail', title: t('Email'), words: 'imap smtp inbox mail gmail icloud', render: () => <Rowed><MailService /></Rowed> },
      // The Android app only: the phone's own voice typing for the mic in search, which may send the sound to Google.
      { id: 'voice-search', title: t('Voice search'), words: 'voice mic microphone speak speech talk search google', when: phoneVoiceOffered, render: () => <Rowed><PhoneVoiceService /></Rowed> },
      { id: 'apple-watch', title: t('Apple Watch'), words: 'apple watch wrist grocery list meals steps next cooking remote iphone', when: watchCould, render: () => <Rowed><WatchService /></Rowed> },
      { id: 'cooking-lock-screen', title: t('Cooking on the Lock Screen'), words: 'live activity lock screen dynamic island smart stack cooking step timer iphone', when: watchCould, render: () => <Rowed><CookLockService /></Rowed> },
      // The iPhone app only: a plain copy of lists, meals, events and recipes for the Messages app, kept on the phone.
      { id: 'messages-cards', title: t('Messages cards'), words: 'messages imessage cards share send list recipe event dinner vote chat text iphone', when: shareCardsOffered, render: () => <Rowed><ShareCardsService /></Rowed> },
      { id: 'recalls', title: t('Recall alerts'), words: 'car vehicle recall nhtsa safety make model year vin', render: () => <Rowed><RecallAlertsService /></Rowed> },
      { id: 'lookups', under: t('Scanning'), title: t('Barcode and title lookups'), words: 'isbn book grocery film music game album dvd blu-ray vinyl scan open library food facts musicbrainz upcitemdb tmdb movie database show poster director key', render: () => <Rowed><BookLookupService /></Rowed> },
      { id: 'photos', under: t('Your own servers'), title: t('Photos from Immich'), words: 'immich pictures plans memories', render: () => <Rowed><PhotoLibraryService /></Rowed> },
      { id: 'media', title: t('Jellyfin or Emby'), words: 'media server films shows music jellyfin emby', render: () => <MediaServers /> },
      { id: 'bank', under: t('Money'), title: t('Bank accounts (SimpleFIN)'), words: 'bank account simplefin spending transactions read import card checking credit union token bridge', render: () => <Rowed><BankReadingService /></Rowed> },
    ],
  },
  // AI has a group of its own (owner, Dec 13, 2026), so it is easy to find and stays out of everything else. It was behind
  // "More" in Connections (Nov 25): many people want a space free of AI, so every part here is still off until turned on.
  {
    id: 'ai', label: t('AI'), icon: 'assistant', jump: false,
    hint: t('AI is optional. Life Is works fully without it. Each part is off until you turn it on, and says what it sends.'),
    sections: [
      { id: 'hide-ai', title: t('Hide AI'), words: 'hide ai optional off remove show hidden', render: () => <Rowed><div className="py-2"><HideAi /></div></Rowed> },
      { id: 'assistant', title: t('AI assistant'), words: 'ai llm ollama lm studio chatgpt claude gemini model ask question', render: () => <Rowed><AssistantService /></Rowed> },
      { id: 'ai-apps', title: t('Use Life Is from your AI app'), when: server, words: 'ai claude chatgpt connector connect app assistant mcp', render: () => <Rowed><ConnectorService /></Rowed> },
    ],
  },
  {
    id: 'tools', label: t('Your own tools'), icon: 'chore', jump: false,
    hint: t('For your own scripts and tools, like Home Assistant. Most homes never need these.'),
    sections: [
      { id: 'webhooks', title: t('Webhooks'), words: 'webhook webhooks home assistant automation script notify when changes hook api signed secret', render: () => <Rowed><WebhooksService /></Rowed> },
      { id: 'api-keys', title: t('API keys'), words: 'api key keys token bearer script scripts program developer read change automation curl home assistant hacs', when: server, render: () => <Rowed><ApiKeys /></Rowed> },
    ],
  },
  {
    id: 'account', label: onDevice() ? t('This device') : t('Account & sign-in'), icon: 'lock',
    sections: [
      { id: 'kept-here', title: t('Kept on this device'), words: 'phone device server connect host', when: onDevice, render: () => <KeptHere /> },
      { id: 'linked', title: t('Connected to your Life Is'), words: 'server disconnect host', when: () => Boolean(linkedServer()), render: () => <Linked /> },
      { id: 'idle', title: t('Signing out by itself'), words: 'idle timeout log out automatic', when: server, render: () => <SignedOut /> },
      { id: 'hide-now', title: t('Hide now'), words: 'hide cover screen blank panic privacy quick esc escape sign out', when: () => !isBrowserDemo, render: () => <HideNow /> },
      { id: 'password', title: t('Password'), words: 'change password', when: server, render: () => <PasswordForm /> },
      { id: 'security', title: t('Sign-in security'), words: 'two-step 2fa authenticator totp passkey recovery codes fingerprint face webauthn lock', when: server, render: () => <SignInSecurity /> },
      { id: 'single-sign-on', title: t('Single sign-on'), words: 'sso openid connect oidc authentik authelia pocket id keycloak provider link unlink', when: () => server() && !linkedServer(), render: ({ user }) => <SingleSignOn user={user} /> },
      { id: 'keys', title: t('Personal keys'), words: 'siri shortcuts voice key keys iphone api token bearer ask speak', render: () => <PersonalKeys /> },
      { id: 'sign-out', title: t('Sign out'), words: 'log out leave', when: server, render: ({ user, onLogout }) => <Titled title={t('Sign out')} hint={t('Signed in as {name}.', { name: user.username })}><button type="button" onClick={onLogout} className={quietButtonClass}>{t('Sign out')}</button></Titled> },
    ],
  },
  {
    id: 'data', label: t('Your data'), icon: 'data',
    sections: [
      { id: 'unlock', title: t('Unlocking Life Is'), words: 'trial pay price purchase buy free', when: onDevice, render: () => <Unlock /> },
      { id: 'trash', title: t('Trash'), words: 'trash deleted delete undo bring back restore recover removed bin bring back 30 days', render: () => <Trash /> },
      { id: 'last-copy', title: t('Your copy'), words: 'last copy made backup download how long ago lost phone remind digest', render: () => <CopyNotice hasBackup={onDevice()} /> },
      { id: 'backup', title: t('Backups'), words: 'backup restore export file passphrase drive icloud', when: onDevice, render: () => <DeviceBackup /> },
      { id: 'backup-copy', title: t('A second backup copy'), words: 'second copy off the computer webdav nextcloud second drive backup nightly passphrase offsite', when: (user) => server() && user.is_admin, render: () => <Plain><SecondCopy /></Plain> },
      { id: 'restore-backup', title: t('Put a backup file back'), words: 'restore backup file lifeis replace nextcloud second copy lost computer died recover passphrase', when: (user) => server() && user.is_admin, render: () => <Plain><RestoreBackup /></Plain> },
      { id: 'your-files', title: t('Import and export'), words: 'download everything export import bring in zip csv spreadsheet open files data stays with you portable pictures merge', render: () => <YourFiles hasBackup={onDevice()} /> },
      // Offered only on a Life Is you host, never in the phone app keeping data on the phone: the server has no such address there.
      { id: 'recipe-books', title: t('Recipes from your books'), words: 'epub book cookbook import ebook drm recipes bring in', when: server, render: () => <RecipeBooksSetting /> },
      { id: 'recipe-web', title: t('Recipes from a website'), words: 'import url link page photo ocr', render: () => <RecipesFromWeb /> },
      { id: 'homebox-in', title: t('Things from HomeBox'), words: 'homebox inventory csv import bring in things list other app', render: () => <Titled title={t('Things from HomeBox')} hint={t('Bring in a HomeBox export (a CSV file). You look it over first, and nothing is kept until you say so.')}><HomeboxIn onDone={() => {}} /></Titled> },
      { id: 'recipes-out', title: t('Download recipes'), words: 'export nextcloud cookbook zip', when: () => !inApp(), render: () => <RecipesOut /> },
    ],
  },
];

/** Parts that used to be in Connections, and the group each is in now, so an old link still lands on it. */
const MOVED = { assistant: 'ai', 'ai-apps': 'ai', webhooks: 'tools', 'api-keys': 'tools' };

// A group with this many sections or more gets a row of links to them at the top.
const JUMP_AT = 4;

function Titled({ icon, title, hint, children }) {
  return (
    <section className={cardClass}>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{icon && <><Icon of={icon} /> </>}{title}</h2>
      {hint && <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}
const THEME_KEY = 'lifeis.theme';
const LOOKS = [
  ['light', t('Light'), t('Cream paper, chocolate words.'), 'bg-paper text-life-800 ring-life-200'],
  ['dark', t('Dark'), t('Deep chocolate night, cream words.'), 'bg-night text-life-50 ring-life-700'],
  ['system', t('Same as this device'), t('Light by day, dark at night, whichever this device is using.'), 'bg-gradient-to-r from-paper from-50% to-night to-50% text-life-600 ring-life-400'],
];
/** Light, dark, or whatever this device is set to. Kept in this browser (or this app), and applied at once by /theme.js. */
function Look() {
  const read = () => { try { const c = window.localStorage.getItem(THEME_KEY); return c === 'light' || c === 'dark' ? c : 'system'; } catch { return 'system'; } };
  const [choice, setChoice] = useState(read);
  const pick = (c) => {
    setChoice(c);
    try { window.localStorage.setItem(THEME_KEY, c); } catch { /* the choice lasts until this page closes */ }
    if (window.lifeisApplyTheme) window.lifeisApplyTheme();
    else document.documentElement.classList.toggle('dark', c === 'dark' || (c === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches));
  };
  return (
    <Titled title={t('Look')} hint={t('Cream paper by day, a deep chocolate night after dark. Light or dark is kept on this device only.')}>
      <fieldset>
        <legend className="sr-only">{t('Look')}</legend>
        <div className="grid gap-2 sm:grid-cols-3" data-look-choices>
          {LOOKS.map(([key, label, about, swatch]) => (
            <label key={key} className={`flex min-h-[44px] cursor-pointer flex-col gap-1 rounded-2xl border p-3 text-sm ${choice === key ? 'border-life-600 bg-life-50 ring-2 ring-life-600/30 dark:border-life-300 dark:bg-life-700 dark:ring-life-300/30' : 'border-life-200 hover:bg-life-50 dark:border-life-700 dark:hover:bg-life-700'}`}>
              <span className="flex items-center gap-2 font-semibold text-life-800 dark:text-life-50">
                <input type="radio" name="look" value={key} checked={choice === key} onChange={() => pick(key)} aria-label={label} className="accent-life-600" />
                {label}
              </span>
              <span aria-hidden="true" className={`flex h-10 items-center justify-center gap-1 rounded-xl ring-1 ${swatch}`}>
                <Art slot="mark" className="h-6 w-6" /><Art slot="mark" className="h-8 w-8" />
              </span>
              <span className="text-xs text-gray-600 dark:text-life-200">{about}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <ThemePicker />
      <div className="mt-3" data-language>
        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-life-800 dark:text-life-50">{t('Language')}
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className={`${inputClass} min-h-[44px] !w-48 font-normal`}>
            {LANGUAGES.map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
          </select>
        </label>
        <p className="mt-1 text-xs text-gray-600 dark:text-life-200">{t('Spanish covers every screen. Russian and Turkish cover the menus and Groceries, and the rest stays in English.')}</p>
      </div>
      <TickerSwitch />
    </Titled>
  );
}

/** A setting that already says what it is (the outside services each carry their own heading). */
const Rowed = ({ children }) => <div className={`${cardClass} !px-3 !py-0 sm:!px-4`}>{children}</div>;
const Plain = ({ children }) => <div className={`${cardClass} space-y-6 [&>div]:py-0 [&_h3]:font-semibold [&_h3]:text-life-800 dark:[&_h3]:text-life-50`}>{children}</div>;

// The Life Is subreddit, for questions, ideas and bug reports (owner, Dec 14, 2026). The same address as the website's
// footer (docs/build-site.mjs). It opens in the browser: in the phone app, a link to another site leaves the app.
// Adults only: a kid or a helper is not sent off to Reddit.
const REDDIT = 'https://www.reddit.com/r/lifeisliving/';
function RedditLink({ small = false }) {
  return (
    <a href={REDDIT} target="_blank" rel="noopener noreferrer" data-reddit-link
      className={`flex min-h-[44px] items-center gap-2 rounded-lg text-life-700 underline hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-800 ${small ? 'px-3 py-2 text-sm' : 'px-1 py-2'}`}>
      <Icon of="link" />{t('Life Is on Reddit')}
    </a>
  );
}

// The privacy policy on the website. Both app stores ask for a way to it inside the app, so everyone sees it, kids too.
const POLICY = 'https://lifeis.living/privacy';
function PolicyLink({ small = false }) {
  return (
    <a href={POLICY} target="_blank" rel="noopener noreferrer" data-policy-link
      className={`flex min-h-[44px] items-center gap-2 rounded-lg text-life-700 underline hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-800 ${small ? 'px-3 py-2 text-sm' : 'px-1 py-2'}`}>
      <Icon of="link" />{t('Privacy policy')}
    </a>
  );
}

// A kid or a helper reaches only their own sign-in and look; the rest is for adults (the server holds the line, see server/src/kinds.ts).
const OWN_ONLY = ['your-name', 'look', 'idle', 'password', 'sign-out', 'trash'];
const visibleGroups = (user) => GROUPS
  .map((g) => ({ ...g, sections: g.sections.filter((s) => (!s.when || s.when(user)) && (!user?.kind || user.kind === 'adult' || OWN_ONLY.includes(s.id))) }))
  .filter((g) => g.sections.length);

export default function Settings({ user, onLogout, onLifeChanged }) {
  const { group: groupId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const groups = visibleGroups(user);
  const adult = !user?.kind || user.kind === 'adult';
  const ai = useAi();
  const group = groups.find((g) => g.id === groupId);
  const movedTo = groupId === 'connections' ? MOVED[location.hash.slice(1)] : undefined;
  useEffect(() => { if (movedTo) navigate(`/settings/${movedTo}${location.hash}`, { replace: true }); }, [movedTo, navigate, location.hash]);
  const [query, setQuery] = useState('');

  // A link straight to a section (/settings#unlock) finds the group it is in.
  const hash = location.hash.slice(1);
  const owner = hash && groups.find((g) => g.sections.some((s) => s.id === hash));
  useEffect(() => {
    if (!hash || !group) return undefined;
    // Again a little later: sections above it load their settings and grow, pushing it down.
    const go = () => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
    const timers = [setTimeout(go, 300), setTimeout(go, 1000)];
    return () => timers.forEach(clearTimeout);
  }, [hash, group]);

  if (owner && owner.id !== groupId) return <Navigate to={`/settings/${owner.id}#${hash}`} replace />;
  if (groupId && !group) return <Navigate to="/settings" replace />;

  const q = query.trim().toLowerCase();
  const matches = q
    ? groups.flatMap((g) => g.sections.filter((s) => `${s.title} ${s.words || ''} ${g.label}`.toLowerCase().includes(q)).map((s) => ({ group: g, section: s })))
    : null;
  const open = (g, s) => { setQuery(''); navigate(s ? `/settings/${g.id}#${s.id}` : `/settings/${g.id}`); };
  // On a phone, /settings is the list of groups and a group opens on its own page. On a wider screen the
  // menu is always there and /settings shows the first group.
  const shown = group || groups[0];

  // One search box, at the top of every Settings page. It looks only at the names of the parts and groups listed below
  // (and the plain words kept beside each part). Nothing is sent anywhere.
  const search = <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Find a setting, like password or weather')} aria-label={t('Find a setting')} className={inputClass} />;
  const results = matches && (
    <ul className="space-y-1" data-settings-results>
      {matches.length === 0 && <li className="px-3 py-2 text-sm text-gray-500 dark:text-life-300">{t('Nothing matches “{query}”.', { query })}</li>}
      {matches.map(({ group: g, section: s }) => (
        <li key={`${g.id}-${s.id}`}>
          <button type="button" onClick={() => open(g, s)} className="min-h-[44px] w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-life-50 dark:hover:bg-life-800">
            <span className="text-gray-800 dark:text-life-50">{s.title}</span>
            <span className="block text-xs text-gray-500 dark:text-life-300">{g.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Settings')}</h1>
        {!onDevice() && <p className="text-sm text-gray-600 dark:text-life-200">{rich(t('Signed in as {name}'), { name: <span className="font-medium">{user.username}</span> })}</p>}
      </div>

      {adult && onDevice() && !matches && <UnlockRow className={group ? 'max-md:hidden' : ''} />}

      <div className={`max-w-2xl ${group ? 'hidden md:block' : ''}`} data-settings-search>{search}</div>

      {results && <div className={`${cardClass} max-w-2xl`} data-settings-groups>{results}</div>}

      {!matches && <div className={`flex flex-wrap items-center gap-2 ${group ? 'max-md:hidden' : ''}`}>
        {/* One plain way to the AI settings (owner, Dec 10, 2026: they were too hidden). Not for kids or helpers. */}
        {adult && ai.canShow && groups.some((g) => g.sections.some((s) => s.id === 'assistant')) && <Link to="/settings/ai#assistant" className={`${actionClass} gap-1.5`} data-ai-link><Icon of="assistant" /> {t('AI settings')}</Link>}
        <Link to="/privacy-check" className={actionClass} data-privacy-link>{t('Privacy check-up: what could other people see?')}</Link>
      </div>}

      {/* Phone: the list of groups, until one is picked. */}
      {!group && !matches && (
        <div className={`${cardClass} space-y-3 md:hidden`} data-settings-groups>
          {(
            <ul className="divide-y divide-life-100 dark:divide-life-700">
              {groups.map((g) => (
                <li key={g.id}>
                  <Link to={`/settings/${g.id}`} className="flex items-center gap-3 px-1 py-3 text-gray-800 dark:text-life-50">
                    <Icon of={g.icon} size={22} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{g.label}</span>
                      <span className="block min-w-0 text-xs text-gray-500 [overflow-wrap:anywhere] dark:text-life-300">{g.sections.map((s) => s.title).join(', ')}</span>
                    </span>
                    <span className="text-gray-400" aria-hidden="true">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!group && !matches && <div className="md:hidden">{adult && <RedditLink />}<PolicyLink /></div>}

      <div className={`${matches ? 'hidden' : group ? 'grid' : 'hidden md:grid'} items-start gap-4 md:grid-cols-[13rem_1fr]`}>
        {/* Wider screens: the menu beside the settings, and the Reddit link under it. */}
        <div className="sticky top-24 hidden space-y-2 md:block">
        <nav aria-label={t('Settings')} className={`${cardClass} space-y-2 !p-2`}>
          {(
            <ul className="space-y-1">
              {groups.map((g) => (
                <li key={g.id}>
                  <Link to={`/settings/${g.id}`} aria-current={g.id === shown.id ? 'page' : undefined}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${g.id === shown.id ? 'bg-life-50 font-semibold text-life-800 dark:bg-life-700 dark:text-life-50' : 'text-gray-700 hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-800'}`}>
                    <Icon of={g.icon} />{g.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {adult && <RedditLink small />}
        <PolicyLink small />
        </div>

        <div className="min-w-0 max-w-2xl space-y-4" data-settings-group={shown.id}>
          <Link to="/settings" className="inline-flex min-h-11 items-center gap-1 text-sm text-life-600 hover:underline dark:text-life-200 md:hidden">{t('‹ All settings')}</Link>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-life-800 dark:text-life-50"><Icon of={shown.icon} size={20} /><span data-title-part>{shown.label}</span></h2>
          {shown.hint && <p className="text-sm text-gray-600 dark:text-life-100">{shown.hint}</p>}
          {shown.how && <HowThisWorks>{shown.how.map((words) => <p key={words}>{words}</p>)}</HowThisWorks>}
          {shown.jump !== false && shown.sections.length >= JUMP_AT && (
            <nav aria-label={t('On this page')} data-settings-jump className="flex flex-wrap gap-2">
              {shown.sections.map((s) => (
                <Link key={s.id} to={`/settings/${shown.id}#${s.id}`}
                  onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' })}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-life-200 px-3 text-sm text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800">
                  {s.title}
                </Link>
              ))}
            </nav>
          )}
          {shown.sections.map((s) => (
            <Fragment key={s.id}>
              {s.under && <h3 className="!mt-5 text-sm font-bold text-life-800 dark:text-life-300" data-settings-under>{t(s.under)}</h3>}
              <div id={s.id} className="scroll-mt-24">{s.render({ user, onLogout, onLifeChanged })}</div>
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function KeptHere() {
  return (
    <Titled title={t('Kept on this device')}>
      <p className="text-sm text-gray-600 dark:text-life-100">{t("Everything you write in Life Is stays on this device, locked with a key only this device holds. There is no account and no password: the device's own lock is what keeps it yours.")}</p>
      <p className="mt-2 text-sm text-gray-600 dark:text-life-100">{t('If you run Life Is on a computer of your own, this app can show that one instead. What is on this device stays here, untouched, and is not copied across.')}</p>
      <LeaveServer className={`${quietButtonClass} mt-3`}>{t('Connect to a Life Is I host')}</LeaveServer>
    </Titled>
  );
}

function Linked() {
  return (
    <Titled title={t('Connected to your Life Is')}>
      <p className="text-sm text-gray-600 dark:text-life-100">{rich(t('This app is showing the Life Is at {address}. Everything is kept there; this phone holds only that address and your sign-in.'), { address: <span className="break-all font-medium">{linkedServer()}</span> })}</p>
      <LeaveServer className={`${quietButtonClass} mt-3`}>{t('Disconnect this phone')}</LeaveServer>
    </Titled>
  );
}

function RecipesOut() {
  return (
    <Titled title={t('Your recipes, yours to take')} hint={t('Download every recipe as Nextcloud Cookbook folders (each one a recipe.json, with the original text beside it). Unzip them into the Recipes folder in your Nextcloud and the Cookbook app shows them.')}>
      <a href="/api/kitchen/recipes-export.zip" className={quietButtonClass}>{t('Download recipes')}</a>
    </Titled>
  );
}

/** SNAP tags on groceries: off until a person in charge turns them on, for the whole household (core/src/snap.ts). */
function SnapSetting() {
  const [snap, setSnap] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/shopping/snap').then(({ data }) => setSnap(data)).catch(() => setError(t("Couldn't load this. Try again in a moment."))); }, []);
  const turn = async (on) => {
    setError('');
    try { setSnap((await axios.put('/api/shopping/snap', { on })).data); } catch (err) { setError(errorMessage(err, t("Couldn't change this"))); }
  };
  return (
    <Titled title={t('SNAP / EBT')} hint={t('Adds a small SNAP tag to groceries that usually count. Off until you turn it on.')}>
      {snap && <OnOffBox name="snap-on" label={t('Show SNAP tags')} checked={snap.on} onChange={turn} disabled={!snap.can_change} why={t('Only a person in charge can change this.')} />}
      <p className="mt-2 text-xs text-gray-500 dark:text-life-300" data-snap-words>{t('It is one setting for the whole household.')} {sayIt(snap?.line)}</p>
      <HowThisWorks>
        <p>{t("Life Is goes by the USDA's general rules on food types. Food you make at home counts. Hot prepared food, alcohol, tobacco, vitamins and supplements, and things that are not food do not. When Life Is can't tell, it shows no tag.")}</p>
        <p className="mt-2">{t("Tap a grocery line, or open a pantry food, to say it counts or doesn't. Only that fix is kept.")}</p>
      </HowThisWorks>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </Titled>
  );
}

function TagsSetting() {
  return (
    <Titled icon="tag" title={t('Tags')} hint={t('One list of tags for your household, put on things, recipes, projects, plans, spending, titles, pets, upkeep and dates. Rename them, put one inside another, merge two, or delete one.')}>
      <Link to="/tags" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('See and change your tags →')}</Link>
    </Titled>
  );
}

function MailSetting() {
  return (
    <Titled icon="email" title={t('Mail')} hint={t('The mail Life Is has read for you, and your inbox when an email account is connected under Connections.')}>
      <Link to="/mail" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Open Mail →')}</Link>
    </Titled>
  );
}

function MediaServers() {
  return (
    <Rowed>
      <ServiceRow icon="show" title={t('Your Jellyfin or Emby')} line={t('Brings in the films, shows, music and books on a media server you name.')} anchors={['media']}>
        <p className="text-sm text-gray-600 dark:text-life-100">{t('Life Is only reads from that server, using the key you give it, and talks to nowhere else.')}</p>
        <Link to="/media/connections" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Your book and media servers, under Entertaining →')}</Link>
      </ServiceRow>
    </Rowed>
  );
}

/** Recipes from an epub book: off until a person in charge turns it on. Not shown at all in the phone app keeping data on the phone, or in the demo. */
function RecipeBooksSetting() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/kitchen/book-import').then(({ data }) => setS(data)).catch(() => {}); }, []);
  if (!s || !s.available) return null;
  const turn = async (on) => {
    setBusy(true); setError('');
    setS((was) => ({ ...was, on }));
    try { setS((await axios.put('/api/kitchen/book-import', { on })).data); } catch (err) { setS((was) => ({ ...was, on: !on })); setError(errorMessage(err, t("Couldn't change that"))); }
    setBusy(false);
  };
  return (
    <Titled icon="recipe" title={t('Recipes from your books')} hint={t('Off until you turn it on. Reads an epub book here and saves the recipes you choose.')}>
      <div data-book-import>
        <OnOffBox name="book-import" label={t('Turn on recipes from your books')} checked={s.on} disabled={!s.can_change || busy} why={t('Only a person in charge can change this.')} onChange={turn} />
        {s.on && <p className="text-sm text-gray-600 dark:text-life-100">{t('Find it under Recipes, Import a recipe, From an epub book.')}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <p className="mt-2 text-xs text-gray-500 dark:text-life-300">{t('Recipes from your books stay private to your household.')}</p>
        <HowThisWorks>
          <p>{sayIt(s.service.sends)} {t('Only books up to {mb} MB, and only books without DRM.', { mb: s.most_mb })}</p>
          <p>{t('Recipes are found by plain rules, with no AI: a part with ingredients, then steps. Pictures in the book are left out.')}</p>
          <p>{t('Adults can bring a book in. A person in charge turns this on or off. Kids and helpers cannot.')}</p>
        </HowThisWorks>
      </div>
    </Titled>
  );
}

function RecipesFromWeb() {
  return (
    <Titled icon="recipe" title={t('Recipes from a website')} hint={t('Nothing to turn on. Only when you paste an address under Recipes → "Import one", Life Is fetches that one page from that site, as a browser would; nothing about you or your recipes is sent. Reading a recipe off a photo happens on your own device and reaches nowhere.')} />
  );
}

/** On the device: what is free, where the trial of the rest stands, and unlocking it. */
function Unlock() {
  const [access, setAccess] = useState(null);
  useEffect(() => {
    const look = () => axios.get('/api/access').then(({ data }) => setAccess(data)).catch(() => {});
    look();
    window.addEventListener('lifeis-access', look);
    return () => window.removeEventListener('lifeis-access', look);
  }, []);
  if (!access) return null;
  const days = access.days_left;
  const free = access.recipes?.free ?? 25;
  return (
    <section className={cardClass} data-access={access.state}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{access.state === 'unlocked' ? t('Life Is is unlocked') : t('Unlocking Life Is')}</h2>
      {access.state === 'unlocked' ? (
        <>
          <p className="text-sm text-gray-600 dark:text-life-100">{t('Every part of Life Is is yours on this device, for good. Thank you.')}</p>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-600 dark:text-life-100">{t('Free for good: your first {free} recipes, the week, the grocery list, the pantry, the allergy check and backups.', { free })}</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-life-100">{t('The unlock adds more recipes, and the kitchen time savers: cooking mode, printing, plan 2 weeks, scanning, prices and preserving. It covers the rest of Life Is too.')}</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-life-100">{unlockTools()?.mode() === 'windows'
            ? t('One payment (made on your phone). No subscription, nothing to renew.')
            : t('One payment of {price}. No subscription, nothing to renew.', { price: access.price })}</p>
          {access.asks_first && <div className="mt-2"><TrialWords access={access} /></div>}
          <p className="mt-2 text-sm text-gray-600 dark:text-life-100">
            {access.state === 'unstarted' && !access.asks_first && t('You can try the time savers and the rest free for {days} days. The days start counting when you first add something to one. The trial does not lift the recipe limit.', { days: access.trial_days })}
            {access.state === 'trial' && plural(days, 'Your free trial has {n} day left.', 'Your free trial has {n} days left.')}
            {access.state === 'ended' && t('Your free trial has ended. Nothing you entered has been hidden or removed: it can all still be read and backed up, and can be changed again once unlocked.')}
          </p>
          <UnlockButtons price={access.price} trial={access.asks_first === true} />
        </>
      )}
    </section>
  );
}

/** On the device: everything as one locked file to keep somewhere else, and bringing such a file back. */
function DeviceBackup() {
  const [doing, setDoing] = useState(null); // 'save' | 'restore'
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const start = (what) => { setDoing(what); setPass(''); setAgain(''); setFile(null); setError(''); setSaid(''); };
  // "Make a backup", pressed in the line that says it has been a while.
  useEffect(() => {
    const open = () => { start('save'); document.getElementById('backup')?.scrollIntoView?.({ block: 'center' }); };
    window.addEventListener('lifeis-make-backup', open);
    return () => window.removeEventListener('lifeis-make-backup', open);
  }, []);

  const save = async (e) => {
    e.preventDefault();
    if (pass !== again) { setError(t("The two passphrases aren't the same")); return; }
    setBusy(true); setError('');
    try {
      const { data } = await axios.post('/api/device/backup', { passphrase: pass }, { responseType: 'arraybuffer' });
      const now = new Date(); // the day it is here, not in Greenwich
      const name = `life-is-backup-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.lifeis`;
      const { handOver } = await import('../device/handOver.js');
      await handOver(new Uint8Array(data), name);
      setDoing(null);
      setSaid(t('Made {name}. Keep it wherever you like; without the passphrase it is unreadable.', { name }));
      await noteCopyMade();
    } catch (err) { setError(errorMessage(err, t("Couldn't make the backup"))); }
    setBusy(false);
  };
  const restore = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = '';
      for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      await axios.post('/api/device/restore', { passphrase: pass, file: btoa(text) });
      await window.lifeisDevice?.saved?.();
      window.location.replace(import.meta.env.BASE_URL);
    } catch (err) { setError(errorMessage(err, t("Couldn't bring that backup back"))); setBusy(false); }
  };

  return (
    <section className={cardClass}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('A backup you hold')}</h2>
      <p className="text-sm text-gray-600 dark:text-life-100">{t("Life Is makes no copies of itself anywhere. If this device is lost, so is what it holds, unless you have made a backup: one file with everything in it, locked with a passphrase you choose. You can put the file anywhere, a cloud drive included; whoever stores it can't read it.")}</p>
      {said && <p className="mt-2 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50" role="status">{said}</p>}
      {doing === null && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => start('save')} className={buttonClass}>{t('Make a backup')}</button>
          <button type="button" onClick={() => start('restore')} className={quietButtonClass}>{t('Bring a backup back')}</button>
        </div>
      )}
      {doing === 'save' && (
        <form onSubmit={save} className="mt-3 space-y-3">
          <Field label={t('A passphrase for this backup')}><input type="password" required minLength={8} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} className={inputClass} /></Field>
          <Field label={t('The same passphrase again')}><input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputClass} /></Field>
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t("Write the passphrase down somewhere safe. Life Is doesn't keep it, and nobody, including whoever made Life Is, can open the backup without it.")}</p>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDoing(null)} className={quietButtonClass}>{t('Cancel')}</button><button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Locking it…') : t('Make the backup')}</button></div>
        </form>
      )}
      {doing === 'restore' && (
        <form onSubmit={restore} className="mt-3 space-y-3">
          <Field label={t('The backup file')}><input type="file" required onChange={(e) => setFile(e.target.files[0] ?? null)} className="block w-full text-sm" /></Field>
          <Field label={t('Its passphrase')}><input type="password" required autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} className={inputClass} /></Field>
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t("This replaces everything on this device with what the backup holds. What is here now, and isn't in the backup, will be gone.")}</p>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDoing(null)} className={quietButtonClass}>{t('Cancel')}</button><button type="submit" disabled={busy || !file} className={buttonClass}>{busy ? t('Bringing it back…') : t('Replace what is here')}</button></div>
        </form>
      )}
      <AutoBackup />
      <OlderData />
    </section>
  );
}

/** On the device, only when "Start fresh" left an older copy on this phone: switching to it, and why nothing is lost. */
function OlderData() {
  const old = oldData();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!old || old.count < 1) return null;
  const go = async () => {
    setBusy(true); setError('');
    try { await old.use(); } catch (err) { setError(errorMessage(err, t("Couldn't switch. Nothing was changed."))); setBusy(false); }
  };
  return (
    <div className="mt-4 border-t border-life-100 pt-3 dark:border-life-800" data-older-data>
      <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Older data on this phone')}</h3>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('When you started fresh, the older data stayed on this phone. You can switch back to it.')}</p>
      {!asking ? (
        <button type="button" onClick={() => setAsking(true)} className={`${quietButtonClass} mt-2`} data-use-old-data>{t('Use my old data again')}</button>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('This switches to the older data. What you added since starting fresh stays on this phone, and you can switch back to it the same way. The two are not combined.')}</p>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={go} className={buttonClass}>{busy ? t('Switching…') : t('Switch to the older data')}</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={quietButtonClass}>{t('Cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What Life Is calls the person. The sign-in name is not touched. Saved at once, and the front page shows it without signing out. */
function YourName() {
  const [saved, setSaved] = useState(null);
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => { axios.get('/api/account/name').then(({ data }) => { setSaved(data); setText(data.display_name); }).catch(() => {}); }, []);
  if (!saved) return null;
  const save = async (e) => {
    e.preventDefault();
    setMessage('');
    try {
      const { data } = await axios.put('/api/account/name', { display_name: text });
      setSaved(data); setText(data.display_name);
      setMessage(data.display_name ? t('Saved. Life Is calls you {name}.', { name: data.name }) : t('Saved. Life Is uses your sign-in name.'));
      window.dispatchEvent(new Event('lifeis:name-changed'));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <Titled title={t('Your name')} hint={t('What Life Is calls you. Your sign-in name stays the same.')}>
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <Field label={t('Name')}><input maxLength={40} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={saved.name === saved.display_name ? '' : saved.name} className={inputClass} /></Field>
        </div>
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </form>
      {message && <p role="status" className="mt-2 text-sm text-life-700 dark:text-life-100">{message}</p>}
    </Titled>
  );
}

function SignedOut() {
  const [data, setData] = useState(null);
  useEffect(() => { axios.get('/api/account').then(({ data: d }) => setData(d)).catch(() => {}); }, []);
  if (!data) return null;
  const save = async (e) => {
    const { data: d } = await axios.put('/api/account', { idle_minutes: Number(e.target.value) });
    setData(d);
    // The open page reads the new time at once, so the screen clears by it (see App.jsx).
    window.dispatchEvent(new Event('lifeis:idle-changed'));
  };
  return (
    <section className={cardClass}>
      <Field label={t('Sign out after this long without use')}>
        <select value={data.idle_minutes} onChange={save} className={`${inputClass} !w-auto`}>
          {data.idle_choices.map((m) => <option key={m} value={m}>{IDLE_TEXT[m] || t('{m} minutes', { m })}</option>)}
        </select>
      </Field>
      {data.idle_minutes > 0 && <p className="mt-2 text-sm text-gray-600 dark:text-life-100">{t('The screen clears at that time too, after a notice a minute before.')}</p>}
    </section>
  );
}

function HideNow() {
  const [on, setOn] = useState(hideNowOn);
  const change = (e) => { setHideNowOn(e.target.checked); setOn(e.target.checked); };
  const alone = onDevice();
  return (
    <Titled title={t('Hide now')} hint={t('A Hide button in the top bar that covers the screen at once. Kept on this device only.')}>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={on} onChange={change} className="h-5 w-5 accent-life-600" data-hide-now-setting /> {t('Show the Hide button')}
      </label>
      <p className="mt-1 text-sm text-gray-700 dark:text-life-100" data-hide-now-says>
        {alone ? t('Hide only covers the screen. Anyone with this phone can uncover it with one tap.') : t('Hide covers the screen and signs you out, here and in every other tab.')}
      </p>
      <HowThisWorks>
        <p>{alone ? t('Life Is stays covered if you close it and open it again. Anything you had typed and not saved is lost.') : t('You sign in again to get back. If Life Is can’t be reached, the screen stays covered, even after a reload, and Life Is tries again to sign you out.')}</p>
        {!alone && <p>{t('A cooking timer keeps counting. Sign in again to see it.')}</p>}
        <p>{t('Pressing Esc three times in a row, quickly, hides too. A box that is open still closes on the first Esc.')}</p>
        <p>{t('Hide does not clear the tab’s picture, the web address, your browser’s history, downloads or notifications.')}</p>
      </HowThisWorks>
    </Titled>
  );
}

function PasswordForm() {
  const [form, setForm] = useState({ current_password: '', new_password: '' });
  const [message, setMessage] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/auth/change-password', form);
      setForm({ current_password: '', new_password: '' });
      setMessage(t('Changed. Other devices are signed out.'));
    } catch (err) {
      setMessage(errorMessage(err, t("Couldn't change it")));
    }
  };
  return (
    <form onSubmit={submit} className={`${cardClass} space-y-3`}>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Password')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Current password')}><input type="password" autoComplete="current-password" required value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} className={inputClass} /></Field>
        <Field label={t('New password (12 or more)')}><input type="password" autoComplete="new-password" required minLength={12} value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} className={inputClass} /></Field>
      </div>
      {message && <p className="text-sm text-gray-700 dark:text-life-100">{message}</p>}
      <button type="submit" className={buttonClass}>{t('Change password')}</button>
    </form>
  );
}

function AddPerson() {
  const [form, setForm] = useState({ username: '', password: '' });
  const [message, setMessage] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/users', form);
      setMessage(t('{name} can sign in now, with a kitchen of their own.', { name: form.username }));
      setForm({ username: '', password: '' });
    } catch (err) {
      setMessage(errorMessage(err, t("Couldn't add them")));
    }
  };
  return (
    <form onSubmit={submit} className={`${cardClass} space-y-3`}>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Someone else in the house')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Username')}><input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={inputClass} /></Field>
        <Field label={t('Their password (12 or more)')}><input type="password" autoComplete="new-password" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} /></Field>
      </div>
      {message && <p className="text-sm text-gray-700 dark:text-life-100">{message}</p>}
      <button type="submit" className={buttonClass}>{t('Add them')}</button>
    </form>
  );
}

/**
 * A link the calendar app on a phone can follow, so Life Is's calendar shows there too. Off until made.
 * It only shows: nothing can be changed through it.
 */
function CalendarLink() {
  const [link, setLink] = useState(null);
  const [kinds, setKinds] = useState([]);
  const [error, setError] = useState('');
  const addressField = useRef(null);
  const took = (data) => { setLink(data); setKinds(data.kinds); setError(''); };
  useEffect(() => { axios.get('/api/calendar/link').then(({ data }) => took(data)).catch(() => {}); }, []);
  if (!link) return null;
  const ask = async (send) => { try { took((await send()).data); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); } };
  const tick = (key, on) => {
    const next = on ? [...kinds, key] : kinds.filter((k) => k !== key);
    setKinds(next);
    // Once the link exists, a tick is saved straight away; before that it waits for "Make a link".
    if (link.on && next.length > 0) ask(() => axios.put('/api/calendar/link', { kinds: next }));
  };
  const address = link.token ? `${serverOrigin()}/cal/${link.token}.ics` : '';
  const onThisComputerOnly = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(serverOrigin()).hostname);
  return (
    <section className={cardClass}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Your calendar on your phone')}</h2>
      <p className="mb-3 text-sm text-gray-600 dark:text-life-100">
        {t("Shows Life Is's calendar inside the calendar app you already use (Apple Calendar, and any other that can follow a link).")}{' '}
        {t('It only shows: nothing can be changed through it. Off until you make a link.')}
      </p>
      <fieldset className="mb-3">
        <legend className="mb-1 text-sm font-medium text-gray-800 dark:text-life-50">{t('What it shows')}</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {link.choices.map((choice) => (
            <label key={choice.key} className="min-h-11 flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
              <input type="checkbox" checked={kinds.includes(choice.key)} onChange={(e) => tick(choice.key, e.target.checked)} />
              {t(choice.label)}
            </label>
          ))}
        </div>
        {kinds.length === 0 && <p className="mt-1 text-xs text-red-600">{t('Check at least one.')}</p>}
      </fieldset>
      {!link.on ? (
        <button type="button" disabled={kinds.length === 0} onClick={() => ask(() => axios.put('/api/calendar/link', { kinds }))} className={buttonClass}>{t('Make a link')}</button>
      ) : (
        <div className="space-y-3">
          <Field label={t('Your link')}>
            <input ref={addressField} readOnly value={address} onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-xs`} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <a href={address.replace(/^https?:/, 'webcal:')} className={buttonClass}>{t("Add to this device's calendar")}</a>
            <CopyButton text={address} what={t('the calendar link')} label={t('Copy the link')} selectRef={addressField} />
          </div>
          {onThisComputerOnly && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              {t("You're on the computer Life Is runs on, so this link only works here. Open Life Is on your phone, at the address you use there, and add it from this same page.")}
            </p>
          )}
          <ul className="list-disc space-y-1 pl-5 text-xs text-gray-600 dark:text-life-200">
            <li>{t("Anyone who has this link can read what's checked above, without a password. Treat it like a key, and don't post it anywhere.")}</li>
            <li>{t('It reaches from {days} days back to a year ahead, and a calendar app looks again about once an hour, so a change takes a little while to show.', { days: link.days_back })}</li>
            <li>{t("A calendar app on your own phone or computer fetches it straight from your Life Is. An online calendar (Google Calendar, Outlook on the web) fetches it from that company's computers, so they would see what's in it.")}</li>
            <li>{link.read_at ? t('Last fetched {when}.', { when: new Date(link.read_at).toLocaleString(dateLocale()) }) : t('Nothing has fetched it yet.')}</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { if (window.confirm(t('Make a new link? The old one stops working, and each calendar that follows it has to be given the new one.'))) ask(() => axios.post('/api/calendar/link/renew')); }} className={quietButtonClass}>{t('Make a new link')}</button>
            <button type="button" onClick={() => { if (window.confirm(t('Turn the link off? Calendars following it stop getting anything.'))) ask(() => axios.delete('/api/calendar/link')); }} className={quietButtonClass}>{t('Turn it off')}</button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}

/** Everything that reaches outside this computer, in one place. Each is off until turned on, and says what it sends. */

const placeLabel = (p) => [p.name, p.region, p.country].filter(Boolean).join(', ');

function WeatherService() {
  const [w, setW] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [units, setUnits] = useState('f');
  const [message, setMessage] = useState('');
  const [opening, setOpening] = useState(false);   // the box is checked but no place is saved yet
  useEffect(() => { axios.get('/api/weather').then(({ data }) => { setW(data); if (data.saved) setUnits(data.saved.units); }).catch(() => {}); }, []);
  if (!w) return null;
  const search = async (e) => {
    e.preventDefault();
    setMessage('');
    try {
      const { data } = await axios.get('/api/weather/places', { params: { q } });
      setFound(data);
      if (data.length === 0) setMessage(t('No place by that name was found.'));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't look that up"))); }
  };
  const turnOn = async (place, withUnits = units) => {
    try {
      const { data } = await axios.put('/api/weather', { name: place.region !== undefined ? placeLabel(place) : place.name, latitude: place.latitude, longitude: place.longitude, units: withUnits });
      setW(data); setFound(null); setQ(''); setMessage(''); setOpening(false);
    } catch (err) { setMessage(errorMessage(err, t("Couldn't turn it on"))); }
  };
  const call = async (send) => { setMessage(''); try { setW((await send()).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't change that"))); } };
  const check = (on) => {
    if (on) { if (w.saved) call(() => axios.post('/api/weather/resume')); else setOpening(true); return; }
    setOpening(false); setFound(null);
    if (w.place) call(() => axios.post('/api/weather/pause'));
  };
  const forget = async () => { await call(() => axios.delete('/api/weather')); setOpening(false); };
  const changeUnits = (e) => { setUnits(e.target.value); if (w.place) turnOn(w.place, e.target.value); };
  const on = Boolean(w.place);
  return (
    <ServiceRow icon="weather" title={t('Weather')} line={t('Shows the forecast for your town on the front page.')} on={on} anchors={['weather']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t('From {service}, a free weather service.'), { service: <a href={w.service.site} target="_blank" rel="noreferrer" className="underline">{w.service.name}</a> })} <span className="font-medium">{t("What it's sent:")}</span> {sayIt(w.service.sends)}
      </p>
      {!w.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so the weather can't be turned on.")}</p> : (
        <div className="mt-2 space-y-2">
          <OnOffBox name="weather-on" label={t('Turn on weather')} checked={on || opening} onChange={check} />
          {!on && !opening && w.saved && (
            <p className="text-sm text-gray-700 dark:text-life-100">{rich(t('Kept for later: {name}.'), { name: <span className="font-medium">{w.saved.name}</span> })} <ForgetIt ask={t('Forget {name}? The place and the last forecast are removed.', { name: w.saved.name })} onForget={forget} /></p>
          )}
          {(on || opening) && (
            <>
              {w.place && <p className="text-sm text-gray-800 dark:text-life-50">{rich(t('Showing {name}'), { name: <span className="font-medium">{w.place.name}</span> })}</p>}
              <form onSubmit={search} className="flex flex-wrap items-end gap-2">
                <Field label={w.place ? t('Change the place') : t('Your town, to turn it on')}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('e.g. Springfield')} minLength={2} required className={inputClass} /></Field>
                <Field label={t('Degrees')}>
                  <select value={units} onChange={changeUnits} className={`${inputClass} !w-auto`}><option value="f">{t('Fahrenheit')}</option><option value="c">{t('Celsius')}</option></select>
                </Field>
                <button type="submit" className={quietButtonClass}>{t('Look it up')}</button>
              </form>
              {found && found.length > 0 && (
                <ul className="space-y-1">
                  {found.map((p) => (
                    <li key={`${p.latitude},${p.longitude}`}>
                      <button type="button" onClick={() => turnOn(p)} className="min-h-[44px] w-full rounded-lg px-2 py-1 text-left text-sm text-gray-800 hover:bg-life-50 dark:text-life-50 dark:hover:bg-life-700">{placeLabel(p)}</button>
                    </li>
                  ))}
                </ul>
              )}
              {opening && !on && <p className="text-xs text-gray-500 dark:text-life-300">{t('It turns on once you choose a place. Nothing is sent before that, except the words you look up.')}</p>}
            </>
          )}
          {message && <p className="text-sm text-gray-700 dark:text-life-100">{message}</p>}
        </div>
      )}
    </ServiceRow>
  );
}

// Where the well-known providers keep their servers, so most people only type an address and a password.
const MAIL_PROVIDERS = [
  { match: /@(gmail|googlemail)\.com$/, imap_host: 'imap.gmail.com', imap_port: 993, smtp_host: 'smtp.gmail.com', smtp_port: 465,
    hint: t('Gmail needs an "app password": in your Google account, turn on 2-step verification, then make an app password and use it here instead of your everyday one.') },
  { match: /@(icloud|me|mac)\.com$/, imap_host: 'imap.mail.me.com', imap_port: 993, smtp_host: 'smtp.mail.me.com', smtp_port: 587,
    hint: t('iCloud needs an "app-specific password", made at account.apple.com under Sign-In and Security.') },
  { match: /@(yahoo|ymail)\.[a-z.]+$/, imap_host: 'imap.mail.yahoo.com', imap_port: 993, smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465,
    hint: t("Yahoo needs an \"app password\", made in your account's security settings.") },
  { match: /@(fastmail\.[a-z]+|sent\.com)$/, imap_host: 'imap.fastmail.com', imap_port: 993, smtp_host: 'smtp.fastmail.com', smtp_port: 465,
    hint: t('Fastmail needs an "app password" (Settings, Privacy & Security, Integrations), with access to mail.') },
  { match: /@(outlook|hotmail|live|msn)\.[a-z.]+$/, imap_host: 'outlook.office365.com', imap_port: 993, smtp_host: 'smtp-mail.outlook.com', smtp_port: 587,
    hint: t("Microsoft has been switching off password sign-in for mail programs. If this is refused, Outlook can't be connected here yet.") },
  { match: /@(proton\.me|protonmail\.com|pm\.me)$/, imap_host: '127.0.0.1', imap_port: 1143, smtp_host: '127.0.0.1', smtp_port: 1025, local: true,
    hint: t('Proton Mail only works through its Bridge app, running on the same computer as Life Is. Use the server names, ports and password Bridge shows.') },
];
const EMPTY_ACCOUNT = { address: '', name: '', password: '', username: '', imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 465, local: false };

function MailService() {
  const [setup, setSetup] = useState(null);
  const [form, setForm] = useState(null);       // null: not adding
  const [details, setDetails] = useState(false);
  const [opening, setOpening] = useState(false);   // the box is checked and no account is kept yet
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [paused, setPaused] = usePaused('mail');
  const load = () => axios.get('/api/mail').then(({ data }) => setSetup(data)).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!setup || paused === null) return null;
  const provider = form ? MAIL_PROVIDERS.find((p) => p.match.test(form.address.trim().toLowerCase())) : null;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  // Typing the address fills in where its servers are, until the person changes them by hand.
  const setAddress = (e) => {
    const address = e.target.value;
    const known = MAIL_PROVIDERS.find((p) => p.match.test(address.trim().toLowerCase()));
    const domain = address.includes('@') ? address.trim().toLowerCase().split('@')[1] : '';
    const guess = known || (domain ? { imap_host: `imap.${domain}`, imap_port: 993, smtp_host: `smtp.${domain}`, smtp_port: 465 } : {});
    setForm(details ? { ...form, address } : { ...form, address, imap_host: guess.imap_host || '', imap_port: guess.imap_port || 993, smtp_host: guess.smtp_host || '', smtp_port: guess.smtp_port || 465, local: Boolean(guess.local) });
  };
  const add = async (e) => {
    e.preventDefault();
    setBusy(true); setMessage('');
    try {
      await axios.post('/api/mail/accounts', { ...form, name: form.name || null, username: form.username || null, imap_port: Number(form.imap_port), smtp_port: Number(form.smtp_port) });
      setForm(null); setDetails(false); setOpening(false); await load();
    } catch (err) { setMessage(errorMessage(err, t("Couldn't add it"))); }
    setBusy(false);
  };
  const remove = async (id) => { await axios.delete(`/api/mail/accounts/${id}`).catch(() => {}); load(); };
  const has = setup.accounts.length > 0;
  const on = has && !paused;
  // Checking brings back kept accounts at once; with none kept, the sign-in form opens and it counts as on once an account is added.
  const check = async (wanted) => {
    setMessage('');
    if (wanted) { if (has) await setPaused(false); else { setForm(EMPTY_ACCOUNT); setOpening(true); } return; }
    setForm(null); setDetails(false); setOpening(false);
    if (has) await setPaused(true);
  };
  const forget = async () => {
    for (const a of setup.accounts) await axios.delete(`/api/mail/accounts/${a.id}`).catch(() => {});
    await setPaused(false); load();
  };
  return (
    <ServiceRow icon="email" title={t('Email')} line={t('Reads and answers your inbox, with any provider that lets mail programs in.')} on={on} anchors={['mail']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('Works with any provider that lets mail programs in (IMAP and SMTP).')} <span className="font-medium">{t('What it does:')}</span> {sayIt(setup.service.sends)}</p>
      {!setup.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so email can't be turned on.")}</p> : (
        <div className="mt-2 space-y-2">
          <OnOffBox name="mail-on" label={t('Turn on email')} checked={on || opening} onChange={check} />
          {has && paused && <p className="text-sm text-gray-700 dark:text-life-100">{t('Kept for later: {name}.', { name: setup.accounts.map((a) => a.address).join(', ') })} <ForgetIt ask={t('Forget these email accounts? Their locked passwords are removed too.')} onForget={forget} /></p>}
          {(on || opening) && setup.accounts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
              <span className="mr-auto"><span className="font-medium">{a.address}</span> <span className="text-xs text-gray-500 dark:text-life-300">{a.imap_host}</span></span>
              <button type="button" onClick={() => remove(a.id)} className={quietButtonClass}>{t('Remove and forget its password')}</button>
            </div>
          ))}
          {!(on || opening) ? null : !form ? <button type="button" onClick={() => { setForm(EMPTY_ACCOUNT); setMessage(''); }} className={quietButtonClass}>{t('+ Add an email account')}</button> : (
            <form onSubmit={add} className="space-y-3 rounded-lg bg-life-50/60 p-3 dark:bg-life-800">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('Email address *')}><input required type="email" autoComplete="off" value={form.address} onChange={setAddress} className={inputClass} /></Field>
                <Field label={t('Password, or app password *')}><input required type="password" autoComplete="new-password" value={form.password} onChange={set('password')} className={inputClass} /></Field>
                <Field label={t('Your name, as replies should show it')}><input value={form.name} onChange={set('name')} className={inputClass} /></Field>
              </div>
              {provider && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{provider.hint}</p>}
              <button type="button" onClick={() => setDetails(!details)} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{details ? t('Hide the server details') : t('Show the server details')}{form.imap_host ? ` (${form.imap_host})` : ''}</button>
              {details && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-3"><Field label={t('Incoming server (IMAP)')}><input required value={form.imap_host} onChange={set('imap_host')} placeholder="imap.example.com" className={inputClass} /></Field></div>
                  <Field label={t('Port')}><input required type="number" min="1" max="65535" value={form.imap_port} onChange={set('imap_port')} className={inputClass} /></Field>
                  <div className="sm:col-span-3"><Field label={t('Outgoing server (SMTP)')}><input required value={form.smtp_host} onChange={set('smtp_host')} placeholder="smtp.example.com" className={inputClass} /></Field></div>
                  <Field label={t('Port')}><input required type="number" min="1" max="65535" value={form.smtp_port} onChange={set('smtp_port')} className={inputClass} /></Field>
                  <div className="sm:col-span-4"><Field label={t("Username, if it isn't the address")}><input autoComplete="off" value={form.username} onChange={set('username')} className={inputClass} /></Field></div>
                  <label className="min-h-11 flex cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50 sm:col-span-4">
                    <input type="checkbox" checked={form.local} onChange={set('local')} className="mt-0.5 accent-life-600" />
                    <span>{t('On my own computer or network')} <span className="block text-xs text-gray-500 dark:text-life-300">{t("Only for a mail server at home (or Proton Bridge). Everywhere else the line is always encrypted and the server's identity checked.")}</span></span>
                  </label>
                </div>
              )}
              {message && <p className="text-sm text-red-600">{message}</p>}
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => { setForm(null); setDetails(false); setOpening(false); }} className={quietButtonClass}>{t('Not now')}</button>
                <button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Signing in to check…') : t('Sign in and add')}</button>
              </div>
              <p className="text-xs text-gray-500 dark:text-life-300">{t('The account is only saved if signing in works. The password is stored locked, on this computer.')}</p>
            </form>
          )}
        </div>
      )}
    </ServiceRow>
  );
}

const SHOW_WORDS = { busy: t('busy only'), titles: t('with what each thing is called') };

/** Calendars kept somewhere else, shown on Life Is's own by following their link. Busy only unless asked for more. */
function OtherCalendarsService() {
  const [o, setO] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [paused, setPaused] = usePaused('calendars');
  useEffect(() => { axios.get('/api/calendar/others').then(({ data }) => setO(data)).catch(() => {}); }, []);
  if (!o || paused === null) return null;
  const ask = async (send) => { setMessage(''); try { setO((await send()).data); return true; } catch (err) { setMessage(errorMessage(err, t("Couldn't do that"))); return false; } };
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    // The time zone of this device goes with it, so the calendar's times are said on your clock.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (await ask(() => axios.post('/api/calendar/others', { ...form, zone }))) setForm(null);
    setBusy(false);
  };
  const has = o.calendars.length > 0;
  const on = has && !paused;
  // Checking brings back kept links at once; with none kept, the form opens and it is on once a calendar is followed.
  const check = async (wanted) => {
    setMessage('');
    if (wanted) { if (has) await setPaused(false); else setForm({ name: '', url: '', show: 'busy' }); return; }
    setForm(null);
    if (has) await setPaused(true);
  };
  const forget = async () => {
    for (const c of o.calendars) await axios.delete(`/api/calendar/others/${c.id}`).catch(() => {});
    await setPaused(false);
    await ask(() => axios.get('/api/calendar/others'));
  };
  return (
    <div className="py-3" id="other-calendars">
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 font-medium text-gray-800 dark:text-life-50"><Icon of="date" /> {t('Other calendars, on yours')}</h3>
        <span className={`rounded px-1.5 text-[11px] ${on ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`}>{on ? t('On') : t('Off')}</span>
      </div>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {t('Shows a work calendar, or any calendar that has a link, beside your own.')} <span className="font-medium">{t('What it does:')}</span> {sayIt(o.service.sends)}
      </p>
      {!o.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : (
        <div className="mt-2 space-y-2">
          <OnOffBox name="calendars-on" label={t('Turn on other calendars')} checked={on || Boolean(form)} onChange={check} />
          {has && paused && <p className="text-sm text-gray-700 dark:text-life-100">{t('Kept for later: {name}.', { name: o.calendars.map((c) => c.name).join(', ') })} <ForgetIt ask={t('Forget these calendars? What was read from them, and their links, are removed.')} onForget={forget} /></p>}
          {(on || form) && o.calendars.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
              <span className="mr-auto">
                <span className="font-medium">{c.name}</span> <span className="text-xs text-gray-500 dark:text-life-300">{SHOW_WORDS[c.show]} · {t('{n} in view', { n: c.events })}{c.fetched_at ? ` · ${t('read {when}', { when: new Date(c.fetched_at).toLocaleString(dateLocale()) })}` : ''}</span>
                {c.problem && <span className="block text-xs text-red-600">{sayIt(c.problem)}</span>}
              </span>
              <button type="button" onClick={() => ask(() => axios.put(`/api/calendar/others/${c.id}`, { name: c.name, show: c.show === 'busy' ? 'titles' : 'busy' }))} className={quietButtonClass}>{c.show === 'busy' ? t('Show what things are called') : t('Busy only')}</button>
              <button type="button" onClick={() => ask(() => axios.post(`/api/calendar/others/${c.id}/refresh`))} className={quietButtonClass}>{t('Read again')}</button>
              <button type="button" onClick={() => { if (window.confirm(t('Stop following {name}? What was read from it, and its link, are forgotten.', { name: c.name }))) ask(() => axios.delete(`/api/calendar/others/${c.id}`)); }} className={quietButtonClass}>{t('Stop and forget')}</button>
            </div>
          ))}
          {!(on || form) ? null : !form ? <button type="button" onClick={() => { setForm({ name: '', url: '', show: 'busy' }); setMessage(''); }} className={quietButtonClass}>{t('+ Follow a calendar')}</button> : (
            <form onSubmit={add} className="space-y-3 rounded-lg bg-life-50/60 p-3 dark:bg-life-800">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('What to call it *')}><input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('Work')} className={inputClass} /></Field>
                <Field label={t('Its link *')}><input required type="password" autoComplete="off" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={t('https://… or webcal://…')} className={inputClass} /></Field>
              </div>
              <fieldset className="space-y-1 text-sm text-gray-800 dark:text-life-50">
                <legend className="mb-1 font-medium">{t('How much to show')}</legend>
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" name="follow-show" checked={form.show === 'busy'} onChange={() => setForm({ ...form, show: 'busy' })} className="mt-1 accent-life-600" />
                  <span>{t('Busy only')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Just the times, under the name above. What each thing is called, where it is and its notes are never kept.')}</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" name="follow-show" checked={form.show === 'titles'} onChange={() => setForm({ ...form, show: 'titles' })} className="mt-1 accent-life-600" />
                  <span>{t('What each thing is called')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('The times and the titles. Places and notes are still never kept.')}</span></span>
                </label>
              </fieldset>
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => setForm(null)} className={quietButtonClass}>{t('Not now')}</button>
                <button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Reading it…') : t('Read it and follow')}</button>
              </div>
              <p className="text-xs text-gray-500 dark:text-life-300">{t("It's only saved if the link answers with a calendar. The link is stored locked and isn't shown again.")}</p>
            </form>
          )}
          {message && <p className="text-sm text-red-600">{message}</p>}
        </div>
      )}
    </div>
  );
}

function BookLookupService() {
  const [l, setL] = useState(null);
  useEffect(() => { axios.get('/api/lookups').then(({ data }) => setL(data)).catch(() => {}); }, []);
  if (!l) return null;
  const turn = async (books) => { const { data } = await axios.put('/api/lookups', { books }); setL(data); };
  const turnGroceries = async (groceries) => { const { data } = await axios.put('/api/lookups', { groceries }); setL(data); };
  const turnTitles = async (titles) => { const { data } = await axios.put('/api/lookups', { titles }); setL(data); };
  return (
    <>
    <ServiceRow icon="cart" title={t('Grocery lookups')} line={t("Fills in a product's name when you scan a package it hasn't seen.")} on={l.groceries} anchors={['lookups', 'lookups-groceries']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t("Scan a package Life Is hasn't seen and its name is filled in for you to check, from {service}."), { service: <a href={l.grocery_service.site} target="_blank" rel="noreferrer" className="underline">{l.grocery_service.name}</a> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> {sayIt(l.grocery_service.sends)} {t('Scanning works without it; you just type the name yourself the first time.')}
      </p>
      {!l.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p>
        : <OnOffBox name="lookup-groceries" label={t('Turn on grocery lookups')} checked={l.groceries} onChange={turnGroceries} />}
    </ServiceRow>
    <ServiceRow icon="book" title={t('Book lookups')} line={t("Fills in a book's title and author when you scan a new book.")} on={l.books} anchors={['lookups', 'lookups-books']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t("Scan a book you don't have yet and its title and author are filled in for you to check, from {service}."), { service: <a href={l.service.site} target="_blank" rel="noreferrer" className="underline">{l.service.name}</a> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> {sayIt(l.service.sends)}
      </p>
      {!l.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p>
        : <OnOffBox name="lookup-books" label={t('Turn on book lookups')} checked={l.books} onChange={turn} />}
    </ServiceRow>
    <ServiceRow icon="film" title={t('Film, music and game lookups')} line={t('Fills in a title when you scan a DVD, record or game.')} on={l.titles} anchors={['lookups', 'lookups-titles']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t("Scan a DVD, record or game you don't have yet and its title, and what it's on, are filled in for you to check, from {services}."), { services: <>{l.title_services.sites.map((s, i) => <span key={s.name}>{i > 0 && ` ${t('and')} `}<a href={s.site} target="_blank" rel="noreferrer" className="underline">{s.name}</a></span>)}</> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> {sayIt(l.title_services.sends)}
      </p>
      {!l.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p>
        : <OnOffBox name="lookup-titles" label={t('Turn on film, music and game lookups')} checked={l.titles} onChange={turnTitles} />}
    </ServiceRow>
    {!onDevice() && <FilmLookupService l={l} setL={setL} />}
    </>
  );
}

// TMDB's terms restrict apps people pay for, so film lookups are offered only on a Life Is the person hosts
// themselves: in a browser, or in the phone app signed in to it. Never in the phone app keeping everything on the phone.
/** TMDB, for the details and poster of a film or show: it needs a key of your own, kept locked, and asks for a notice. */
function FilmLookupService({ l, setL }) {
  const s = l.film_service;
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', bad: false });
  const [asking, setAsking] = useState(false);   // the box is checked and the key is being typed
  if (!s) return null;
  const send = async (body, done) => {
    setBusy(true); setMessage({ text: '', bad: false });
    try { const { data } = await axios.put('/api/lookups', body); setL(data); setKey(''); if (done) setMessage({ text: done, bad: false }); } catch (err) { setMessage({ text: errorMessage(err, t("Couldn't change that")), bad: true }); }
    setBusy(false);
  };
  // A key already kept switches it on at once; otherwise the key is asked for, and it is on once saved.
  const check = (on) => {
    if (!on) { setAsking(false); if (l.films) send({ films: false }); return; }
    if (l.film_key) send({ films: true }); else setAsking(true);
  };
  const test = async () => {
    setBusy(true); setMessage({ text: '', bad: false });
    try { await axios.post('/api/lookups/films/test'); setMessage({ text: t('TMDB accepted the key.'), bad: false }); } catch (err) { setMessage({ text: errorMessage(err, t("Couldn't test it")), bad: true }); }
    setBusy(false);
  };
  return (
    <ServiceRow icon="media" title={sayIt(s.name)} line={t("Adds a film or show's details and poster. Needs a key of your own.")} on={l.films} anchors={['lookups', 'lookups-films']} data-tmdb>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t('In a film or show\'s form, "Look it up" by title fills in its year, director or creator, length, genres, summary and poster, from {movies}.'), { movies: <a href={s.site} target="_blank" rel="noreferrer" className="underline">{t('The Movie Database (TMDB)')}</a> })}{' '}
        {rich(t('It needs a key of your own, which TMDB gives free to one person for their own use: {get} (the long "API Read Access Token" is the one to paste, though the shorter API key works too).'), { get: <a href={s.keys} target="_blank" rel="noreferrer" className="underline">{t("get one under your TMDB account's API settings")}</a> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> {sayIt(s.sends)}
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('Your key is kept locked on this computer and is never shown again, to you or to the page.')}</p>
      {!l.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : (
        <div className="mt-2 space-y-2">
          <OnOffBox name="lookup-films" label={t('Turn on TMDB film lookups')} checked={l.films || asking} onChange={check} />
          {!l.films && !asking && l.film_key && <p className="text-sm text-gray-700 dark:text-life-100">{t('Your key is kept for later.')} <ForgetIt ask={t('Forget the TMDB key? Film lookups stay off until you give a new one.')} onForget={() => send({ forget_films_key: true }, t('The key is forgotten.'))} /></p>}
          {(l.films || asking) && (
            <>
              <Field label={l.film_key ? t('TMDB key (one is saved; type a new one to replace it)') : t('TMDB key')}>
                <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={inputClass} />
              </Field>
              <div className="flex flex-wrap gap-2">
                {l.films
                  ? <>
                    {key.trim() && <button type="button" disabled={busy} onClick={() => send({ films: true, films_key: key }, t('The new key is kept.'))} className={quietButtonClass}>{t('Keep this key')}</button>}
                    <button type="button" disabled={busy} onClick={test} className={quietButtonClass}>{t('Test it')}</button>
                  </>
                  : <button type="button" disabled={busy || !key.trim()} onClick={() => send({ films: true, films_key: key }).then(() => setAsking(false))} className={quietButtonClass}>{t('Save and turn on')}</button>}
              </div>
              <p className="text-xs text-gray-500 dark:text-life-300">{t('Test it asks TMDB for its list of settings, with your key, and nothing else.')}</p>
            </>
          )}
          {message.text && <p role="status" className={`text-sm ${message.bad ? 'text-red-600' : 'text-gray-700 dark:text-life-100'}`}>{message.text}</p>}
        </div>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-life-300" data-tmdb-notice>{s.notice}</p>
    </ServiceRow>
  );
}

function PhotoLibraryService() {
  const [l, setL] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [paused, setPaused] = usePaused('photos');
  useEffect(() => { axios.get('/api/photos').then(({ data }) => setL(data)).catch(() => {}); }, []);
  if (!l || paused === null) return null;
  const connect = async (e) => {
    e.preventDefault();
    setBusy(true); setMessage('');
    try { const { data } = await axios.put('/api/photos', form); setL(data); setForm(null); } catch (err) { setMessage(errorMessage(err, t("Couldn't connect it"))); }
    setBusy(false);
  };
  const disconnect = async () => { const { data } = await axios.delete('/api/photos'); setL(data); await setPaused(false); setForm(null); };
  const on = l.connected && !paused;
  // Checking brings back a kept connection at once; with none kept, the form opens and it is on once saved.
  const check = async (wanted) => {
    setMessage('');
    if (wanted) { if (l.connected) await setPaused(false); else setForm({ url: '', key: '' }); return; }
    setForm(null);
    if (l.connected) await setPaused(true);
  };
  return (
    <ServiceRow icon="photo" title={t('Photos from Immich')} line={t('Links photos from your own Immich library to a plan, without copying them.')} on={on} anchors={['photos']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t('Link photos from your own {service} library to a plan, without copying them.'), { service: <a href={l.service.site} target="_blank" rel="noreferrer" className="underline">{l.service.name}</a> })} <span className="font-medium">{t('What it does:')}</span> {sayIt(l.service.sends)}
      </p>
      {!l.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : <>
      <OnOffBox name="photos-on" label={t('Turn on photos from Immich')} checked={on || Boolean(form)} onChange={check} />
      {l.connected && paused && <p className="text-sm text-gray-700 dark:text-life-100">{rich(t('Kept for later: {name}.'), { name: <span className="font-medium">{l.url}</span> })} <ForgetIt ask={t('Forget the Immich connection and its key?')} onForget={disconnect} /></p>}
      {!on && !form ? null : l.connected ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
          <span className="mr-auto">{rich(t('Connected to {name}'), { name: <span className="font-medium">{l.url}</span> })}</span>
          <button type="button" onClick={disconnect} className={quietButtonClass}>{t('Disconnect and forget its key')}</button>
        </div>
      ) : !form ? null : (
        <form onSubmit={connect} className="mt-2 space-y-3 rounded-lg bg-life-50/60 p-3 dark:bg-life-800">
          <p className="text-sm text-gray-600 dark:text-life-100">{sayIt(l.service.needs)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Immich's address *")}><input required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="http://192.168.1.20:2283" className={inputClass} /></Field>
            <Field label={t('API key *')}><input required type="password" autoComplete="off" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} className={inputClass} /></Field>
          </div>
          {message && <p className="text-sm text-red-600">{message}</p>}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className={quietButtonClass}>{t('Not now')}</button>
            <button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Checking…') : t('Check and connect')}</button>
          </div>
        </form>
      )}
      </>}
    </ServiceRow>
  );
}
