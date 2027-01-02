import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BrowserRouter, HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Icon from './components/Icon';
import BrowserDemoNote from './components/BrowserDemoNote';
import axios from 'axios';
import Login from './pages/Login';
import Home from './pages/Home';
import PrivacyCheck from './pages/PrivacyCheck';
import WhatSends from './pages/WhatSends';
const FamilyScreen = lazyPage(() => import('./pages/FamilyScreen'));
const Recipes = lazyPage(() => import('./pages/Recipes'));
const RecipePage = lazyPage(() => import('./pages/Recipes').then((m) => ({ default: m.RecipePage })));
const Week = lazyPage(() => import('./pages/Week'));
const Groceries = lazyPage(() => import('./pages/Groceries'));
const SharedGroceries = lazyPage(() => import('./pages/SharedGroceries'));
const SharedChores = lazyPage(() => import('./pages/SharedChores'));
const Pantry = lazyPage(() => import('./pages/Pantry'));
const BatchPage = lazyPage(() => import('./pages/BatchPage'));
const Settings = lazyPage(() => import('./pages/Settings'));
const Things = lazyPage(() => import('./pages/Things'));
const KindsPage = lazyPage(() => import('./pages/Things').then((m) => ({ default: m.KindsPage })));
const PlacesPage = lazyPage(() => import('./pages/Things').then((m) => ({ default: m.PlacesPage })));
const Projects = lazyPage(() => import('./pages/Projects'));
const ProjectPage = lazyPage(() => import('./pages/Projects').then((m) => ({ default: m.ProjectPage })));
const Calendar = lazyPage(() => import('./pages/Calendar'));
const MediaPage = lazyPage(() => import('./pages/Media'));
const MediaTitlePage = lazyPage(() => import('./pages/Media').then((m) => ({ default: m.MediaTitlePage })));
const CheckedOutPage = lazyPage(() => import('./pages/Checkout'));
const StackPage = lazyPage(() => import('./pages/Checkout').then((m) => ({ default: m.StackPage })));
const HadItPage = lazyPage(() => import('./pages/Checkout').then((m) => ({ default: m.HadItPage })));
const BeforePage = lazyPage(() => import('./pages/Checkout').then((m) => ({ default: m.BeforePage })));
const Servers = lazyPage(() => import('./pages/Servers'));
const ListsPage = lazyPage(() => import('./pages/Lists'));
const ListPage = lazyPage(() => import('./pages/Lists').then((m) => ({ default: m.ListPage })));
const Mail = lazyPage(() => import('./pages/Mail'));
const Prices = lazyPage(() => import('./pages/Prices'));
const PlansPage = lazyPage(() => import('./pages/Plans'));
const PlanPage = lazyPage(() => import('./pages/Plans').then((m) => ({ default: m.PlanPage })));
const HolidaysPage = lazyPage(() => import('./pages/Holidays'));
const HolidayPage = lazyPage(() => import('./pages/Holidays').then((m) => ({ default: m.HolidayPage })));
const TripsPage = lazyPage(() => import('./pages/Trips'));
const TripPage = lazyPage(() => import('./pages/Trips').then((m) => ({ default: m.TripPage })));
const CatchLogPage = lazyPage(() => import('./pages/Trips').then((m) => ({ default: m.CatchLogPage })));
const PlacePage = lazyPage(() => import('./pages/Places').then((m) => ({ default: m.PlacePage })));
const InOut = lazyPage(() => import('./pages/InOut'));
const StickerLanding = lazyPage(() => import('./pages/Places').then((m) => ({ default: m.StickerLanding })));
const StickersPage = lazyPage(() => import('./pages/Places').then((m) => ({ default: m.StickersPage })));
const FillPlace = lazyPage(() => import('./pages/FillPlace'));
const RoomMap = lazyPage(() => import('./pages/RoomMap'));
const Thing = lazyPage(() => import('./pages/Thing'));
const Activities = lazyPage(() => import('./pages/Activities'));
const HomeReport = lazyPage(() => import('./pages/HomeReport'));
const GunList = lazyPage(() => import('./pages/GunList'));
const SharedThing = lazyPage(() => import('./pages/SharedThing'));
const WalkThrough = lazyPage(() => import('./pages/WalkThrough'));
const PetsPage = lazyPage(() => import('./pages/Pets'));
const PetPage = lazyPage(() => import('./pages/Pets').then((m) => ({ default: m.PetPage })));
const LicensesPage = lazyPage(() => import('./pages/Licenses'));
const HouseWishlistPage = lazyPage(() => import('./pages/HouseWishlist'));
const MetersPage = lazyPage(() => import('./pages/Meters'));
const MeterPage = lazyPage(() => import('./pages/Meters').then((m) => ({ default: m.MeterPage })));
const RentingPage = lazyPage(() => import('./pages/Renting'));
const RentingPrint = lazyPage(() => import('./pages/RentingPrint'));
const ManualPage = lazyPage(() => import('./pages/Manual'));
const HomeServicesPage = lazyPage(() => import('./pages/HomeServices'));
const PackingPage = lazyPage(() => import('./pages/Packing'));
const UpkeepPage = lazyPage(() => import('./pages/Upkeep'));
const JobPage = lazyPage(() => import('./pages/Upkeep').then((m) => ({ default: m.JobPage })));
const RoutinesPage = lazyPage(() => import('./pages/Routines'));
const MedicinesPage = lazyPage(() => import('./pages/Medicines'));
import { held } from './storeHold.js';
const CarePage = lazyPage(() => import('./pages/Care'));
const CareOnePage = lazyPage(() => import('./pages/Care').then((m) => ({ default: m.CareOnePage })));
const CareSheetPage = lazyPage(() => import('./pages/Care').then((m) => ({ default: m.CareSheetPage })));
const GardenPage = lazyPage(() => import('./pages/Garden'));
const PlantPage = lazyPage(() => import('./pages/Garden').then((m) => ({ default: m.PlantPage })));
const MeasuresPage = lazyPage(() => import('./pages/Measures'));
const DayCountsPage = lazyPage(() => import('./pages/DayCounts'));
const JottingsPage = lazyPage(() => import('./pages/Jottings'));
const LookBackPage = lazyPage(() => import('./pages/LookBack'));
const YearRecapPage = lazyPage(() => import('./pages/YearRecap'));
const PassItOnPage = lazyPage(() => import('./pages/PassItOn'));
const CheckupsPage = lazyPage(() => import('./pages/Checkups'));
const CheckInPage = lazyPage(() => import('./pages/CheckIn'));
const IncidentLogPage = lazyPage(() => import('./pages/IncidentLog'));
const IncidentPrintPage = lazyPage(() => import('./pages/IncidentPrint'));
const ChoreChart = lazyPage(() => import('./pages/ChoreChart'));
const CollectionPrint = lazyPage(() => import('./pages/CollectionPrint'));
const ThingStickersPage = lazyPage(() => import('./pages/ThingStickers').then((m) => ({ default: m.ThingStickersPage })));
const StickerMakerPage = lazyPage(() => import('./pages/StickerMaker').then((m) => ({ default: m.StickerMakerPage })));
const ThingStickerLanding = lazyPage(() => import('./pages/ThingStickers').then((m) => ({ default: m.ThingStickerLanding })));
const Money = lazyPage(() => import('./pages/Money'));
const GoalsPage = lazyPage(() => import('./pages/Budgeting').then((m) => ({ default: m.GoalsPage })));
const IncomePage = lazyPage(() => import('./pages/Budgeting').then((m) => ({ default: m.IncomePage })));
const SplitsPage = lazyPage(() => import('./pages/Splits'));
const YearPage = lazyPage(() => import('./pages/Budgeting').then((m) => ({ default: m.YearPage })));
const TagsPage = lazyPage(() => import('./pages/Tags'));
const TagPage = lazyPage(() => import('./pages/Tags').then((m) => ({ default: m.TagPage })));
const Connect = lazyPage(() => import('./pages/Connect'));
const DoAction = lazyPage(() => import('./pages/DoAction'));
import { LifeFirstRun } from './components/LifeAreas';
import Search from './components/Search';
import AccessNote from './components/AccessNote';
import TrialEndedDialog from './components/TrialEndedDialog';
import TrialStartDialog from './components/TrialStartDialog';
import UnlockedDialog from './components/UnlockedDialog';
import WhatsNewDialog from './components/WhatsNewDialog';
import { coversPath } from './trialParts';
import { ChatButton } from './components/Assistant';
import { clearChat } from './assistantChat';
import Art, { BarStripe } from './components/Art';
import { useHeadingTones } from './components/look';
import { ThemeRain } from './components/ThemeTouches';
import PageLoading from './components/PageLoading';
import { useKeyboardOpen } from './keyboard.js';
import { t } from './lang.js';
import { cardClass } from './components/ui';
import lazyPage from './lazyPage';
import { SignInKindContext, useHideWhatRefuses } from './components/signInKind';
import { asset, isBrowserDemo } from './browserDemo.js';
import { CoverScreen, IdleNotice, SignOutPending, useIdleGuard, usePanicKey } from './components/ScreenGuard';
import CookingView from './components/CookingView';
import QuickButtons from './components/QuickButtons';
import { clearWatchHome, startWatchHome } from './device/watchHome';
import { clearSentCard } from './sentCard';
import { WATCH_CHANGED, clearOldCooking, watchOn } from './device/watchCook';
import { clearSharePicture, markSessionExpired, setShareCovered, startShareCards } from './device/shareCards';
import { clearHomeWidget, startHomeWidget } from './device/homeWidget';
import { clearKept, heldRanOut, holdForSignOut, useHeldCooking, wipePlaces } from './cookingKeep';
import { IDLE_NOTICE, coverState, finishSignOut, hideNowOn, markSignOutPending, onOtherTabs, resetUse, setCoverState, shield, signOutPending, tellOtherTabs } from './screenGuard';
import { onDevice } from './where';
import { startTvSender } from './tvScreen.js';

/** The phone app keeping its own data, and the demo that runs in a browser: no sign-in, so Hide now only covers the screen. */
const deviceOnly = () => onDevice() || isBrowserDemo;

// The demo that runs in a browser as plain files keeps the page's address after a #, so a refresh works anywhere.
const Router = isBrowserDemo ? HashRouter : BrowserRouter;

axios.defaults.withCredentials = true;
// The server keeps time in UTC, so each request says what day it is here. Without it, something finished at
// nine in the evening would be dated tomorrow.
axios.interceptors.request.use((config) => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  config.headers['X-Local-Day'] = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return config;
});

// Life is… each section finishes the sentence, and has its own few pages.
// `word` is what Life Is calls the section inside (it is what people's choices are saved under, so it never
// changes); `shown` is the word people see; `icon` sits over the word in the bar along the bottom of a phone.
// In this order: what is on the calendar, what is cooking, what is in order, what is budgeted, what is entertaining.
// The third place in a tab is the older addresses that still open it (a part that now lives inside another page).
const SECTIONS = [
  // Everything with a date or a time to it. Measures sit inside Routines, Holidays and Trips inside Plans.
  { word: 'making', shown: 'on track', icon: 'date', home: '/calendar', owns: (path) => ['/calendar', '/look-back', '/pass-it-on', '/routines', '/day-counts', '/measures', '/medicines', '/care', '/checkups', '/check-in', '/incident-log', '/projects', '/plans', '/things/activities'].some((p) => path.startsWith(p)),
    tabs: [['/calendar', 'Calendar', ['/look-back', '/pass-it-on']], ['/routines', 'Routines', ['/day-counts', '/measures', '/medicines', '/care', '/checkups', '/check-in', '/incident-log']], ['/plans', 'Plans', ['/plans/holidays', '/plans/trips']], ['/projects', 'Projects'], ['/things/activities', 'Activities']] },
  { word: 'eating', shown: 'cooking', icon: 'recipe', home: '/week', owns: (path) => ['/week', '/groceries', '/pantry', '/prices'].includes(path) || path.startsWith('/recipes'),
    tabs: [['/week', 'Week'], ['/groceries', 'Groceries'], ['/recipes', 'Recipes'], ['/pantry', 'Pantry'], ['/prices', 'Prices']] },
  // Home services sit inside the House Manual, and Licenses inside Things.
  { word: 'keeping', shown: 'in order', icon: 'thing', home: '/manual', owns: (path) => (path.startsWith('/things') && !path.startsWith('/things/activities')) || path.startsWith('/manual') || path.startsWith('/garden'),
    tabs: [['/manual', 'House Manual', ['/manual/services', '/manual/meters']], ['/things/upkeep', 'Upkeep'], ['/things/pets', 'Pets'], ['/things/places', 'Places'], ['/things', 'Things', ['/things/wishlist', '/things/licenses', '/things/renting']], ['/garden', 'Garden']] },
  { word: 'spending', shown: 'budgeted', icon: 'bill', home: '/money', owns: (path) => path.startsWith('/money'), tabs: [['/money', 'This month'], ['/money/income', 'Income and bills'], ['/money/goals', 'Goals'], ['/money/splits', 'Splits'], ['/money/year', 'Year']] },
  { word: 'enjoying', shown: 'entertaining', icon: 'media', home: '/media', owns: (path) => path.startsWith('/media'),
    // The third place in a tab is the older addresses that still open it (the book shelves are now chips in the Collection).
    tabs: [['/media', 'Collection', ['/media/books', '/media/ebooks', '/media/audiobooks', '/media/out']], ['/media/lists', 'Lists'], ['/media/connections', 'Connections', ['/media/servers']]] },
];

// The tabs a household can turn off (Settings, "What Life Is shows"). A tab whose section is off is tucked away, never deleted:
// its page still opens from a saved link, and turning the section back on brings the tab back.
const TAB_FEATURE = { '/things': 'things', '/things/places': 'things', '/pantry': 'pantry', '/week': 'meals', '/recipes': 'meals', '/calendar': 'calendar', '/manual': 'manual' };

// A kid or a helper sees only some pages (the server holds the line, see server/src/kinds.ts; this only keeps the menu and the
// address bar honest). Anywhere else shows "This part is for adults" without asking the server for anything.
// A kid: the family's everyday parts. A helper: only what an adult shared with them (user.shares, each with the page it opens).
const KID_LINKS = [['/calendar', 'Calendar'], ['/plans', 'Plans'], ['/groceries', 'Groceries'], ['/week', 'Meals'], ['/recipes', 'Recipes'], ['/media', 'Collection'], ['/media/lists', 'Lists'], ['/things/upkeep', 'Chores'], ['/routines', 'Routines'], ['/day-counts', 'Day counts'], ['/things/pets', 'Pets'], ['/things/wishlist', 'House wishlist'], ['/manual', 'House manual']];
const HELPER_PAGES = { grocery: ['/groceries', 'Groceries'], chores: ['/things/upkeep', 'Chores'], routines: ['/routines', 'Routines'], manual: ['/manual', 'House manual'], pets: ['/things/pets', 'Pets'] };
const KID_NOT = ['/manual/services', '/manual/meters', '/plans/holidays', '/plans/trips', '/things/upkeep/chart', '/media/print'];
/** The pages a kid or a helper opens, as [address, name]. */
const pagesFor = (user) => (user.kind === 'helper'
  ? (user.shares ?? []).map((share) => HELPER_PAGES[share.key]).filter(Boolean)
  : KID_LINKS);
const reachableBy = (user, path) => {
  if (!user.kind || user.kind === 'adult' || path === '/') return true;
  const open = [...pagesFor(user).map(([to]) => to), ...(user.kind === 'kid' ? ['/pantry'] : []), '/settings'];
  return !KID_NOT.some((no) => path.startsWith(no)) && open.some((page) => path === page || path.startsWith(page + '/'));
};

/** Asks Life Is to end this session. Answers the HTTP status, or null when no answer came (a timeout is not an answer). */
const sendLogout = () => axios.post('/api/auth/logout', null, { timeout: 8000 }).then((r) => r.status, (err) => err?.response?.status ?? null);

export default function App() {
  const [auth, setAuth] = useState({ user: undefined, setupRequired: false });
  // Hide now: 'covered', or 'pending' (the server has not yet confirmed the sign-out), or nothing. Kept on this device, so a reload stays covered.
  const [cover, setCover] = useState(coverState);
  const [notice, setNotice] = useState('');
  const [hideOn, setHideOn] = useState(hideNowOn);
  // The person's idle time, kept with whose it is: it is never carried over to the next person.
  const [idle, setIdle] = useState({ id: null, minutes: 0 });
  // 'working': a sign-out is being finished on the server (no sign-in meanwhile). 'failed': it could not be, so nothing may say "signed out".
  const [out, setOut] = useState(() => (!deviceOnly() && signOutPending() ? 'working' : null));
  // What the sign-in page says about why, held until the server has confirmed the sign-out.
  const heldNotice = useRef('');
  // Counts every sign-out and every cover. An answer that was asked for before one of them is thrown away when it arrives.
  const generation = useRef(0);
  const authRef = useRef(auth); authRef.current = auth;
  const coverRef = useRef(cover); coverRef.current = cover;
  const check = useCallback(async () => {
    const mine = generation.current;
    try {
      const { data } = await axios.get('/api/auth/status', { quiet: true }) /* the sign-in page says it itself (offline) */;
      if (mine !== generation.current) return;
      // Life Is has just said this person is still signed in, and they weren't on this page before: their time starts now.
      // Without this, a missing time (a first visit, blocked storage) or an old one would sign them out at once. Opening or
      // reloading Life Is has always counted as use (its own requests move the server's last-seen), and the server still ends a
      // session that is past its own limit, whatever this page does.
      if (data.user && data.user.id !== authRef.current.user?.id) resetUse();
      setAuth({ user: data.user, setupRequired: data.setup_required, local: data.local, demo: data.demo ?? null, onDevice: Boolean(data.on_device), sso: data.sso ?? null });
    } catch {
      if (mine !== generation.current) return;
      setAuth({ user: null, setupRequired: false, offline: true });
    }
  }, []);

  /**
   * Finishes a sign-out on the server (one request for every path and every tab: see screenGuard.js). Only a confirmed one
   * clears the flag and lets the sign-in page say why; a failed one leaves the flag, and the person is told only that Life Is
   * could not be reached.
   */
  const finish = useCallback(async () => {
    setOut((was) => (was === 'failed' ? was : 'working'));
    const ok = await finishSignOut(sendLogout);
    if (ok) {
      setOut(null);
      setNotice(heldNotice.current); heldNotice.current = '';
      if (coverState()) { setCoverState('covered'); setCover((now) => (now ? 'covered' : now)); }
      else await check(); // whichever try it was: without this, the page could stay blank, or lose the demo's button
    } else setOut('failed');
    return ok;
  }, [check]);

  // At the start: a sign-out that was not confirmed is finished BEFORE anything is asked about who is signed in. Covered at
  // the start (it was hidden before): nothing is asked of the server until the person presses the button.
  useEffect(() => {
    if (coverState()) return;
    if (!deviceOnly() && signOutPending()) finish();
    else check();
  }, [check, finish]);
  // A name saved in Settings shows at once, without signing out.
  useEffect(() => { window.addEventListener('lifeis:name-changed', check); return () => window.removeEventListener('lifeis:name-changed', check); }, [check]);
  useEffect(() => {
    // Any "not logged in" answer (the session ran out) goes back to the login page.
    const id = axios.interceptors.response.use((r) => r, (err) => {
      if (err?.response?.status === 401 && !String(err.config?.url).startsWith('/api/auth/')) { markSessionExpired(); clearChat(); setAuth((a) => ({ ...a, user: null })); }   // an expired session keeps the Messages card notes waiting for a retry
      return Promise.reject(err);
    });
    return () => axios.interceptors.response.eject(id);
  }, []);
  // A sign-out that could not be finished is tried again: every 15 seconds, and when the connection or the tab comes back.
  useEffect(() => {
    if (out !== 'failed') return undefined;
    const again = () => { if (document.visibilityState !== 'hidden') finish(); };
    const timer = setInterval(again, 15_000);
    window.addEventListener('online', again); document.addEventListener('visibilitychange', again);
    return () => { clearInterval(timer); window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [out, finish]);

  // Signing out: here (nobody was using Life Is, or the Sign out button) or because another tab did. The page is covered
  // first, then drops everything it held in memory and shows the sign-in page, before anything can be drawn again. The
  // flag is written before the logout is sent. The page is not told it is signed out until the server says so.
  const endSession = useCallback((reason, { server = true, tell = true } = {}) => {
    const device = deviceOnly();
    shield.show();
    generation.current += 1;
    // Dishes being cooked stay on the screen after the idle sign-out (held in memory only). Any other way out clears them, and every place kept here.
    if (reason === 'idle') holdForSignOut(); else clearKept();
    wipePlaces(); clearChat(); clearSharePicture({ all: true });
    heldNotice.current = reason === 'idle' ? IDLE_NOTICE : '';
    if (server && !device) markSignOutPending();
    const waiting = !device && signOutPending();
    flushSync(() => { setAuth({ user: null, setupRequired: false }); setOut(waiting ? 'working' : null); setNotice(waiting ? '' : heldNotice.current); });
    document.title = 'Life Is';
    shield.hide();
    if (tell) tellOtherTabs(reason === 'idle' ? 'idle' : 'signout');
    if (waiting) finish(); else check();
  }, [check, finish]);
  const logout = useCallback(() => endSession('signout'), [endSession]);

  // Hide now. With a sign-in: cover, drop what is in memory, and sign out on the server (tried again until it is confirmed).
  // The phone app keeping its own data has no sign-in: it only covers.
  const putUpCover = useCallback((state, device) => {
    clearKept(); wipePlaces(); clearChat(); setShareCovered(true); clearSharePicture({ all: true });
    shield.show();
    generation.current += 1;
    flushSync(() => { setNotice(''); setCover(state); if (!device) setAuth({ user: null, setupRequired: false }); });
    document.title = 'Page';
    shield.hide();
  }, []);
  const hide = useCallback(() => {
    const device = deviceOnly();
    if (!device) markSignOutPending();
    setCoverState(device ? 'covered' : 'pending');
    putUpCover(device ? 'covered' : 'pending', device);
    tellOtherTabs('cover');
  }, [putUpCover]);
  useEffect(() => {
    if (!cover || deviceOnly()) return undefined;
    const again = () => { if (signOutPending() && document.visibilityState !== 'hidden') finish(); };
    again();
    const timer = setInterval(again, 30_000);
    window.addEventListener('online', again); document.addEventListener('visibilitychange', again);
    return () => { clearInterval(timer); window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [cover, finish]);
  /** The cover's one button. Answers false when the server could not be told and so nothing was uncovered. */
  const openCover = useCallback(async () => {
    if (!deviceOnly() && signOutPending() && !(await finish())) return false;
    setCoverState(null);
    setShareCovered(false);
    generation.current += 1;
    setNotice('');
    document.title = 'Life Is';
    setCover(null);
    setOut(null);
    setAuth({ user: undefined, setupRequired: false });
    check();
    return true;
  }, [check, finish]);
  // A sign-in (password, second step, passkey, demo, first account) starts the time afresh. Anything older in storage
  // must not sign the new person out at once.
  const signedIn = useCallback(() => { resetUse(); setNotice(''); check(); }, [check]);

  // Other tabs of this browser, and coming back to this one (a sleep, or the browser's memory of the page).
  useEffect(() => onOtherTabs((kind) => {
    if (kind === 'cover') {
      const state = coverState();
      if (state && !coverRef.current) putUpCover(state, deviceOnly());
    } else if (authRef.current.user && !coverRef.current) endSession(kind === 'idle' ? 'idle' : 'signout', { server: false, tell: false });
  }), [endSession, putUpCover]);
  useEffect(() => {
    const look = (event) => {
      if (document.visibilityState === 'hidden') return;
      const state = coverState();
      if (state && !coverRef.current) { putUpCover(state, deviceOnly()); return; }
      // A sign-out was started in another tab and not yet confirmed, and this tab never heard (or has not caught up): it is
      // cleared now, and joins the shared finish(). It can only be someone who signed in BEFORE that sign-out, because nobody
      // can sign in while one is pending, so it never ends a newer sign-in. It cannot cover a tab whose storage is blocked (the
      // flag is never shared), or a sign-out that was already confirmed (the flag is gone, and the next request says 401).
      if (!deviceOnly() && signOutPending() && authRef.current.user) { endSession('signout', { server: false, tell: false }); return; }
      // A page the browser kept in its memory comes back as it was left: covered until the server says it is still signed in.
      if (event?.persisted && !coverRef.current && !deviceOnly()) {
        shield.show();
        generation.current += 1;
        const settle = () => requestAnimationFrame(() => shield.hide());
        if (signOutPending()) finish().finally(settle);
        else check().finally(settle);
      }
    };
    window.addEventListener('pageshow', look); window.addEventListener('focus', look); document.addEventListener('visibilitychange', look);
    return () => { window.removeEventListener('pageshow', look); window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look); };
  }, [check, endSession, finish, putUpCover]);
  useEffect(() => {
    const sync = () => setHideOn(hideNowOn());
    window.addEventListener('lifeis:hide-changed', sync); window.addEventListener('storage', sync);
    return () => { window.removeEventListener('lifeis:hide-changed', sync); window.removeEventListener('storage', sync); };
  }, []);

  // Clearing the screen when nobody is using Life Is: only with a sign-in, and only when the person has a time set. The time
  // is asked for again, with longer waits and whenever the connection or the tab comes back, until there is an answer; the
  // last answer for this person is kept if a later ask fails.
  const userId = auth.user?.id ?? null;
  // Whenever nobody is signed in, or it is somebody else, no earlier chat is kept.
  useEffect(() => { clearChat(); }, [userId]);
  useEffect(() => {
    if (userId === null || auth.onDevice) { setIdle({ id: null, minutes: 0 }); return undefined; }
    let live = true; let got = false; let tries = 0; let timer = null;
    const load = () => {
      clearTimeout(timer);
      axios.get('/api/account', { headers: { 'X-Background': '1' } })
        .then(({ data }) => { if (live) { got = true; setIdle({ id: userId, minutes: Number(data.idle_minutes) || 0 }); } })
        .catch(() => { if (live && !got) { tries += 1; timer = setTimeout(load, Math.min(60_000, 2000 * 2 ** Math.min(tries, 5))); } });
    };
    const again = () => { if (!got && document.visibilityState !== 'hidden') load(); };
    load();
    window.addEventListener('lifeis:idle-changed', load);
    window.addEventListener('online', again); window.addEventListener('focus', again); document.addEventListener('visibilitychange', again);
    return () => {
      live = false; clearTimeout(timer);
      window.removeEventListener('lifeis:idle-changed', load);
      window.removeEventListener('online', again); window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again);
    };
  }, [userId, auth.onDevice]);
  const idleMinutes = idle.id !== null && idle.id === userId ? idle.minutes : 0;
  const guard = useIdleGuard({ enabled: userId !== null && !auth.onDevice && !cover, minutes: idleMinutes, onExpire: () => endSession('idle') });
  const keptCooking = useHeldCooking();
  // The screen kept after the idle sign-out clears itself after 4 hours with no touch.
  useEffect(() => {
    if (!keptCooking) return undefined;
    const look = setInterval(() => { if (heldRanOut()) clearKept(); }, 30_000);
    return () => clearInterval(look);
  }, [keptCooking]);
  // The copy for the Messages app is deleted whenever the signed-out screen shows, and while the cover is up (shareCards.js).
  const signedOutScreen = auth.user === null;
  useEffect(() => { setShareCovered(Boolean(cover)); }, [cover]);
  useEffect(() => { if (signedOutScreen || cover) clearSharePicture(); }, [signedOutScreen, cover]);
  // The last picture sent as a card (Android): when the app opens, and when someone signs in or out.
  useEffect(() => { clearSentCard(); }, [signedOutScreen]);
  // The watch and the Lock Screen too, also a timer still running there: a session that ran out while the app was closed never got to
  // empty them, and on a phone that keeps its own data Hide now signs nobody out.
  useEffect(() => { if (signedOutScreen || cover) clearWatchHome(); }, [signedOutScreen, cover]);
  // And the copy for the Home Screen widget (homeWidget.js).
  useEffect(() => { if (signedOutScreen || cover) clearHomeWidget(); }, [signedOutScreen, cover]);
  const hideShown = hideOn && !isBrowserDemo;
  usePanicKey(hideShown && userId !== null && !cover, hide);

  if (cover) return <CoverScreen device={deviceOnly()} onOpen={openCover} />;
  if (out === 'failed') return <SignOutPending onTry={finish} />;
  if (!auth.user && keptCooking) return <CookingView signedOut onDone={clearKept} />;
  if (auth.user === undefined) return <p className="opening" role="status">{t('Opening…')}</p>;
  if (!auth.user) return <Login setupRequired={auth.setupRequired} local={auth.local} offline={auth.offline} demo={auth.demo} sso={auth.sso} signedOutNotice={notice} waiting={out === 'working'} onDone={signedIn} />;

  // A family screen (a shared screen in the house) shows its own page and nothing else (pages/FamilyScreen.jsx).
  if (auth.user.kind === 'family') return <Suspense fallback={null}><FamilyScreen user={auth.user} onLogout={logout} /></Suspense>;

  return (
    <Router>
      <Shell user={auth.user} demo={Boolean(auth.demo)} onLogout={logout} onHide={hideShown ? hide : null} />
      {guard.warning && <IdleNotice lead={guard.lead} onStay={guard.stay} />}
    </Router>
  );
}

/**
 * Keeps --header-height at the header's real height, so a bar that stays in sight can stop just under it. The
 * height changes with the tabs, the size of the words, and how a phone is held.
 */
let headerWatch = null;
function measureHeader(header) {
  headerWatch?.disconnect();
  headerWatch = null;
  if (!header) return;
  const measure = () => document.documentElement.style.setProperty('--header-height', `${Math.ceil(header.getBoundingClientRect().height)}px`);
  measure();
  headerWatch = new ResizeObserver(measure);
  headerWatch.observe(header, { box: 'border-box' });
}

function Shell({ user, demo = false, onLogout, onHide = null }) {
  const typing = useKeyboardOpen();
  const { pathname } = useLocation();
  // What the person asked Life Is to look after decides which sections show. Until they answer, all do.
  const [life, setLife] = useState(null);
  const loadLife = useCallback(() => { axios.get('/api/life').then(({ data }) => setLife(data)).catch(() => {}); }, []);
  useEffect(() => { loadLife(); }, [loadLife]);
  // The Apple Watch's grocery list and today's meals (the iPhone app only; nothing happens anywhere else).
  const watchKind = user.kind ?? 'adult';
  // Only once the person turned the Apple Watch on in Settings; turning it off stops this, which empties the watch.
  const [watching, setWatching] = useState(watchOn);
  useEffect(() => { const look = () => setWatching(watchOn()); window.addEventListener(WATCH_CHANGED, look); return () => window.removeEventListener(WATCH_CHANGED, look); }, []);
  useEffect(() => (watching ? startWatchHome({ putAway: watchKind === 'adult', userId: user.id }) : undefined), [user.id, watchKind, watching]);
  useEffect(clearOldCooking, []);
  // The copy for the Messages app (the iPhone app only, and only when the person turned it on). Stopping deletes it.
  useEffect(() => startShareCards({ putAway: watchKind === 'adult', userId: user.id }), [user.id, watchKind]);
  // The Home Screen widget (the phone apps only, and only when the person turned it on). Stopping deletes its copy.
  useEffect(() => startHomeWidget(), [user.id]);
  // The TV screen: only an adult, only after they paired a TV and turned it on in Settings (tvScreen.js). Nothing happens otherwise.
  useEffect(() => (watchKind === 'adult' ? startTvSender() : undefined), [user.id, watchKind]);
  // The tab, and a screen reader, say which page this is: the page's own top heading, then the name.
  useEffect(() => {
    const name = () => {
      const h = document.querySelector('main h1');
      const part = document.querySelector('main [data-title-part]');
      const words = [h?.textContent.trim(), part?.textContent.trim()].filter(Boolean).join(': ');
      document.title = words ? `${words} · Life Is` : 'Life Is';
    };
    name();
    const main = document.querySelector('main');
    if (!main) return undefined;
    const watch = new MutationObserver(name);
    watch.observe(main, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [pathname]);
  const section = reachableBy(user, pathname) ? SECTIONS.find((s) => s.owns(pathname)) : undefined;
  // The new look (look.css) is on Home so far: its boxes lie on the page itself, with no sheet behind them.
  const page = useRef(null);
  const newLook = true;
  useHeadingTones(page, pathname === '/connect');
  const adult = !user.kind || user.kind === 'adult';
  // The quick buttons are a row on Home and one gold button in the bar everywhere else. Adults only, like search.
  const atHome = pathname === '/';
  const quickInBar = adult && !atHome;
  const opens = useCallback((to) => reachableBy(user, to), [user]);
  useHideWhatRefuses(user.kind ?? 'adult', pathname, opens);
  // The calendar ("planning") lives in "on track", so choosing it shows that.
  const off = new Set((life?.features ?? []).filter((f) => !f.on).map((f) => f.key));
  // A tab is tucked away while its section is off, unless that page is the one open right now.
  // (Things also owns /things/upkeep and the rest, so only a thing's own page, /things/12, counts as being on it.)
  const tabShown = (to) => !off.has(TAB_FEATURE[to]) || pathname === to || (to === '/things' ? /^\/things\/\d+/.test(pathname) : pathname.startsWith(to + '/'));
  // Where a section opens from the bottom bar and the menu: its first tab that is not tucked away.
  const homeOf = (s) => s.tabs.find(([to]) => tabShown(to) && reachableBy(user, to))?.[0] ?? s.home;
  const showing = SECTIONS.filter((s) => !life || life.sections.includes(s.word) || (s.word === 'making' && life.sections.includes('planning')) || s === section)
    .filter((s) => s === section || s.tabs.some(([to]) => tabShown(to)))
    .filter((s) => adult || s.tabs.some(([to]) => reachableBy(user, to)))
    .map((s) => ({ ...s, home: homeOf(s) }));
  // The Garden tab shows once gardening is checked in "What Life Is looks after" (or while a garden page is open).
  // A kid does not open Things, where an adult finds the house wishlist, so for them it is a tab of its own.
  const ownTabs = user.kind === 'kid' && section?.word === 'keeping' ? [...section.tabs, ['/things/wishlist', 'House wishlist']] : section?.tabs;
  const tabs = section ? ownTabs.filter(([to]) => tabShown(to)).filter(([to]) => (to !== '/garden' || pathname.startsWith('/garden') || life?.areas?.includes('gardening')) && reachableBy(user, to)) : [];
  const exact = (to) => ['/recipes', '/things', '/projects', '/media', '/calendar', '/money'].includes(to);
  // The page an AI app sends a person to stands alone, without the menu bar.
  if (pathname === '/connect') return <main className="safe-sides mx-auto max-w-5xl px-3 py-4"><Suspense fallback={<PageLoading />}><Connect /></Suspense></main>;
  return (
    <SignInKindContext.Provider value={user.kind ?? 'adult'}>
    <div className="min-h-screen">
      {/* The bar's color runs to both edges of the screen; what is on it, and the page, keep clear of the sides (safe-sides). */}
      {/* The bar and the stripe under it stay in sight together. The stripe sits close under the bar's last row. */}
      <header ref={measureHeader} className="safe-top sticky top-0 z-30 bg-life-bar text-white shadow-sm print:hidden">
        <ThemeRain />
        <div className="safe-sides">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-1 gap-y-1 px-3 pb-0.5 pt-3 sm:gap-x-3 sm:px-4 xl:max-w-6xl">
          {/* On Home from 768px up, Shop and Cook sit on this line beside "Life is home"; narrower, they take a second line.
              One line, always, on every other page: with the gold button in it, a long section word is cut short before anything drops to a second line.
              On a narrow phone the mark makes room for one more button, and with two more (Hide now) the mark stands for "Life is". */}
          <div className={`relative flex w-full min-w-0 items-center gap-x-1 sm:gap-x-3 ${atHome ? 'flex-wrap gap-y-1 md:flex-nowrap' : ''}`} data-bar-line>
          {/* The header reads as a sentence: "Life is busy". The last word is a button that drops the others down. */}
          <div className={`flex min-w-0 flex-1 items-center gap-x-1 sm:gap-x-2 ${atHome ? 'md:flex-none' : ''}`} data-life-sentence>
            <Link to="/" className="flex min-h-11 shrink-0 items-center gap-1.5 font-semibold text-white sm:gap-2">
              <img src={asset('mark-192.png')} alt="" className={`h-8 w-8 shrink-0 sm:h-9 sm:w-9 ${Boolean(onHide) !== quickInBar ? 'max-[399px]:hidden' : ''}`} /> <span className={`font-display text-base font-bold leading-none sm:text-lg ${onHide && quickInBar ? 'max-[429px]:sr-only' : ''}`}>{t('Life is')}</span> <Art slot="mark" className="-ml-0.5 h-6 w-6 max-[399px]:hidden" />
            </Link>
            <SectionMenu showing={showing} section={section} atHome={atHome} />
          </div>
          {/* One place in the page at every width, so turning the tablet never closes cooking mode. */}
          {adult && atHome && <QuickButtons onHome />}
          {quickInBar && <QuickButtons onHome={false} />}
          <div className="ml-auto shrink-0">{adult && <Search user={user} />}</div>
          {adult && <ChatButton onHome={pathname === '/'} path={pathname} />}
          {onHide && (
            <button type="button" onClick={onHide} aria-label={t('Hide now')} data-hide-now
              className="order-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-1 text-sm text-white/90 hover:bg-white/10 hover:text-white sm:px-2">{t('Hide')}</button>
          )}
          <NavLink to="/settings" aria-label={t('Settings')} className="order-2 inline-flex min-h-[44px] min-w-[32px] items-center justify-center text-sm text-white/90 hover:text-white hover:underline"><span className="hidden sm:inline">{t('Settings')}</span><span aria-hidden="true" className="sm:hidden"><Icon of="settings" size={22} /></span></NavLink>
          </div>
          {tabs.length > 1 && (
            <nav className="order-4 flex w-full min-w-0 flex-nowrap justify-between gap-0 overflow-x-auto sm:justify-start sm:gap-1" aria-label={t('Life is {word}', { word: t(section.shown ?? section.word) })}>
              {/* One row, always (owner, Nov 25, 2026): on a phone the five tabs share the width with less space around each. */}
              {tabs.map(([to, label, also = []]) => (
                <NavLink key={to} to={to} end={exact(to)} className={({ isActive }) => `flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-full px-2 py-1 text-[13px] font-medium sm:min-h-0 sm:px-3 sm:text-sm ${isActive || also.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ? 'bg-white/15 text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'}`}>{!adult && to === '/things/upkeep' ? t('Chores') : t(label)}</NavLink>
              ))}
            </nav>
          )}
        </div>
        </div>
        {/* The artwork's bands (plum, green, gold, orange) with the bar's brown between them. */}
        <BarStripe />
      </header>
      <div aria-hidden="true" className="side-strip print:hidden" />
      <div className="safe-sides">
      <main className={`mx-auto max-w-5xl px-3 min-[360px]:px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] ${newLook ? 'pt-2.5' : 'pt-4'} sm:px-4 sm:pb-4 xl:max-w-6xl print:pb-4`}>
        {/* The page is a sheet of frosted glass over the cream (or coffee), so everything on it reads clearly. Home has none. */}
        <div ref={page} data-look={newLook ? 'true' : undefined} data-flat={newLook ? '' : undefined} className={newLook ? '' : 'rounded-3xl bg-card/70 p-4 min-[360px]:p-5 shadow-xl shadow-life-800/10 ring-1 ring-life-200/70 backdrop-blur-md dark:bg-life-900/75 dark:shadow-black/30 dark:ring-life-700 sm:p-6'}>
        {demo && isBrowserDemo && <BrowserDemoNote />}
        {demo && !isBrowserDemo && (
          <p className="mb-4 rounded-xl bg-card/90 px-4 py-2.5 text-sm text-gray-700 shadow print:hidden dark:bg-life-800 dark:text-life-100" role="note" data-demo-banner>
            <strong className="text-life-700 dark:text-life-100">{t('Demo.')}</strong> {t('This household is made up, and everything is reset to the sample data each night. Try anything.')}
            {' '}{t('Things that reach outside (email, look-ups, sharing links) are turned off here.')} <a href="https://lifeis.living" className="underline">{t('About Life Is')}</a>
          </p>
        )}
        <AccessNote show={adult && coversPath(pathname)} pathname={pathname} />
        <TrialEndedDialog />
        <TrialStartDialog />
        <UnlockedDialog />
        <Suspense fallback={<PageLoading />}>
        {!reachableBy(user, pathname) ? <ForAdults /> : (
        <Routes>
          <Route path="/" element={adult ? <Home user={user} /> : <OtherKindsHome user={user} />} />
          <Route path="/recipes" element={<Recipes />} />
          <Route path="/recipes/:id" element={<RecipePage />} />
          <Route path="/week" element={<Week />} />
          <Route path="/groceries" element={adult ? <Groceries /> : <SharedGroceries user={user} />} />
          <Route path="/pantry" element={<Pantry />} />
          <Route path="/pantry/batch/:id" element={<BatchPage />} />
          <Route path="/prices" element={<Prices />} />
          <Route path="/things" element={<Things />} />
          <Route path="/things/kinds" element={<KindsPage />} />
          <Route path="/things/places" element={<PlacesPage />} />
          <Route path="/things/places/stickers" element={<StickersPage />} />
          <Route path="/things/places/:id" element={<PlacePage />} />
          <Route path="/things/places/:id/fill" element={<FillPlace />} />
          <Route path="/things/places/:id/in-out" element={<InOut />} />
          <Route path="/things/places/:id/map" element={<RoomMap />} />
          <Route path="/things/places/:id/walk" element={<WalkThrough />} />
          <Route path="/things/activities" element={<Activities />} />
          <Route path="/routines" element={<RoutinesPage />} />
          <Route path="/garden" element={<GardenPage />} />
          <Route path="/garden/:id" element={<PlantPage />} />
          <Route path="/measures" element={held('/measures') ? <Navigate to="/routines" replace /> : <MeasuresPage />} />
          <Route path="/day-counts" element={<DayCountsPage />} />
          <Route path="/jottings" element={<JottingsPage />} />
          <Route path="/look-back" element={<LookBackPage />} />
          <Route path="/look-back/year/:year" element={<YearRecapPage />} />
          <Route path="/pass-it-on" element={<PassItOnPage />} />
          <Route path="/medicines" element={held('/medicines') ? <Navigate to="/routines" replace /> : <MedicinesPage />} />
          <Route path="/care" element={held('/care') ? <Navigate to="/routines" replace /> : <CarePage />} />
          <Route path="/care/:id" element={held('/care') ? <Navigate to="/routines" replace /> : <CareOnePage />} />
          <Route path="/care/:id/sheet" element={held('/care') ? <Navigate to="/routines" replace /> : <CareSheetPage />} />
          <Route path="/checkups" element={held('/checkups') ? <Navigate to="/routines" replace /> : <CheckupsPage />} />
          <Route path="/check-in" element={held('/check-in') ? <Navigate to="/routines" replace /> : <CheckInPage />} />
          <Route path="/incident-log" element={<IncidentLogPage />} />
          <Route path="/incident-log/print" element={<IncidentPrintPage />} />
          <Route path="/things/upkeep" element={adult ? <UpkeepPage /> : <SharedChores user={user} />} />
          <Route path="/things/upkeep/chart" element={<ChoreChart />} />
          <Route path="/things/upkeep/:id" element={adult ? <JobPage /> : <Navigate to="/things/upkeep" replace />} />
          <Route path="/things/stickers" element={<ThingStickersPage />} />
          <Route path="/things/stickers/maker" element={<StickerMakerPage />} />
          <Route path="/things/report" element={<HomeReport />} />
          <Route path="/things/guns/print" element={<GunList />} />
          <Route path="/things/shared/:id" element={<SharedThing />} />
          <Route path="/things/packing" element={<PackingPage />} />
          <Route path="/manual" element={<ManualPage />} />
          <Route path="/privacy-check" element={<PrivacyCheck />} />
          <Route path="/what-this-app-sends" element={<WhatSends />} />
          <Route path="/manual/services" element={<HomeServicesPage />} />
          <Route path="/manual/meters" element={<MetersPage />} />
          <Route path="/manual/meters/:id" element={<MeterPage />} />
          <Route path="/things/wishlist" element={<HouseWishlistPage />} />
          <Route path="/things/licenses" element={<LicensesPage />} />
          <Route path="/things/renting" element={<RentingPage />} />
          <Route path="/things/renting/print" element={<RentingPrint />} />
          <Route path="/things/pets" element={<PetsPage />} />
          <Route path="/things/pets/:id" element={<PetPage />} />
          <Route path="/things/:id" element={<Thing />} />
          <Route path="/t/:code" element={<ThingStickerLanding />} />
          <Route path="/p/:code" element={<StickerLanding />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/mail" element={<Mail />} />
          <Route path="/plans" element={<PlansPage />} />
          <Route path="/plans/holidays" element={<HolidaysPage />} />
          <Route path="/plans/holidays/:id" element={<HolidayPage />} />
          <Route path="/plans/holidays/:id/:planId" element={<HolidayPage />} />
          <Route path="/plans/trips" element={<TripsPage />} />
          <Route path="/plans/trips/:id" element={<TripPage />} />
          <Route path="/plans/trips/:id/:planId" element={<TripPage />} />
          <Route path="/plans/trips/:id/catches/:planId" element={<CatchLogPage />} />
          <Route path="/plans/:id" element={<PlanPage />} />
          <Route path="/media" element={<MediaPage key="all" />} />
          <Route path="/media/books" element={<MediaPage key="books" library="books" />} />
          <Route path="/media/ebooks" element={<MediaPage key="ebooks" library="ebooks" />} />
          <Route path="/media/audiobooks" element={<MediaPage key="audiobooks" library="audiobooks" />} />
          <Route path="/media/print" element={<CollectionPrint />} />
          <Route path="/media/lists" element={<ListsPage />} />
          <Route path="/media/lists/:id" element={<ListPage />} />
          <Route path="/media/connections" element={<Servers />} />
          <Route path="/media/servers" element={<Servers />} />
          <Route path="/media/out" element={<CheckedOutPage />} />
          <Route path="/media/out/stack" element={<StackPage />} />
          <Route path="/media/out/before" element={<BeforePage />} />
          <Route path="/media/:id/history" element={<HadItPage />} />
          <Route path="/media/:id" element={<MediaTitlePage />} />
          <Route path="/tags" element={<TagsPage />} />
          <Route path="/tags/:id" element={<TagPage />} />
          <Route path="/money" element={<Money />} />
          <Route path="/money/year" element={<YearPage />} />
          <Route path="/money/goals" element={<GoalsPage />} />
          <Route path="/money/income" element={<IncomePage />} />
          <Route path="/money/splits" element={<SplitsPage />} />
          <Route path="/connect" element={<Connect />} />
          <Route path="/do/:id" element={<DoAction />} />
          <Route path="/settings" element={<Settings user={user} onLogout={onLogout} onLifeChanged={setLife} />} />
          <Route path="/settings/:group" element={<Settings user={user} onLogout={onLogout} onLifeChanged={setLife} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        )}
        </Suspense>
        </div>
      </main>
      </div>
      {/* Where a page puts its printouts: beside <main>, so the screen's own page holds only what is seen. */}
      <div id="print-root" />
      {/* Phones: the heart and "Life is" (Home) and the sections along the bottom, an icon over each word, always
          on screen and in reach of a thumb. Hidden from the sm breakpoint up, where the drop-down in the header does it. */}
      <nav aria-label={t('Home and sections')} className="safe-bottom safe-sides fixed inset-x-0 bottom-0 z-30 bg-life-bar text-white shadow-[0_-2px_8px_rgba(0,0,0,0.15)] sm:hidden print:hidden" hidden={typing}>
        <div className="flex px-2">
          <BarLink to="/" mark word={t('Life is')} current={pathname === '/'} />
          {showing.map((s) => <BarLink key={s.word} to={s.home} icon={s.icon} word={t(s.shown ?? s.word)} current={s.word === section?.word} />)}
        </div>
      </nav>
      <LifeFirstRun open={adult && !!life && life.areas === null} onDone={(data) => (data ? setLife(data) : loadLife())} />
      {/* Not in the demo: it starts over each night, so it would show again and again. */}
      {adult && !demo && pathname === '/' && <WhatsNewDialog ready={!!life && life.areas !== null} />}
    </div>
    </SignInKindContext.Provider>
  );
}

/** What a kid or a helper reaches is a short list: the page they see first. A helper's says what was shared and by whom. */
function OtherKindsHome({ user }) {
  const helper = user.kind === 'helper';
  const link = 'flex min-h-[44px] items-center rounded-xl bg-life-50 px-4 py-2 text-sm font-medium text-life-800 hover:bg-life-100 dark:bg-life-700 dark:text-life-50';
  return (
    <section className="space-y-4" data-other-home>
      <h1 className="font-display text-xl font-bold text-life-800 dark:text-life-50">{t('Hi {name}', { name: user.name })}</h1>
      {helper
        ? <p className="text-sm text-gray-700 dark:text-life-100">{t("You can look at what an adult shares with you, and check things off. You can't add, change or remove.")}</p>
        : <p className="text-sm text-gray-700 dark:text-life-100">{t('Here is what you can open. Money and the things adults keep private are not here.')}</p>}
      {helper && (user.shares ?? []).length === 0 && <p className="text-sm text-gray-700 dark:text-life-100" role="note">{t('Nothing has been shared with you yet. Ask an adult in the household.')}</p>}
      {helper ? (
        <ul className="space-y-2" aria-label={t('Shared with you')}>
          {(user.shares ?? []).map((share) => {
            const page = HELPER_PAGES[share.key];
            if (!page) return null;
            return (
              <li key={share.key} data-shared={share.key}>
                <Link to={page[0]} className={link}>{t(page[1])}</Link>
                <p className="px-1 pt-1 text-xs text-gray-600 dark:text-life-200">{share.by ? t('{name} shared this with you.', { name: share.by }) : t('An adult shared this with you.')}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={t('Where to go')}>
          {KID_LINKS.map(([to, label]) => <li key={to}><Link to={to} className={link}>{t(label)}</Link></li>)}
        </ul>
      )}
    </section>
  );
}

/** Shown in place of a page a kid or a helper may not open. */
function ForAdults() {
  return (
    <section className={`${cardClass} space-y-3`} role="note" data-for-adults>
      <h1 className="font-display text-xl font-bold text-life-800 dark:text-life-50">{t('This part is for adults')}</h1>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Ask an adult in your household if you need something from here.')}</p>
      <Link to="/" className="flex min-h-[44px] w-fit items-center rounded-xl border border-life-200 px-4 py-2 text-sm text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100">{t('Back to the start')}</Link>
    </section>
  );
}

/** "Life is ..." as a drop-down: the current section's word, and under it Home and the five sections. */
function SectionMenu({ showing, section, atHome }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  // Settings and Jottings belong to no section: a word of their own stands in, so the header never ends in a bare arrow.
  const word = section ? (section.shown ?? section.word) : atHome ? 'home' : pathname.startsWith('/settings') ? 'Settings' : pathname === '/jottings' ? 'jotting' : '';
  const row = (current) => `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-1 font-display text-lg font-bold ${current ? 'bg-avocado-100 text-avocado-800' : 'text-white hover:bg-white/15'}`;
  return (
    <div ref={box} className="relative min-w-0">
      <button type="button" aria-haspopup="true" aria-expanded={open} aria-label={word ? undefined : t('Choose a section')} onClick={() => setOpen((o) => !o)}
        className="flex min-h-[44px] max-w-full items-center gap-1 rounded-lg px-0.5 font-display text-base font-bold leading-none text-avocado-100 hover:text-white sm:text-lg">
        {word && <span className="truncate py-1 underline decoration-dotted decoration-2 underline-offset-4">{t(word)}</span>}
        <svg aria-hidden="true" viewBox="0 0 10 6" className={`h-2 w-3 shrink-0 fill-current transition-transform ${open ? 'rotate-180' : ''}`}><path d="M0 0h10L5 6z" /></svg>
      </button>
      {open && (
        <nav aria-label={t('Sections')} className="absolute left-0 top-full z-40 mt-1 w-56 max-w-[calc(100vw-2rem)] rounded-2xl bg-life-bar p-2 text-white shadow-xl ring-1 ring-white/20">
          <p className="px-3 pb-1 pt-1 text-sm text-white/70">{t('Life is …')}</p>
          <Link to="/" aria-current={atHome ? 'page' : undefined} className={row(atHome)}><Icon of="home" size={22} /><span>{t('home')}</span></Link>
          {showing.map((s) => (
            <Link key={s.word} to={s.home} aria-current={s.word === section?.word ? 'page' : undefined} className={row(s.word === section?.word)}><Icon of={s.icon} size={22} /><span>{t(s.shown ?? s.word)}</span></Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/** One place in the bar along the bottom of a phone: an icon (or the heart) over its word, at least 56px tall. */
function BarLink({ to, icon, mark = false, word, current }) {
  return (
    <Link to={to} aria-current={current ? 'page' : undefined}
      className={`flex min-h-[56px] min-w-max flex-1 flex-col items-center justify-center gap-0.5 px-0 pt-1.5 pb-1 text-[11px] font-semibold leading-tight ${current ? 'text-avocado-100' : 'text-white/80 hover:text-white'}`}>
      <span className={`flex h-7 w-11 items-center justify-center rounded-full ${current ? 'bg-avocado-100 text-avocado-800' : ''}`}>
        {mark ? <img src={asset('mark-192.png')} alt="" className="h-6 w-6" /> : <Icon of={icon} size={20} />}
      </span>
      <span className="whitespace-nowrap tracking-tight">{word}</span>
    </Link>
  );
}
