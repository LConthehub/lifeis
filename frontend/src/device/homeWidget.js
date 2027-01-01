/**
 * The Home Screen widget on an iPhone, an iPad or an Android phone, from the pages' side: what is for dinner this week and
 * what is still to buy. The widget is drawn by the phone, with Life Is closed, so it can't open the encrypted database.
 * Life Is hands it a small plain copy instead ("the picture"), kept on the phone in the app's own space: the App Group on
 * Apple devices (LifeIsWidget.swift writes it, ios/App/CookingNow/HomeWidget.swift reads it), the app's private settings
 * on Android (LifeIsWidget.java and HomeWidget.java).
 *
 * The copy is not locked, and anyone who sees the Home Screen can read it, so it is made ONLY while the person has
 * "Widgets" on in Settings. That switch is off until then and kept per phone. Turning it off, signing out and Hide now
 * delete the copy. Nothing is sent anywhere.
 *
 * What is in it, and only what the signed-in person is already shown: the next 7 days' dinners (names only), how many
 * lines are still to buy with the first 20 of them, the widget's words in the app's language, and the theme's colors.
 * A week of dinners is enough for the widget to move to the next day by itself at midnight.
 *
 * When it is made again: the app opens, comes to the front or is left; a moment after something changes in the kitchen;
 * and when the theme changes. A change someone else in the household makes reaches the widget the next time Life Is is
 * opened on this phone. A picture from an earlier day says which day it is from.
 *
 * In a browser a walk-through can hand in a stand-in for the plugin as window.lifeisTryWidget (setPicture, clear, status, pin).
 */
import axios from 'axios';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { CARD_LOOKS } from '../cardLooks.js';
import { dateLocale, t } from '../lang.js';
import { LOOK_CHANGED } from './watchCook.js';

export const HOME_WIDGET = {
  sends: "Life Is keeps a copy of this week's dinners and what is still to buy on this phone, for the widget to show. Anyone who can see your Home Screen can read it. Nothing is sent anywhere.",
};

const KEY = 'lifeis.homeWidget';
const CHANGED = 'lifeis-home-widget';
const DAYS = 7;
const MOST_LINES = 20;
const ONE_MINUTE = 60_000;
const ONE_HOUR = 60 * ONE_MINUTE;
const SOON = 1200;   // a run of checks in the store makes one new picture, not one each

const standIn = () => (typeof window !== 'undefined' && !Capacitor.isNativePlatform() ? window.lifeisTryWidget : undefined);
let plugin = null;
function link() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!Capacitor.isNativePlatform()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsWidget');
  return plugin;
}

/** Whether this is a phone app (or a walk-through's stand-in), where there are widgets at all. */
export const homeWidgetOffered = () => Boolean(link());

/** Whether the person has turned widgets on, on this phone. */
export function homeWidgetOn() {
  try { return homeWidgetOffered() && localStorage.getItem(KEY) === 'on'; } catch { return false; }
}

/** { available, canPin }: whether this phone can show the widget, and whether Life Is may offer to add it (Android). */
export async function homeWidgetStatus() {
  try { return { available: false, canPin: false, ...(await link()?.status()) }; } catch { return { available: false, canPin: false }; }
}

/** Android only: the phone asks the person whether to put the widget on the Home Screen. */
export async function pinHomeWidget() {
  try { await link()?.pin(); } catch { /* the person can still add it by hand */ }
}

// Counts up whenever the copy is deleted, so a picture still being made then is thrown away.
let epoch = 0;

/** Deletes the copy. The widget goes back to saying how to turn it on. */
export async function clearHomeWidget() {
  epoch += 1;
  try { await link()?.clear(); } catch { /* nothing was kept */ }
}

export function setHomeWidgetOn(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { return; /* storage closed: stays off */ }
  if (!on) clearHomeWidget();
  window.dispatchEvent(new Event(CHANGED));
}

const cut = (words, most) => { const s = String(words ?? '').replace(/\s+/g, ' ').trim(); const all = [...s]; return all.length > most ? `${all.slice(0, most - 1).join('')}…` : s; };
const pad = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The widget's words, in the app's language. {n} is filled in on the phone. */
const words = (now) => ({
  dinner: t('Dinner'),
  tomorrow: t('Tomorrow: {dinner}', { dinner: '{dinner}' }),
  noDinner: t('No dinner planned'),
  groceries: t('Groceries'),
  toBuy: t('{n} to buy', { n: '{n}' }),
  nothing: t('Nothing to buy.'),
  more: t('and {n} more', { n: '{n}' }),
  from: t('From {day}', { day: now.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) }),
  old: t('Open Life Is to bring this up to date.'),
});

/** The theme's colors for the widget, light and dark, and which of the two to use ("system" goes with the phone). */
function look() {
  let mode = 'system';
  try { const c = localStorage.getItem('lifeis.theme'); if (c === 'light' || c === 'dark') mode = c; } catch { /* as the phone is set */ }
  const theme = CARD_LOOKS[document.documentElement.getAttribute('data-theme')] ?? CARD_LOOKS.classic;
  const colors = ({ page, text, title, head }) => ({ page, text, title, head });
  return { mode, light: colors(theme.light), dark: colors(theme.dark) };
}

/**
 * The picture, from the meal plan (GET /api/kitchen/plan) and the grocery list (GET /api/kitchen/grocery). Either may be
 * null (a helper who may not see it): that part is then left out.
 */
export function widgetPicture(plan, grocery, now = new Date()) {
  const days = Array.from({ length: DAYS }, (_, i) => dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  const dinners = Array.isArray(plan) ? days.map((day) => ({
    day,
    dinner: cut([...new Set(plan.filter((m) => m.day === day && m.meal === 'dinner' && !m.any_time).map((m) => String(m.recipe_title || m.title || '').trim()).filter(Boolean))].join(', '), 90),
  })) : null;
  const open = Array.isArray(grocery) ? grocery.filter((g) => !g.done && String(g.label ?? '').trim()) : null;
  return {
    v: 1,
    at: now.getTime(),
    day: days[0],
    ...(dinners ? { dinners } : {}),
    ...(open ? { buy: { count: open.length, lines: open.slice(0, MOST_LINES).map((g) => cut(g.amount ? `${g.label} (${g.amount})` : g.label, 60)) } } : {}),
    words: words(now),
    look: look(),
  };
}

// Requests that can change a dinner or the list. Everything else leaves the widget alone.
const TOUCHES = /^\/?api\/(kitchen|shopping|trash|cooking|assistant|device)\b/;

/**
 * Keeps the widget up to date for the signed-in person. Call it once; it gives back how to stop, which deletes the copy.
 * With the switch off nothing is read or written, and a copy left from before is deleted.
 */
export function startHomeWidget() {
  if (!link()) return () => {};
  let stopped = false;
  let lastAt = 0;
  let lastText = '';
  let waiting = null;
  const live = () => !stopped && homeWidgetOn();
  const quietly = (params) => ({ headers: { 'X-Background': '1' }, quiet: true, ...(params ? { params } : {}) });
  // A refusal (this person may not see it) is null: that part is left out. Anything else stops here, and the last picture stays.
  const read = async (address, params) => {
    try { return (await axios.get(address, quietly(params))).data; } catch (problem) {
      if ([403, 404].includes(problem?.response?.status)) return null;
      throw problem;
    }
  };

  async function refresh() {
    clearTimeout(waiting); waiting = null;
    if (!live()) return;
    const mine = epoch;
    const now = new Date();
    let plan; let grocery;
    try { [plan, grocery] = await Promise.all([read('/api/kitchen/plan', { start: dayText(now), days: DAYS }), read('/api/kitchen/grocery')]); } catch { return; }
    if (!live() || mine !== epoch) return;
    const picture = widgetPicture(plan, grocery, now);
    const text = JSON.stringify({ ...picture, at: 0 });
    // The phone limits how often a widget may be drawn again, so the same picture is not handed over twice in an hour.
    if (text === lastText && Date.now() - lastAt < ONE_HOUR) return;
    try { await link().setPicture({ picture: JSON.stringify(picture) }); lastText = text; lastAt = Date.now(); } catch { /* no widget on this phone */ }
  }
  const soon = () => { clearTimeout(waiting); waiting = setTimeout(refresh, SOON); };
  const switched = () => { lastText = ''; refresh(); };
  // Leaving the app is the moment the widget is about to be looked at.
  const seen = () => { refresh(); };
  const heard = axios.interceptors.response.use((answer) => {
    if (live() && (answer.config?.method ?? 'get').toLowerCase() !== 'get' && TOUCHES.test(String(answer.config?.url))) soon();
    return answer;
  });
  document.addEventListener('visibilitychange', seen);
  window.addEventListener(CHANGED, switched);
  window.addEventListener(LOOK_CHANGED, soon);
  if (homeWidgetOn()) refresh(); else clearHomeWidget();
  return () => {
    stopped = true;
    clearTimeout(waiting);
    axios.interceptors.response.eject(heard);
    document.removeEventListener('visibilitychange', seen);
    window.removeEventListener(CHANGED, switched);
    window.removeEventListener(LOOK_CHANGED, soon);
    clearHomeWidget();
  };
}
