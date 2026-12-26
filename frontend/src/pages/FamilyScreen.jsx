import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import Art from '../components/Art';
import { asset } from '../browserDemo.js';
import { clockWords } from '../clock.js';
import { ART } from '../art.js';
import { errorMessage } from '../components/ui';
import { LANGUAGES, dateLocale, language, said, setLanguage, t, tIn } from '../lang.js';

/**
 * The family screen: what a shared screen in the house shows (a photo frame, or a computer in the family room), for
 * a family screen sign-in only. The week, the grocery list and "Where is it?", in large type that reads across a
 * room. After a few minutes with no touch it rests: the clock, the weather and a picture. A tap wakes it.
 *
 * Its look is 70s fall (owner, Dec 9, 2026): chocolate, harvest gold, mushroom-cap orange and avocado, Fraunces for the
 * headings. Plain shapes and type only; a picture comes only from the owner's own art (ART.familyScreen in art.js).
 * What it may reach is decided on the server (server/src/kinds.ts): only /api/family-screen and signing out.
 */

const REST_AFTER_MS = 3 * 60_000;
const ASK_EVERY_MS = 60_000;
const background = { headers: { 'X-Background': '1' } };

/** "2046-03-05" as a Date at local noon, so no time zone moves it to another day. */
const dayDate = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDay = (day, n) => { const d = dayDate(day); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function dayName(day, today) {
  if (day === today) return t('Today');
  if (day === addDay(today, 1)) return t('Tomorrow');
  return dayDate(day).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' });
}
const nowWords = (at) => at.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
const dateWords = (at) => at.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' });

/** A small mark before each line, so the kinds read at a glance across the room. */
const MARKS = {
  event: { dot: 'bg-honey-500', word: '' },
  plan: { dot: 'bg-plum-500', word: '' },
  meal: { dot: 'bg-avocado-600', word: '' },
  chore: { dot: 'bg-honey-400', word: t('Chore') },
  job: { dot: 'bg-life-500', word: tIn('family screen', 'Home') },
  use_by: { dot: 'bg-avocado-400', word: t('Use by') },
};

/** The few words the server puts beside a line: "dinner", "Was due Nov 17", "Was due Nov 17 · Sam". A name is left as it is. */
const detailWords = (l) => (l.kind === 'meal' ? t(l.detail) : l.detail.split(' · ').map((part) => (/^(Was due|Past its) /.test(part) || part === 'Not done yet' ? said(part) : part)).join(' · '));

/** Flat 70s arcs: four bands, plum to orange, drawn with plain circles. Decoration only. */
function Arcs({ className = '' }) {
  const bands = ['#60304f', '#3a742f', '#f2ce47', '#e7602c'];
  return (
    <svg aria-hidden="true" viewBox="0 0 200 100" className={className}>
      {bands.map((color, i) => <path key={color} d={`M ${20 + i * 18} 100 A ${80 - i * 18} ${80 - i * 18} 0 0 1 ${180 - i * 18} 100`} fill="none" stroke={color} strokeWidth="14" />)}
    </svg>
  );
}

/** Mushroom-cap dots along a card's top, in the spirit of the owner's Merry Mushroom pieces: plain circles only. */
function Dots() {
  return (
    <div aria-hidden="true" className="flex gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full bg-cream" /><span className="h-2 w-2 rounded-full bg-cream/80" /><span className="h-1.5 w-1.5 rounded-full bg-cream/60" />
    </div>
  );
}

function Panel({ title, band, children, className = '' }) {
  return (
    <section className={`flex min-w-0 flex-col overflow-hidden rounded-3xl bg-card shadow-md ring-1 ring-life-200 ${className}`}>
      <div className={`flex items-center justify-between px-5 py-3 ${band}`}>
        <h2 className="font-display text-2xl font-bold text-cream">{title}</h2>
        <Dots />
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">{children}</div>
    </section>
  );
}

function Week({ today, lines }) {
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const day = addDay(today, i);
    const on = lines.filter((l) => l.day === day);
    if (i === 0 || on.length) days.push({ day, on });
  }
  return (
    <div className="space-y-4">
      {days.map(({ day, on }) => (
        <div key={day}>
          <h3 className={`font-display font-bold ${day === today ? 'text-2xl text-honey-700' : 'text-xl text-life-800'}`}>{dayName(day, today)}</h3>
          {on.length === 0 ? <p className="mt-1 text-lg text-life-600">{t('Nothing on the calendar.')}</p> : (
            <ul className="mt-1 space-y-1.5">
              {on.map((l, n) => (
                <li key={`${l.kind}-${n}`} className="flex items-baseline gap-3 text-lg text-life-900">
                  <span aria-hidden="true" className={`mt-1 h-3 w-3 shrink-0 self-start rounded-full ${MARKS[l.kind]?.dot ?? 'bg-life-400'}`} />
                  <span className="min-w-0 flex-1">
                    {l.time && <span className="mr-2 font-semibold text-life-700">{clockWords(l.time)}</span>}
                    <span className="font-medium">{l.title}</span>
                    {(MARKS[l.kind]?.word || l.detail) && <span className="ml-2 text-base text-life-600">{[MARKS[l.kind]?.word, l.detail && detailWords(l)].filter(Boolean).join(' · ')}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function Groceries({ items, onChange }) {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true); setError('');
    try { onChange((await axios.post('/api/family-screen/grocery', { label })).data); setLabel(''); }
    catch (err) { setError(errorMessage(err, t("That wasn't added. Try again."))); }
    finally { setBusy(false); }
  };
  const tick = async (item) => {
    setError('');
    try { onChange((await axios.post(`/api/family-screen/grocery/${item.id}/tick`, { done: !item.done })).data); }
    catch (err) { setError(errorMessage(err, t("That didn't change. Try again."))); }
  };
  const open = items.filter((g) => !g.done);
  const done = items.filter((g) => g.done).slice(0, 6);
  return (
    <>
      <form onSubmit={add} className="flex gap-2">
        <label className="sr-only" htmlFor="family-grocery">{t('Add to the grocery list')}</label>
        <input id="family-grocery" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder={t('Add milk, eggs...')}
          className="min-h-12 min-w-0 flex-1 rounded-2xl border-2 border-life-200 bg-cream px-4 text-lg text-life-900 focus:border-honey-500 focus:outline-none" />
        <button type="submit" disabled={busy || !label.trim()} className="min-h-12 shrink-0 rounded-2xl bg-honey-700 px-5 text-lg font-bold text-white shadow disabled:opacity-50">{t('Add')}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-base font-medium text-red-600">{error}</p>}
      {open.length === 0 && done.length === 0 && <p className="mt-3 text-lg text-life-600">{t("The list is empty. Add what runs out, and it shows on everyone's phone.")}</p>}
      <ul className="mt-3 space-y-1">
        {open.map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => tick(g)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left text-lg text-life-900 hover:bg-life-50">
              <span aria-hidden="true" className="h-7 w-7 shrink-0 rounded-lg border-2 border-life-400 bg-cream" />
              <span className="min-w-0 flex-1">{g.label}{g.amount && <span className="ml-2 text-base text-life-600">{g.amount}</span>}</span>
              <span className="sr-only">{t('Check off')}</span>
            </button>
          </li>
        ))}
        {done.map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => tick(g)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left text-lg text-life-500 hover:bg-life-50">
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-avocado-600 text-base font-bold text-white">✓</span>
              <span className="min-w-0 flex-1 line-through">{g.label}</span>
              <span className="sr-only">{t('Put back on the list')}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function WhereIsIt({ query, setQuery }) {
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const q = query.trim();
    if (!q) { setFound(null); setError(''); return undefined; }
    const timer = setTimeout(() => {
      axios.get('/api/family-screen/find', { params: { q } })
        .then(({ data }) => { setFound(data); setError(''); })
        .catch((err) => setError(errorMessage(err, t("That search didn't work. Try again."))));
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  return (
    <>
      <label className="sr-only" htmlFor="family-find">{t('Where is it?')}</label>
      <input id="family-find" type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={100} placeholder={t('Scissors, tape, a movie...')}
        className="min-h-12 w-full rounded-2xl border-2 border-life-200 bg-cream px-4 text-lg text-life-900 focus:border-avocado-600 focus:outline-none" />
      {error && <p role="alert" className="mt-2 text-base font-medium text-red-600">{error}</p>}
      {found && found.length === 0 && <p className="mt-3 text-lg text-life-600">{t('Nothing by that name. Try a shorter word.')}</p>}
      {found && found.length > 0 && (
        <ul className="mt-3 space-y-2">
          {found.map((f, n) => (
            <li key={`${f.kind}-${n}`} className="rounded-2xl bg-life-50 px-4 py-2.5">
              <p className="text-lg font-semibold text-life-900">{f.title}</p>
              <p className="text-base text-life-700">{f.where ?? t('No place saved for it yet.')}</p>
            </li>
          ))}
        </ul>
      )}
      {!found && !error && <p className="mt-3 text-base text-life-600">{t('Type a name to see where it is kept.')}</p>}
    </>
  );
}

function WeatherLine({ weather, large = false }) {
  if (!weather) return null;
  return (
    <p className={`${large ? 'text-3xl' : 'text-lg'} font-medium`}>
      <span aria-hidden="true" className="mr-1">{weather.now.icon}</span>{Math.round(weather.now.temperature)}° {tIn('weather', weather.now.words)}
      {weather.days[0] && <span className={large ? 'ml-3 text-2xl opacity-80' : 'ml-2 opacity-80'}>{t('High {high}°, low {low}°', { high: Math.round(weather.days[0].high), low: Math.round(weather.days[0].low) })}</span>}
    </p>
  );
}

/** Resting: the clock, the date, the weather and a picture, big enough to read from the couch. A tap anywhere wakes it. */
function Resting({ now, weather, onWake }) {
  return (
    <button type="button" onClick={onWake} aria-label={t('Wake the screen')}
      className="fixed inset-0 z-50 flex h-full w-full flex-col items-center justify-center gap-4 overflow-hidden bg-night px-6 text-center text-cream">
      <Arcs className="pointer-events-none absolute -bottom-2 left-1/2 w-[min(90vw,48rem)] -translate-x-1/2 opacity-90" />
      {ART.familyScreen
        ? <Art slot="familyScreen" className="max-h-[38vh] max-w-[80vw] rounded-3xl object-contain shadow-xl" />
        : <img src={asset('mark-tan-192.png')} alt="" aria-hidden="true" className="h-24 w-24 sm:h-32 sm:w-32" />}
      <p className="font-display text-7xl font-bold leading-none sm:text-9xl">{nowWords(now)}</p>
      <p className="font-display text-2xl text-honey-100 sm:text-4xl">{dateWords(now)}</p>
      <div className="text-honey-100"><WeatherLine weather={weather} large /></div>
      <p className="mt-6 text-base text-life-300">{t('Tap to open')}</p>
    </button>
  );
}

export default function FamilyScreen({ user, onLogout }) {
  const [shown, setShown] = useState(null);
  const [problem, setProblem] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [resting, setResting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const lastTouch = useRef(Date.now());

  const load = useCallback(async () => {
    try { setShown((await axios.get('/api/family-screen', background)).data); setProblem(''); }
    catch (err) {
      if (err?.response?.status === 403) { setShown(null); setProblem(errorMessage(err, t('Family screen'))); } // turned off: what it showed goes too
      else if (err?.response?.status !== 401) setProblem(t("Life Is can't be reached right now. The screen will try again in a minute."));
    }
  }, []);

  useEffect(() => {
    document.title = t('Family screen · Life Is');
    load();
    const ask = setInterval(load, ASK_EVERY_MS);
    const tick = setInterval(() => {
      setNow(new Date());
      // Rest after a few minutes with no touch. A search is cleared, so the next person doesn't see it.
      if (Date.now() - lastTouch.current > REST_AFTER_MS) { setResting(true); setMenu(false); setQuery(''); }
    }, 10_000);
    const touched = () => { lastTouch.current = Date.now(); };
    window.addEventListener('pointerdown', touched); window.addEventListener('keydown', touched);
    window.addEventListener('online', load); window.addEventListener('focus', load);
    return () => {
      clearInterval(ask); clearInterval(tick);
      window.removeEventListener('pointerdown', touched); window.removeEventListener('keydown', touched);
      window.removeEventListener('online', load); window.removeEventListener('focus', load);
    };
  }, [load]);

  const wake = () => { lastTouch.current = Date.now(); setResting(false); setNow(new Date()); load(); };
  const setGroceries = (groceries) => setShown((s) => (s ? { ...s, groceries } : s));

  return (
    <div className="safe-sides safe-top min-h-screen bg-paper font-sans text-life-900" data-family-screen>
      {resting && <Resting now={now} weather={shown?.weather} onWake={wake} />}
      <header className="bg-life-bar text-cream">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 sm:px-6">
          <img src={asset('mark-192.png')} alt="" aria-hidden="true" className="h-12 w-12" />
          <div className="min-w-0 flex-1">
            <p className="font-display text-4xl font-bold leading-none sm:text-5xl">{nowWords(now)}</p>
            <p className="mt-1 text-lg text-honey-100 sm:text-xl">{dateWords(now)}</p>
          </div>
          <div className="text-honey-100"><WeatherLine weather={shown?.weather} /></div>
          <div className="relative">
            <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="min-h-12 min-w-12 rounded-2xl px-3 text-lg font-semibold text-cream ring-1 ring-cream/40 hover:bg-white/10">
              {user.name}
            </button>
            {menu && (
              <div className="absolute right-0 z-40 mt-2 w-60 rounded-2xl bg-card p-2 text-life-900 shadow-xl ring-1 ring-life-200">
                <button type="button" onClick={() => { setMenu(false); setResting(true); setQuery(''); }} className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-lg hover:bg-life-50">{t('Rest the screen now')}</button>
                <button type="button" onClick={onLogout} className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-lg hover:bg-life-50">{t('Sign out')}</button>
                <div role="group" aria-label={t('Language')} className="mt-1 grid grid-cols-2 border-t border-life-200 pt-1" data-family-language>
                  {LANGUAGES.map(([code, name]) => (
                    <button key={code} type="button" lang={code} aria-pressed={code === language} onClick={() => { if (code !== language) setLanguage(code); }}
                      className={`flex min-h-12 items-center rounded-xl px-3 text-left text-base hover:bg-life-50 ${code === language ? 'font-bold' : ''}`}>{name}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        <div aria-hidden="true" className="h-10 bg-life-stripe" />
      </header>

      <main className="mx-auto max-w-screen-2xl px-3 py-4 sm:px-6 sm:py-6">
        {problem && <p role="status" className="mb-4 rounded-2xl bg-honey-100 px-4 py-3 text-lg text-honey-700">{problem}</p>}
        {!shown && !problem && <p className="text-lg text-life-600">{t('Getting the week ready...')}</p>}
        {shown && (
          <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Panel title={t('This week')} band="bg-honey-700"><Week today={shown.today} lines={shown.lines} /></Panel>
            <Panel title={t('Groceries')} band="bg-honey-500"><Groceries items={shown.groceries} onChange={setGroceries} /></Panel>
            <Panel title={t('Where is it?')} band="bg-avocado-600"><WhereIsIt query={query} setQuery={setQuery} /></Panel>
          </div>
        )}
      </main>
    </div>
  );
}
