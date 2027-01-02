import { Children, Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { onDevice } from '../where';
import { AskCard } from '../components/Assistant';
import AskBack from '../components/AskBack';
import AskBackup from '../components/AskBackup';
import TripCard from '../components/TripCard';
import { SealCheck } from '../components/Preserving';
import { Badge, Open } from '../components/ServiceLinks';
import { StartCard, WeeklyCard, START_CHANGED } from '../components/Start';
import { COOKED } from '../components/QuickButtons';
import { RoutinesCard } from '../components/Routines';
import GardenCard from '../components/GardenCard';
import { HolidayRow } from '../components/HolidayCard';
import DontForget from '../components/DontForget';
import JotLine from '../components/JotLine';
import LookBackCard from '../components/LookBackCard';
import { TickerLine } from '../components/Ticker';
import { HomeUnlockLine } from '../components/UnlockSpots';
import { refreshTicker } from '../tickerStore';
import Icon, { hasIcon } from '../components/Icon';
import { landingIndex, placeAt, scrollStep } from '../components/dragOrder';
import { whoText, whenText } from './Mail';
import { money as moneyText } from '../components/Budget';
import { clockWords, timesInWords } from '../clock';
import { entryDetail, entryTitle, saidColdWater, saidNext, saidStepWords, saidWhen } from '../saidLines.js';
import Modal, { buttonClass, quietButtonClass, cardClass, HowThisWorks, shortDay, fromDateInput, minutesText, toDateInput, Details, errorDetails, errorMessage } from '../components/ui';
import { dateLocale, plural, t, tIn, said as sayIt } from '../lang.js';
import { countDay, countWords } from '../dayCounts.js';
import { rich } from '../components/Rich';
import { saidAmount, saidUnit } from '../saidThings.js';

/** A weather mark from the server: an icon where there is one, else the mark as sent. */
const Weather = ({ mark, size }) => (hasIcon(mark) ? <Icon of={mark} size={size} /> : <span aria-hidden="true">{mark}</span>);
const STATUS = { active: 'working on it', paused: 'paused', planned: 'planned' };

function greeting() {
  const hour = new Date().getHours();
  return hour < 5 ? t('Up late') : hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening');
}

/** A date said by itself starts with a capital in every language (Spanish writes weekdays small inside a sentence). */
const capital = (words) => words.charAt(0).toLocaleUpperCase(dateLocale()) + words.slice(1);

const dayName = (day, today) => {
  const n = Math.round((fromDateInput(day) - fromDateInput(today)) / 86400000);
  return n === 0 ? t('Today') : n === 1 ? t('Tomorrow') : capital(fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'long' }));
};

/** A box takes a whole row on a wide screen when it is Wide, and half a row when it is Normal. A phone has one column. */
const WIDE = 'md:col-span-2';
/** What is wide when the server doesn't say (an older Life Is). core/src/home.ts has the same two. */
const USUAL_WIDE = ['forget', 'days'];

/** A long list shows its first lines, then one Show all line (owner, Dec 13, 2026: Home was too busy). */
function Few({ max = 3, children }) {
  const [all, setAll] = useState(false);
  const items = Children.toArray(children);
  if (all || items.length <= max + 1) return items;
  return <>{items.slice(0, max)}<li><button type="button" onClick={() => setAll(true)} className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">{t('Show all {n}', { n: items.length })}</button></li></>;
}

/** A quiet box as one line: its name and what it holds. A tap opens it, and it stays open until the page is left. */
function Fold({ title, line, className = '', children }) {
  const [open, setOpen] = useState(false);
  if (open) return children;
  return (
    <section className={`${cardClass} ${className} relative flex min-h-11 min-w-0 items-center gap-3`} aria-label={title} data-fold={title}>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{title}</h2>
      <span className="min-w-0 flex-1 text-right text-sm text-gray-600 [overflow-wrap:anywhere] dark:text-life-200">{line}</span>
      <span aria-hidden="true" className="text-gray-500 dark:text-life-300">▾</span>
      <button type="button" aria-expanded="false" aria-label={t('Open {name}', { name: title })} onClick={() => setOpen(true)} className="absolute inset-0 rounded-2xl" />
    </section>
  );
}

/** `lead`: the card the person said matters most to them. It is put first in the page order (see `placed` in Home), not by CSS. */
function Card({ title, to, link = null, lead = false, className = '', children }) {
  return (
    <section className={`${cardClass} ${className}`} aria-label={title} data-lead={lead ? 'true' : undefined}>
      <div className="mb-2 flex flex-wrap items-center gap-x-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{title}</h2>
        {to && <Link to={to} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{link ? `${link} →` : t('Open →')}</Link>}
      </div>
      {children}
    </section>
  );
}

const Number = ({ n, label }) => (
  <li className="rounded-lg bg-life-50/70 px-3 py-2 dark:bg-life-700/60">
    <span className="block text-2xl font-semibold text-life-700 dark:text-life-50">{n}</span>
    <span className="block text-xs text-gray-600 dark:text-life-200">{label}</span>
  </li>
);

const inDays = (day, today) => {
  const n = Math.round((fromDateInput(day) - fromDateInput(today)) / 86400000);
  const date = fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
  return n === 0 ? t('today') : n === 1 ? t('tomorrow') : t('{date} · in {n} days', { date, n });
};

const Quiet = ({ children }) => <p className="text-sm text-gray-500 dark:text-life-300">{children}</p>;
const Flag = ({ children }) => <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{children}</span>;

/**
 * When an upkeep job is due, in words. A late one says the day it was due, never a count of days; a bill or a renewal says how long it
 * has been past due by its day. The phone app may be talking to an older Life Is that does not send the day, so there are plain words for that too.
 */
const upkeepWords = (j) => {
  const hard = j.kind === 'bill' || j.kind === 'renewal';
  const unit = j.reading_unit ? ` ${saidUnit(j.reading_unit)}` : '';
  if (j.state === 'overdue') {
    if (j.never_done && j.days_left !== null && j.days_left < 0) return t('Not done yet');
    if (j.days_left !== null && j.days_left < 0) return j.next_day ? (hard ? t('Past due since {day}', { day: shortDay(j.next_day) }) : t('Was due {day}', { day: shortDay(j.next_day) })) : t('Due now');
    return j.next_reading != null ? t('Past its {amount}', { amount: `${j.next_reading.toLocaleString(dateLocale())}${unit}` }) : t('Due now');
  }
  if (j.state === 'due') return j.days_left === 0 ? t('Due today') : t('Due now');
  if (j.days_left !== null) return j.days_left === 1 ? t('Due tomorrow') : t('Due in {n} days', { n: j.days_left });
  return j.reading_left !== null ? t('In {amount}', { amount: `${j.reading_left.toLocaleString(dateLocale())}${unit}` }) : t('Soon');
};

/** A badge only for a job that is late, due, or due within a week. Anything calmer is plain gray words (the Upkeep page's idea of quiet). */
const upkeepLoud = (j) => j.state === 'overdue' || j.state === 'due' || (j.days_left !== null ? j.days_left <= 7 : j.state === 'soon');

const COMING_ICONS ={ trip: 'trip', gathering: 'plan', birthday: 'birthday', renewal: 'renewal', job: 'chore' };

/** The small line under a Coming up name: how long it runs (or what is next), and the time. `l.next` comes from the server as written. */
const subline = (l) => [l.years ? plural(l.years, '{n} year', '{n} years') : l.not_started ? t('Not started yet') : saidNext(l.next), l.time && t('at {time}', { time: clockWords(l.time) || l.time })].filter(Boolean);

/**
 * Coming up: plans, holidays, trips and birthdays under way or in the next two months, each once, with its next
 * step. A holiday with something to do now (start planning, take down, notes for next year) shows its own line
 * with that step. A renewal or a once-a-year job coming due sits among them by date. Not shown at all when there is nothing.
 */
function ComingUp({ coming, today, onChange, className }) {
  const actions = new Map(coming.holidays.map((h) => [`holiday-${h.holiday_id}`, h]));
  const onList = new Set(coming.lines.map((l) => l.key));
  const loose = coming.holidays.filter((h) => !onList.has(`holiday-${h.holiday_id}`));
  // Plans and upkeep together by date; upkeep becomes a line like the rest.
  const upkeepLines = coming.upkeep.map((j) => ({ key: `upkeep-${j.id}`, name: j.name, kind: j.kind, start_day: j.day, end_day: j.day, days_until: j.days_until,
    link: `/things/upkeep/${j.id}`, next: j.kind === 'renewal' ? t('Renewal') : t('Yearly upkeep'), late: j.days_until < 0 }));
  const all = [...coming.lines, ...upkeepLines].sort((a, b) => (a.late === b.late ? a.start_day.localeCompare(b.start_day) : a.late ? -1 : 1));
  return (
    <Card title={t('Coming up')} to="/plans" link={t('All plans')} className={className}>
      <ul className="space-y-3 text-sm">
        <Few>{loose.map((h) => <HolidayRow key={`h-${h.holiday_id}`} card={h} onChange={onChange} />)}
        {all.map((l) => actions.has(l.key) ? <HolidayRow key={l.key} card={actions.get(l.key)} onChange={onChange} /> : (
          <li key={l.key}>
            <Link to={l.link} className="flex min-h-11 items-baseline gap-2 hover:underline">
              <span className="self-start"><Icon of={COMING_ICONS[l.kind]} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-gray-800 dark:text-life-50">{l.name}</span>
                {subline(l).length > 0 && <span className="block text-xs text-gray-600 dark:text-life-200">{subline(l).join(' · ')}</span>}
              </span>
              {l.late ? <Flag>{l.kind === 'renewal' ? t('Past due since {day}', { day: shortDay(l.start_day) }) : t('Was due {day}', { day: shortDay(l.start_day) })}</Flag> : <span className="text-xs text-gray-500 dark:text-life-300">{l.days_until === 0 ? (l.end_day === today ? t('today') : t('now')) : inDays(l.start_day, today)}</span>}
            </Link>
          </li>
        ))}</Few>
      </ul>
    </Card>
  );
}

/** The front page: what today holds and what wants attention, from every section you use. */
export default function Home({ user }) {
  const [s, setS] = useState(null);
  const [loadWhy, setLoadWhy] = useState('');
  const [choosing, setChoosing] = useState(false);
  // The moving line's words are read with the page, so they follow what changed (tickerStore.js).
  const load = useCallback(() => { refreshTicker(); axios.get('/api/home').then(({ data }) => setS(data)).catch((err) => { setLoadWhy(errorDetails(err)); setS(false); }); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener(START_CHANGED, load);
    window.addEventListener(COOKED, load);
    return () => { window.removeEventListener(START_CHANGED, load); window.removeEventListener(COOKED, load); };
  }, [load]);
  // The email card's messages come from the mail provider, so they are asked for apart and never hold the page up.
  const [post, setPost] = useState(null);
  // Prep falling due tonight and tomorrow morning ("Thaw the chicken: tonight 8 pm").
  const [prepSoon, setPrepSoon] = useState([]);
  useEffect(() => {
    if (!s) return;
    const next = fromDateInput(s.day);
    next.setDate(next.getDate() + 1);
    const tomorrow = toDateInput(next);
    axios.get('/api/prep/coming', { params: { from: s.day, days: 2 } })
      .then(({ data }) => setPrepSoon(data.filter((p) => p.due_day === s.day || p.thaw?.late || (p.due_day === tomorrow && p.due_time < '12:00'))))
      .catch(() => setPrepSoon([]));
  }, [s]);
  const wantsMail = Boolean(s && s.cards.includes('mail'));
  useEffect(() => { if (wantsMail) axios.get('/api/mail/glance').then(({ data }) => setPost(data)).catch(() => setPost(false)); }, [wantsMail]);
  if (s === null) return null;
  if (s === false) return <div className="text-sm text-gray-500 dark:text-life-300"><p>{t("The front page didn't load. Try again in a moment.")}</p><Details error={loadWhy} /></div>;
  const shows = (key) => s.cards.includes(key);
  const today = s.day;
  const wide = s.wide ?? USUAL_WIDE;
  const size = (key) => (wide.includes(key) ? WIDE : '');
  // Every card, by its key. They are shown in the order of `s.cards`, in the real page order (not by CSS), so a keyboard and a screen reader get the order the eyes do.
  // A card with nothing to show is `false` and leaves no box. Keys stay put, so a move never mounts a card again or fetches its data again.
  const parts = {
    jot: shows('jot') && <JotLine className={size('jot')} />,
    lookback: shows('lookback') && <LookBackCard day={today} className={size('lookback')} />,
    ask: <div data-home-ask className="col-span-full space-y-3.5 empty:hidden"><AskCard /><TripCard /><AskBack /></div>,
    days: shows('days') && (
        <Card title={t('The next three days')} to="/calendar" link={t('Calendar')} lead={s.first === 'days'} className={size('days')}>
          <div className={`grid gap-3 ${wide.includes('days') ? 'md:grid-cols-3' : ''}`} data-days>
            {prepSoon.length > 0 && (
              <div data-section="prep-soon" className="col-span-full">
                <h3 className="text-sm font-bold text-life-800 dark:text-life-300">{t('Prep')}</h3>
                <ul className="mt-1 space-y-1">
                  {prepSoon.map((p) => (
                    <li key={p.key}><Link to="/week" className="flex items-start gap-2 text-sm text-gray-800 hover:underline dark:text-life-50">{p.thaw ? `${saidStepWords(p.words)}.${p.thaw.cold_water ? ` ${saidColdWater(p.thaw.cold_water)}` : ''}` : `${p.words}: ${saidWhen(p.label)}`}<span className="text-xs text-gray-500 dark:text-life-300">{t('for {what}', { what: p.what })}</span></Link></li>
                  ))}
                </ul>
              </div>
            )}
            {s.days.every((d) => d.entries.length === 0) ? <div className="col-span-full"><Quiet>{t('Nothing planned for the next three days.')}</Quiet></div> : s.days.map((d) => (
              <div key={d.day} className="min-w-0">
                <h3 className="text-sm font-bold text-life-800 dark:text-life-300">{dayName(d.day, today)}</h3>
                {d.entries.length === 0 ? <p className="text-xs text-gray-500 dark:text-life-300">{t('Nothing planned.')}</p> : (
                  <ul>
                    <Few max={5}>{d.entries.map((e, i) => {
                      const body = (
                        <>
                          <span className="mt-0.5"><Icon of={e.kind} /></span>
                          <span className="min-w-0 flex-1 break-words text-sm text-gray-800 dark:text-life-50">{e.time && <span className="mr-1 font-medium">{clockWords(e.time) || e.time}</span>}{entryTitle(e)}
                            {e.detail && <span className="ml-2 text-xs text-gray-500 dark:text-life-300">{timesInWords(entryDetail(e))}</span>}</span>
                        </>
                      );
                      return <li key={`${e.kind}-${i}`}>{e.link ? <Link to={e.link} className="flex min-h-11 items-center gap-2 hover:underline">{body}</Link> : <span className="flex items-start gap-2 py-1">{body}</span>}</li>;
                    })}</Few>
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Card>
      ),
    routines: shows('routines') && <RoutinesCard className={size('routines')} />,
    garden: shows('garden') && <GardenCard className={size('garden')} />,
    weather: shows('weather') && s.weather && (
        <Card title={s.weather.place.name} to="/settings" link={t('Weather settings')} className={size('weather')}>
          {!s.weather.forecast ? <Quiet>{t("The forecast didn't load. Try again in a moment.")}</Quiet> : (
            <div className="space-y-3">
              <p className="flex items-center gap-3 text-gray-800 dark:text-life-50">
                <span className="text-4xl"><Weather mark={s.weather.forecast.now.icon} size={36} /></span>
                <span className="text-3xl font-semibold">{s.weather.forecast.now.temperature}°</span>
                <span className="text-sm">{tIn('weather', s.weather.forecast.now.words)}</span>
              </p>
              <ul className="grid grid-cols-3 gap-2 text-center text-sm">
                {s.weather.forecast.days.map((d) => (
                  <li key={d.day} className="rounded-lg bg-life-50/70 px-2 py-1.5 dark:bg-life-700/60">
                    <span className="block text-xs font-semibold text-life-600 dark:text-life-300">{dayName(d.day, today)}</span>
                    <span className="block text-gray-800 dark:text-life-50"><Weather mark={d.icon} /> {d.high}° <span className="text-gray-500 dark:text-life-300">{d.low}°</span></span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">{tIn('weather', d.words)}{d.wet !== null && d.wet >= 20 ? ` · ${d.wet}%` : ''}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-gray-400 dark:text-life-400">{t('From Open-Meteo, in °{units}', { units: s.weather.place.units.toUpperCase() })}</p>
            </div>
          )}
        </Card>
      ),
    mail: shows('mail') && (
        <Card title={t('Email')} to="/mail" link={t('Inbox')} className={size('mail')}>
          {post === null ? <Quiet>{t('Reading your inbox…')}</Quiet> : post === false ? <Quiet>{t("Your inbox didn't load. Try again in a moment.")}</Quiet> : (
            <div className="space-y-3">
              {post.map((a) => (
                <div key={a.id}>
                  <p className="text-xs text-gray-500 dark:text-life-300">{a.address} · {a.problem ? t('couldn’t be read') : a.unread === 0 ? t('nothing unread') : t('{n} unread', { n: a.unread })}</p>
                  {a.problem && <p className="mt-1 rounded-lg bg-honey-100 px-3 py-1.5 text-sm text-honey-700">{sayIt(a.problem)}</p>}
                  {a.newest.length > 0 && (
                    <ul className="mt-1 space-y-1">
                      {a.newest.map((m) => (
                        <li key={m.uid}>
                          <Link to="/mail" className="flex items-baseline gap-2 text-sm hover:underline">
                            <span className="w-28 shrink-0 truncate font-medium text-gray-800 dark:text-life-50">{whoText(m.from)}</span>
                            <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-life-100">{m.subject}</span>
                            <span className="shrink-0 text-xs text-gray-500 dark:text-life-300">{whenText(m.date)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      ),
    coming: shows('coming') && (s.coming.lines.length > 0 || s.coming.holidays.length > 0 || s.coming.upkeep.length > 0) && <ComingUp coming={s.coming} today={today} onChange={load} className={size('coming')} />,
    counters: shows('counters') && s.counters?.length > 0 && (
        <Card title={t('Day counts')} to="/day-counts" className={size('counters')}>
          <ul className="space-y-1.5 text-sm" data-day-counts-card>
            <Few>{s.counters.map((c) => (
              <li key={c.id} className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 break-words text-gray-800 dark:text-life-50">{countWords(c)}</span>
                <span className="flex-none text-xs text-gray-500 dark:text-life-300">{countDay(c.day)}</span>
              </li>
            ))}</Few>
          </ul>
        </Card>
      ),
    kitchen: shows('kitchen') && (
        <Card title={t('Cooking')} to="/week" link={t('The week')} lead={s.first === 'kitchen'} className={size('kitchen')}>
          {s.kitchen.meals.length === 0 ? <Quiet>{t('No meals planned for today.')}</Quiet> : (
            <ul className="space-y-1">
              {s.kitchen.meals.map((m) => (
                <li key={m.id} className="flex items-baseline gap-2 text-sm">
                  <span className="w-20 text-xs capitalize text-gray-500 dark:text-life-300">{t(m.meal)}</span>
                  {m.recipe_id ? <Link to={`/recipes/${m.recipe_id}`} className="flex min-h-11 flex-1 items-center text-gray-800 hover:underline dark:text-life-50">{m.recipe_title}</Link>
                    : <span className="flex-1 text-gray-800 dark:text-life-50">{m.title}</span>}
                  {m.cooked_on && <span className="text-xs text-gray-400">{t('cooked')}</span>}
                </li>
              ))}
            </ul>
          )}
          {s.kitchen.short.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
              {s.kitchen.short.map((x) => (
                <li key={`${x.day}-${x.meal}-${x.label}`}>{x.have === null
                  ? t('{day} {meal} needs {need} × {label}, not in your things', { day: dayName(x.day, today), meal: t(x.meal), need: saidAmount(x.need), label: x.label })
                  : t('{day} {meal} needs {need} × {label}; you have {have}', { day: dayName(x.day, today), meal: t(x.meal), need: saidAmount(x.need), label: x.label, have: saidAmount(x.have) })}</li>
              ))}
            </ul>
          )}
          {s.kitchen.use_up && (
            <p className="mt-3 text-sm">
              <Link to="/pantry" className="text-gray-800 hover:underline dark:text-life-50">
                {t('Use up soon: {foods}.', { foods: s.kitchen.use_up.soon.join(', ') })}{s.kitchen.use_up.suggestion && ` ${t('{title} uses {foods}.', { title: s.kitchen.use_up.suggestion.title, foods: s.kitchen.use_up.suggestion.uses.join(` ${t('and')} `) })}`}
              </Link>
            </p>
          )}
          {s.kitchen.eat_soon.length > 0 && (
            <p className="mt-3 text-sm" data-eat-soon>
              <Link to="/pantry" className="text-gray-800 hover:underline dark:text-life-50">
                <span className="font-medium">{t('Eat soon:')}</span> {s.kitchen.eat_soon.map((l) => (l.days_left < 0 ? t('{label} (past its last day)', { label: l.label }) : l.days_left === 0 ? t('{label} (today)', { label: l.label }) : t('{label} (tomorrow)', { label: l.label }))).join(', ')}
              </Link>
            </p>
          )}
          <p className="mt-3 text-sm">
            <Link to="/groceries" className="text-life-700 hover:underline dark:text-life-100">{s.kitchen.to_buy === 0 ? t('Nothing on the grocery list') : t('{n} to buy on the grocery list', { n: s.kitchen.to_buy })} →</Link>
          </p>
        </Card>
      ),
    coupons: shows('coupons') && (
        <Card title={t('Coupons about to run out')} to="/groceries" link={t('Groceries')} className={size('coupons')}>
          {s.coupons.soon.length === 0 ? <Quiet>{t('None run out this week.')}</Quiet> : (
            <ul className="space-y-1 text-sm">
              {s.coupons.soon.map((c) => (
                <li key={c.id} className="flex items-baseline gap-2">
                  <span className="self-start"><Icon of="coupon" /></span>
                  <span className="flex-1 text-gray-800 dark:text-life-50">{sayIt(c.label)}
                    <span className="ml-2 text-xs text-gray-500 dark:text-life-300">{c.percent_off !== null ? t('{n}% off', { n: c.percent_off }) : t('{amount} off', { amount: `${s.coupons.currency}${(c.cents_off / 100).toFixed(2)}` })}{c.store ? ` · ${c.store}` : ''}</span></span>
                  {c.days_left <= 1 ? <Flag>{c.days_left === 0 ? t('last day') : t('tomorrow')}</Flag> : <span className="text-xs text-gray-500 dark:text-life-300">{t('{n} days left', { n: c.days_left })}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ),
    pantry: shows('pantry') && (
        <Card title={t('Pantry')} to="/pantry" className={size('pantry')}>
          {s.pantry.low.length === 0 && s.pantry.expiring.length === 0 && !(s.pantry.seals || []).length ? <Quiet>{t('Nothing running low, nothing to use up.')}</Quiet> : (
            <div className="space-y-2 text-sm text-gray-800 dark:text-life-50">
              <SealCheck seals={s.pantry.seals} onChanged={load} />
              {s.pantry.expiring.length > 0 && (
                <p><span className="font-medium">{t('Check the dates:')}</span> {s.pantry.expiring.map((p) => (p.days_left < 0 ? t('{name} (past its date)', { name: p.name }) : p.days_left === 0 ? t('{name} (today)', { name: p.name }) : t('{name} ({n} days)', { name: p.name, n: p.days_left }))).join(', ')}</p>
              )}
              {s.pantry.low.length > 0 && <p><span className="font-medium">{t('Running low:')}</span> {s.pantry.low.join(', ')}</p>}
            </div>
          )}
        </Card>
      ),
    projects: shows('projects') && (
        <Card title={t('Projects')} to="/projects" link={t('All projects')} className={size('projects')}>
          {s.projects.length === 0 ? <Quiet>{t('Nothing underway.')}</Quiet> : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              <Few>{s.projects.map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`} className="flex items-start gap-2 py-1.5 hover:underline">
                    <span className="flex-1">
                      <span className="block text-sm text-gray-800 dark:text-life-50">{p.name}</span>
                      <span className="block text-xs text-gray-500 dark:text-life-300">{[STATUS[p.status] && t(STATUS[p.status]), p.due_on && t('wanted by {day}', { day: shortDay(p.due_on) }), p.minutes > 0 && minutesText(p.minutes), p.steps_total > 0 && t('{done} of {total} done', { done: p.steps_done, total: p.steps_total })].filter(Boolean).join(' · ')}</span>
                      {p.next_step && <span className="block text-xs text-gray-700 dark:text-life-100">{t('Next: {step}', { step: p.next_step.text })}</span>}
                    </span>
                    {p.short_count > 0 && <Flag>{t('short of {n}', { n: p.short_count })}</Flag>}
                    {p.budget?.over > 0 && <Flag>{t('over by {amount}', { amount: moneyText(p.budget.over, p.budget.currency) })}</Flag>}
                  </Link>
                </li>
              ))}</Few>
            </ul>
          )}
        </Card>
      ),
    // A job in The next three days is left out of this list by the server. With nothing else due, the box goes away.
    upkeep: shows('upkeep') && !(s.upkeep.length === 0 && s.days.some((d) => d.entries.some((e) => e.kind === 'upkeep'))) && (
        <Card title={t('Upkeep')} to="/things/upkeep" lead={s.first === 'upkeep'} className={size('upkeep')}>
          {s.upkeep.length === 0 ? <Quiet>{t('Nothing due around the home.')}</Quiet> : (
            <ul className="space-y-1 text-sm">
              <Few>{s.upkeep.map((j) => (
                <li key={j.id} className="flex flex-wrap items-baseline gap-x-2">
                  <Link to={`/things/upkeep/${j.id}`} className="flex min-h-11 min-w-0 flex-1 basis-32 items-center text-gray-800 hover:underline dark:text-life-50"><span>{j.name}{j.who && <span className="text-xs text-gray-500 dark:text-life-300"> · {j.who}</span>}</span></Link>
                  {upkeepLoud(j) ? <Flag>{upkeepWords(j)}</Flag> : <span className="text-xs text-gray-500 dark:text-life-300" data-upkeep-quiet>{upkeepWords(j)}</span>}
                </li>
              ))}</Few>
            </ul>
          )}
        </Card>
      ),
    services: shows('services') && (
        <Card title={t('Home lab')} to="/manual/services" link={t('All links')} className={size('services')}>
          {s.services.length === 0 ? <Quiet>{t('Pin a link in Home lab to open it from here.')}</Quiet> : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {s.services.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 py-2">
                  <Badge icon={v.icon} color={v.color} size="h-10 w-10" />
                  <span className="min-w-0 flex-1 basis-32 text-sm text-gray-800 dark:text-life-50">{v.name}{v.group && <span className="block text-xs text-gray-500 dark:text-life-300">{v.group}</span>}</span>
                  <Open service={v} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      ),
    things: <>
        {shows('things') && (
        <Card title={t('Things')} to="/things" lead={s.first === 'things'} className={size('things')}>
          {s.things.low.length === 0 ? <Quiet>{s.things.total === 0 ? t('Nothing cataloged yet.') : plural(s.things.total, '{n} thing, none running low.', '{n} things, none running low.')}</Quiet> : (
            <ul className="space-y-1 text-sm">
              {s.things.low.map((thing) => (
                <li key={thing.id} className="flex items-baseline gap-2">
                  <span className="flex-1 text-gray-800 dark:text-life-50"><Link to={`/things/${thing.id}`} className="hover:underline">{thing.name}</Link>{thing.kind && thing.kind.toLowerCase() !== thing.name.toLowerCase() && <> <span className="text-xs text-gray-500 dark:text-life-300">{thing.kind}</span></>}</span>
                  <Flag>{t('low: {amount}', { amount: saidAmount(thing.amount) })}</Flag>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
        {shows('things') && s.ammo?.length > 0 && (
        <Card title={t('Ammunition running low')} to="/things" className={size('things')}>
          <ul className="space-y-1 text-sm">
            {s.ammo.map((thing) => (
              <li key={thing.id} className="flex items-baseline gap-2">
                <span className="flex-1 text-gray-800 dark:text-life-50"><Link to={`/things/${thing.id}`} className="hover:underline">{thing.name}</Link>{thing.caliber && <span className="text-xs text-gray-500 dark:text-life-300"> {thing.caliber}</span>}</span>
                <Flag>{t('low: {amount}', { amount: saidAmount(thing.amount) })}</Flag>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only visible to you.')}</p>
        </Card>
      )}
      </>,
    collection: shows('collection') && (
        <Card title={t('Collection')} to="/media" className={size('collection')}>
          {s.collection.total === 0 ? <Quiet>{t('Nothing in the collection yet.')}</Quiet> : (
            <div className="space-y-2 text-sm text-gray-800 dark:text-life-50">
              <p className="text-xs text-gray-500 dark:text-life-300">{s.collection.wanted ? plural(s.collection.total, '{n} title · {wanted} wanted', '{n} titles · {wanted} wanted', { wanted: s.collection.wanted }) : plural(s.collection.total, '{n} title', '{n} titles')}</p>
              {s.collection.added?.length > 0 && (
                <div data-new-titles>
                  <p className="font-medium">{t('New')}</p>
                  <ul className="mt-1 flex w-0 min-w-full gap-2 overflow-x-auto pb-1" aria-label={t('New in the collection')}>
                    {s.collection.added.map((title) => (
                      <li key={title.id} className="w-16 flex-none">
                        <Link to={`/media/${title.id}`} className="block" aria-label={title.title}>
                          {typeof title.cover === 'string' && title.cover.startsWith('/api/')
                            ? <img src={title.cover} alt="" loading="lazy" className="h-24 w-16 rounded object-cover" />
                            : <span aria-hidden="true" className="flex h-24 w-16 items-center justify-center rounded bg-life-50 dark:bg-life-700"><Icon of={title.type} size={24} /></span>}
                          <span className="mt-1 block break-words text-[11px] leading-tight text-gray-700 dark:text-life-100">{title.title}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {s.collection.added_count > s.collection.added.length && (
                    <Link to="/media?sort=added" className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{t('and {n} more', { n: s.collection.added_count - s.collection.added.length })}</Link>
                  )}
                </div>
              )}
              {s.collection.lent.length > 0 && (
                <p><span className="font-medium">{t('Lent out:')}</span> {s.collection.lent.map((l, i) => (
                  <span key={`${l.id}-${l.to}`}>{i > 0 && ', '}<Link to={`/media/${l.id}`} className="hover:underline">{l.title}</Link> {t('(with {name})', { name: l.to })}</span>
                ))}</p>
              )}
              {s.collection.lately.length > 0 && (
                <ul className="space-y-1">
                  {s.collection.lately.map((title) => (
                    <li key={title.id}><Link to={`/media/${title.id}`} className="hover:underline"><Icon of={title.type} /> {title.title}</Link> <span className="text-xs text-gray-500 dark:text-life-300">{title.day}</span></li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      ),
    week: shows('week') && [s.week.events, s.week.meals_planned, s.week.meals_cooked, s.week.minutes, s.week.enjoyed].some((n) => n) && (
        <Card title={t('This week in numbers')} className={size('week')}>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {s.week.events !== null && <Number n={s.week.events} label={plural(s.week.events, 'thing on the calendar', 'things on the calendar')} />}
            {s.week.meals_planned !== null && <Number n={s.week.meals_planned} label={plural(s.week.meals_planned, 'meal planned', 'meals planned')} />}
            {s.week.meals_cooked !== null && <Number n={s.week.meals_cooked} label={t('cooked so far')} />}
            {s.week.minutes !== null && <Number n={s.week.minutes === 0 ? '0' : minutesText(s.week.minutes)} label={plural(s.week.sessions, 'on projects, over {n} sitting', 'on projects, over {n} sittings')} />}
            {s.week.enjoyed !== null && <Number n={s.week.enjoyed} label={t('watched, read or heard')} />}
          </ul>
          <p className="mt-2 text-[11px] text-gray-400 dark:text-life-400">{t('Monday {start} to Sunday {end}', { start: fromDateInput(s.week.start).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }), end: fromDateInput(s.week.end).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) })}</p>
        </Card>
      ),
  };
  // Quiet boxes are one line until tapped. The box the person said matters most stays open, and so does a pantry with a seal to check.
  const fold = (key, title, line) => { if (parts[key] && shows(key) && s.first !== key) parts[key] = <Fold title={title} line={line} className={size(key)}>{parts[key]}</Fold>; };
  if (!(s.pantry.seals || []).length) fold('pantry', t('Pantry'), [s.pantry.expiring.length > 0 && plural(s.pantry.expiring.length, '{n} date to check', '{n} dates to check'), s.pantry.low.length > 0 && plural(s.pantry.low.length, '{n} running low', '{n} running low')].filter(Boolean).join(' · ') || t('Nothing to do'));
  // A project underway keeps its box open: that is the one the person came to see. With none, it is one quiet line.
  if (!s.projects.length) fold('projects', t('Projects'), t('Nothing underway.'));
  fold('upkeep', t('Upkeep'), s.upkeep.length ? plural(s.upkeep.length, '{n} job', '{n} jobs') : t('Nothing due'));
  if (!s.ammo?.length) fold('things', t('Things'), s.things.low.length ? plural(s.things.low.length, '{n} running low', '{n} running low') : t('None running low'));
  fold('services', t('Home lab'), plural(s.services.length, '{n} link', '{n} links'));
  fold('collection', t('Collection'), [plural(s.collection.total, '{n} title', '{n} titles'), s.collection.lent.length > 0 && plural(s.collection.lent.length, '{n} lent out', '{n} lent out')].filter(Boolean).join(' · '));
  fold('coupons', t('Coupons about to run out'), s.coupons.soon.length ? plural(s.coupons.soon.length, '{n} runs out this week', '{n} run out this week') : t('None run out this week.'));
  fold('week', t('This week in numbers'), s.week?.meals_planned != null ? `${s.week.meals_planned} ${plural(s.week.meals_planned, 'meal planned', 'meals planned')}` : '');
  // The server already puts the card for what bugs them most first (after the jot line). This does the same for an older server.
  const placed = s.custom_order || !s.first ? s.cards : [...s.cards.filter((key) => key === 'jot'), ...s.cards.filter((key) => key === s.first && key !== 'jot'), ...s.cards.filter((key) => key !== 'jot' && key !== s.first)];
  // The Ask box isn't one of the cards. It goes right under the jot line while that leads with a row to itself, and otherwise
  // above the cards, so it never leaves half a row empty.
  const rows = placed[0] === 'jot' && wide.includes('jot') ? ['jot', 'ask', ...placed.slice(1)] : ['ask', ...placed];

  return (
    <div className="space-y-3.5" data-home>
      <div>
        <h1 className="text-2xl font-semibold text-life-800 dark:text-life-50">{greeting()}{onDevice() && user.name === user.username ? '' : `, ${user.name ?? user.username}`}</h1>
        {/* The row is 44px for the link, so it is drawn up to sit close under the greeting. */}
        <div className="-mb-2 -mt-2 flex flex-wrap items-center gap-x-3">
          <p className="mr-auto text-sm text-gray-600 dark:text-life-200">{capital(fromDateInput(today).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
          <button type="button" onClick={() => setChoosing(true)} className="inline-flex min-h-11 min-w-11 items-center justify-end text-sm text-life-800 underline dark:text-life-100">{t('Customize')}</button>
        </div>
      </div>

      <HomeUnlockLine />
      <TickerLine />
      <StartCard onChanged={load} />
      <WeeklyCard />
      <AskBackup summary={s} />

      {s.cards.length === 0 && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Every card is hidden. Tap Customize to bring some back.')}</div>}

      <div className="grid gap-2.5 sm:gap-3.5 md:grid-cols-2" data-home-grid>
        <DontForget cards={s.cards} className={size('forget')} />
        {rows.map((key) => <Fragment key={key}>{parts[key]}</Fragment>)}
      </div>

      {choosing && (
        <Modal title={t('Customize Home')}onClose={() => setChoosing(false)}>
          <CardChooser summary={s} onDone={(data) => { setS(data); setChoosing(false); }} />
        </Modal>
      )}
    </div>
  );
}

/**
 * Customize Home: each card is a row with its check box and an Up and a Down button. Nothing is saved until Save, so closing the box
 * undoes everything. Cards that can't be used right now (a section that is off, weather not turned on) are not in the list; the server keeps their
 * place and whether they were hidden (core/src/home.ts, `saveCards`).
 * `how` is what Save sends for the order: nothing (they didn't move anything), the usual order (Back to the usual), or the order on screen.
 */
function CardChooser({ summary, onDone }) {
  const { choices, usual } = summary;
  // An older Life Is (the phone app can connect to one) can't save an order, so no arrows are offered there: a move would be lost.
  const canMove = Array.isArray(usual);
  // Nor can an older one save sizes, so no size choice is offered there.
  const canSize = Array.isArray(summary.wide);
  const [wide, setWide] = useState(() => summary.wide ?? USUAL_WIDE);
  const [sized, setSized] = useState('none');
  const [order, setOrder] = useState(() => choices.map((c) => c.key));
  const [shown, setShown] = useState(() => choices.filter((c) => c.shown).map((c) => c.key));
  const [how, setHow] = useState('none');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const list = useRef(null);
  const moved = useRef(null);
  const by = Object.fromEntries(choices.map((c) => [c.key, c]));
  const sizeBox = (key, name) => (
    <select value={wide.includes(key) ? 'wide' : 'normal'} aria-label={t('Size of {name}', { name })} data-size={key} disabled={saving}
      onChange={(e) => { setWide((now) => (e.target.value === 'wide' ? [...now.filter((k) => k !== key), key] : now.filter((k) => k !== key))); setSized('custom'); }}
      className="min-h-11 flex-none rounded-xl border border-life-200 bg-card px-2 text-sm text-gray-800 dark:border-life-700 dark:bg-life-800 dark:text-life-50">
      <option value="wide">{t('Wide')}</option>
      <option value="normal">{t('Normal')}</option>
    </select>
  );
  const toggle = (key) => setShown((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));

  /*
   * Dragging: Pointer Events on the handle only (a finger, a mouse and a pencil alike), with pointer capture. The handle alone has
   * touch-action: none, so the list still scrolls under a finger anywhere else. The arrows stay the way to move a card with a keyboard,
   * a screen reader or Voice Control, so the handle is hidden from them and is not a tab stop. Nothing is saved until Save.
   * The row follows the pointer and the rows between slide out of its way (a gap shows where it will land). Near the top or bottom of the
   * pop-up (the part that scrolls) it scrolls by itself. Escape puts the card back and is swallowed on the way in (a listener on the window
   * in the capture phase, only while a card is held), so the pop-up's own Escape does not close it; Escape with no card held closes it as before.
   * Everything the drag set up (listeners, the frame loop, the styles) is undone by stopDrag, also when the box closes or Save is pressed mid-drag.
   */
  const orderRef = useRef(order);
  orderRef.current = order;
  const drag = useRef(null);
  const [view, setView] = useState(null);
  const stopDrag = (commit) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(d.raf);
    window.removeEventListener('keydown', d.onKey, true);
    for (const name of ['blur', 'resize', 'orientationchange']) window.removeEventListener(name, d.onAbort);
    try { d.el.releasePointerCapture(d.pointerId); } catch { /* already let go */ }
    setView(null);
    if (commit && d.active && d.to !== d.from) {
      const n = orderRef.current.length;
      setOrder((now) => placeAt(now, d.key, d.to));
      setHow('custom');
      setSaid(t('{label} is now {place} of {total}.', { label: by[d.key].label, place: d.to + 1, total: n }));
      moved.current = { key: d.key, step: d.to < d.from ? -1 : 1, to: d.to, last: n - 1 };
    }
  };
  useEffect(() => () => stopDrag(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const follow = (clientY) => {
    const d = drag.current;
    d.lastY = clientY;
    const contentY = clientY - list.current.getBoundingClientRect().top;
    const lowest = -d.rowTop;
    const highest = d.listHeight - d.rowTop - d.height;
    const wanted = contentY - d.grab - d.rowTop;
    const dy = Math.max(lowest, Math.min(highest, wanted));
    // At either end of the list the row can go no further, so it lands first or last (its middle can sit past the middle of a shorter row there).
    d.to = wanted <= lowest ? 0 : wanted >= highest ? d.otherMids.length : landingIndex(d.otherMids, d.rowTop + dy + d.height / 2);
    setView({ key: d.key, dy, to: d.to, from: d.from, height: d.height });
  };
  const frame = () => {
    const d = drag.current;
    if (!d) return;
    if (d.active) {
      const r = d.scroller.getBoundingClientRect();
      const step = scrollStep(d.lastY, r.top, r.bottom);
      const before = d.scroller.scrollTop;
      if (step) d.scroller.scrollTop = before + step;
      if (d.scroller.scrollTop !== before) follow(d.lastY); // the list moved under the pointer: the landing place is worked out again
    }
    d.raf = requestAnimationFrame(frame);
  };
  const grab = (e, key, from) => {
    if (saving || drag.current || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const ul = list.current;
    const rows = [...ul.querySelectorAll('[data-card-row]')];
    const row = rows[from];
    let scroller = ul.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const d = {
      key, from, to: from, active: false, pointerId: e.pointerId, el: e.currentTarget, startY: e.clientY, lastY: e.clientY,
      rowTop: row.offsetTop, height: row.offsetHeight, listHeight: ul.offsetHeight, scroller: scroller ?? document.scrollingElement,
      grab: e.clientY - ul.getBoundingClientRect().top - row.offsetTop,
      otherMids: rows.filter((_, i) => i !== from).map((r) => r.offsetTop + r.offsetHeight / 2),
      onKey: (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stopDrag(false); } },
      onAbort: () => stopDrag(false), raf: 0,
    };
    drag.current = d;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    window.addEventListener('keydown', d.onKey, true);
    for (const name of ['blur', 'resize', 'orientationchange']) window.addEventListener(name, d.onAbort);
    d.raf = requestAnimationFrame(frame);
  };
  const dragged = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active) {
      if (Math.abs(e.clientY - d.startY) < 5) return; // a tap, or a tiny slip, is not a drag
      d.active = true;
    }
    follow(e.clientY);
  };
  const dropped = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (d.active) follow(e.clientY);
    stopDrag(true);
  };
  const lost = (e) => { if (drag.current && e.pointerId === drag.current.pointerId) stopDrag(false); };

  const move = (key, step) => {
    const from = order.indexOf(key);
    const to = from + step;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    setOrder(next);
    setHow('custom');
    setSaid(t('{label} is now {place} of {total}.', { label: by[key].label, place: to + 1, total: next.length }));
    moved.current = { key, step, to, last: next.length - 1 };
  };
  // After a move the focus stays on the same button of the card that moved; when that button is now off, it goes to the other one.
  useLayoutEffect(() => {
    const m = moved.current;
    if (!m) return;
    moved.current = null;
    const row = list.current?.querySelector(`[data-card-row="${m.key}"]`);
    if (!row) return;
    let want = m.step < 0 ? 'up' : 'down';
    if (want === 'up' && m.to === 0) want = 'down';
    if (want === 'down' && m.to === m.last) want = 'up';
    row.querySelector(`[data-move="${want}"]`)?.focus();
    row.scrollIntoView?.({ block: 'nearest' });
  }, [order]);

  const usualAgain = () => {
    stopDrag(false);
    setOrder([...usual]);
    setShown([...usual]);
    setHow('usual');
    setWide(USUAL_WIDE);
    setSized('usual');
    setProblem('');
    setSaid(t('Back to the usual order, with every card shown. Nothing changes until you save.'));
  };
  const save = async () => {
    if (saving) return;
    stopDrag(false);
    setSaving(true);
    setProblem('');
    try {
      const body = { hidden: order.filter((key) => !shown.includes(key)) };
      if (how === 'custom') body.order = order;
      else if (how === 'usual') body.order = [];
      if (sized === 'custom') body.wide = wide;
      else if (sized === 'usual') body.wide = null;
      const { data } = await axios.put('/api/home/cards', body);
      onDone(data);
    } catch (err) {
      setProblem(errorMessage(err, t("That didn't save. Try again.")));
      setSaving(false);
    }
  };
  const arrow = 'flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-life-200 text-lg leading-none text-life-700 hover:bg-life-50 disabled:opacity-40 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-700';
  return (
    <div className="space-y-3">
      <div className="text-sm text-gray-600 dark:text-life-100">
        <p>{canMove ? t('Check the cards you want. Drag them, or use the arrows, to put them in order.') : t('Check the cards you want.')}</p>
        <p>{t('Hiding a card deletes nothing.')}</p>
        {canSize && <p className="hidden md:block">{t('Wide takes a whole row and Normal takes half.')}</p>}
      </div>
      {canSize && (
        <div className="hidden flex-wrap items-center gap-x-2 md:flex" data-size-row>
          <p className="mr-auto min-w-0 text-sm font-medium text-gray-800 dark:text-life-50">{t("Don't forget")} <span className="block text-xs font-normal text-gray-600 dark:text-life-200">{t('Always at the top.')}</span></p>
          {sizeBox('forget', t("Don't forget"))}
        </div>
      )}
      <ul ref={list} className={`relative divide-y divide-life-100 dark:divide-life-700 ${view ? 'select-none' : ''}`}>
        {order.map((key, i) => {
          const c = by[key];
          const isDrag = view?.key === key;
          let shift = 0;
          if (view && !isDrag) {
            if (view.to > view.from && i > view.from && i <= view.to) shift = -view.height;
            else if (view.to < view.from && i >= view.to && i < view.from) shift = view.height;
          }
          const style = isDrag ? { transform: `translateY(${view.dy}px)` } : shift ? { transform: `translateY(${shift}px)` } : undefined;
          return (
            <li key={key} data-card-row={key} data-dragging={isDrag ? 'true' : undefined} style={style}
              className={`flex flex-wrap items-center gap-x-2 py-1 ${isDrag ? 'relative z-20 rounded-xl bg-card shadow-xl ring-2 ring-inset ring-life-600 dark:bg-life-800 dark:ring-life-200' : 'transition-transform duration-150 motion-reduce:transition-none motion-reduce:duration-0'}`}>
              {canMove && <span data-handle aria-hidden="true" onPointerDown={(e) => grab(e, key, i)} onPointerMove={dragged} onPointerUp={dropped} onPointerCancel={lost} onLostPointerCapture={lost} onContextMenu={(e) => e.preventDefault()}
                style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
                className={`flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-life-200 text-xl leading-none text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-700 ${isDrag ? 'cursor-grabbing' : 'cursor-grab'}`}>≡</span>}
              <label className="flex min-h-11 min-w-[11rem] flex-1 cursor-pointer items-start gap-3 py-1.5">
                <input type="checkbox" checked={shown.includes(key)} onChange={() => toggle(key)} aria-labelledby={`card-name-${key}`} aria-describedby={`card-about-${key}`} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
                <span className="min-w-0 break-words">
                  <span id={`card-name-${key}`} className="block text-sm font-medium text-gray-800 dark:text-life-50">{sayIt(c.label)}</span>
                  <span id={`card-about-${key}`} className="block text-xs text-gray-600 dark:text-life-200">{sayIt(c.about)}</span>
                </span>
              </label>
              {canSize && <span className={`hidden md:block ${canMove ? 'ml-[3.25rem]' : 'ml-auto'}`}>{sizeBox(key, sayIt(c.label))}</span>}
              {canMove && <span className="ml-auto flex gap-2">
              <button type="button" data-move="up" onClick={() => move(key, -1)} disabled={i === 0} aria-label={t('Move {label} up', { label: sayIt(c.label) })} className={arrow}><span aria-hidden="true">↑</span></button>
              <button type="button" data-move="down" onClick={() => move(key, 1)} disabled={i === order.length - 1} aria-label={t('Move {label} down', { label: sayIt(c.label) })} className={arrow}><span aria-hidden="true">↓</span></button>
              </span>}
            </li>
          );
        })}
      </ul>
      <p role="status" aria-live="polite" className="sr-only">{said}</p>
      <HowThisWorks>
        <p>{rich(t('You only get cards for the sections you use. Change those in Settings, under "{life}".'), { life: <Link to="/settings#life" className="underline">{t('What Life Is looks after')}</Link> })}</p>
        {onDevice() ? <p>{rich(t('Email is an outside service. Turn it on in Settings, under "{connections}".'), { connections: <Link to="/settings/connections" className="underline">{t('Connections')}</Link> })}</p> : <p>{rich(t('The weather and email are outside services. Turn them on in Settings, under "{connections}".'), { connections: <Link to="/settings/connections" className="underline">{t('Connections')}</Link> })}</p>}
        <p>{t('A card that is not in this list keeps its place, and stays hidden if you hid it, for when it comes back.')}</p>
      </HowThisWorks>
      {problem && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{problem}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {canMove ? <button type="button" onClick={usualAgain} disabled={saving} className={`${quietButtonClass} min-h-11`}>{t('Back to the usual')}</button> : <span />}
        <button type="button" onClick={save} disabled={saving} className={`${buttonClass} min-h-11`}>{saving ? t('Saving…') : t('Save')}</button>
      </div>
    </div>
  );
}
