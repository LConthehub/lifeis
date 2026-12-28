import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import ArrangeAisles from '../components/ArrangeAisles';
import PasteList from '../components/PasteList';
import ScanNote from '../components/ScanNote';
import { useSignInKind } from '../components/signInKind';
import Scanner from '../components/Scanner';
import ShareList from '../components/ShareList';
import { GroceryCard, cardsOffered } from '../components/SendCard';
import TripCard from '../components/TripCard';
import { FoodDatalist, useFoodSuggestions } from '../components/FoodSuggestions';
import { lookUpProduct } from '../components/productLookup';
import { readPriceTag } from '../components/priceTag';
import { SnapChoice, SnapTag, SNAP_NOTE } from '../components/SnapTag';
import { AllergyLine, CheckLabelNote, LabelCheck, useAllergyStatus } from '../components/Allergies';
import { mealNames, typedMeals } from '../components/TypedMeals';
import { useFeatureGate } from '../components/PaidGate';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, fromDateInput, toDateInput, MoreTools } from '../components/ui';
import { dateLocale, plural, t, said as sayIt } from '../lang.js';
import { saidAmount } from '../saidThings.js';
import { rich } from '../components/Rich';
import { photoHandoff } from '../photoHandoff';
import { PhotoKindLine } from '../components/PhotoChoice';
import { receiptGaps } from '../components/receiptGaps';
import NoteText from '../components/NoteText';
import { findOnList } from '../findOnList.js';

/** The pantry's note about a line comes from Life Is in English; it is only shown, so it is put into words here. */
const homeNote = (note) => {
  const amount = /^You have (.+) at home$/.exec(note ?? '');
  return amount && amount[1] !== 'some' ? t('You have {amount} at home', { amount: saidAmount(amount[1]) }) : t(note);
};
/** The parts of a split receipt are named by Life Is in English. Shown translated; saved as they came. */
const partName = (p) => (p.key.startsWith('project:') ? t('{name} supplies', { name: p.label.replace(/ supplies$/, '') }) : t(p.label));

/** Cents as money: 349 is $3.49. */
const money = (cents, sign) => `${sign}${(cents / 100).toFixed(2)}`;
/** What was typed as a price, in cents; null when it isn't one. "3.49", "3,49" and "$3.49" are all 349. */
const centsOf = (typed) => {
  const tidy = String(typed).replace(/[^\d.,]/g, '').replace(',', '.');
  const value = Number.parseFloat(tidy);
  return tidy && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
};
/**
 * What to say when a treat goes into the buggy and the treat money is used up, from the money before and after. Nothing is blocked:
 * the treat goes in either way. Empty when no treat was added, or when there is still treat money left.
 */
const treatNote = (before, after, label, sign) => {
  const was = before.trip; const now = after.trip;
  if (now.treat_cents === null || now.treat_spent_cents <= was.treat_spent_cents || now.treat_left_cents > 0) return '';
  const over = now.treat_left_cents < 0 ? ` ${t('Treats are {amount} over.', { amount: money(-now.treat_left_cents, sign) })}` : '';
  const name = label ? label.charAt(0).toUpperCase() + label.slice(1) : label;
  return was.treat_left_cents <= 0 ? `${t('Treat money is used up. {name} goes in anyway.', { name })}${over}` : `${t('{name} uses up the treat money. It goes in anyway.', { name })}${over}`;
};
const shortDay = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const weekDay = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
/** "For Tamale pie on Tue, Dec 23", and how many more meals need it. Today's and earlier meals say so. */
const forMeals = (meals) => {
  const first = meals[0];
  const today = toDateInput(new Date());
  const when = first.day === today ? t('today') : first.day < today ? t('planned {day}', { day: shortDay(first.day) }) : t('on {day}', { day: weekDay(first.day) });
  const more = meals.length - 1;
  return `${t('For {meal} {when}', { meal: first.title || t(first.meal), when })}${more > 0 ? plural(more, ', and {n} more meal', ', and {n} more meals') : ''}`;
};
const couponWorth = (c, sign) => (c.percent_off !== null ? t('{n}% off', { n: c.percent_off }) : t('{amount} off', { amount: money(c.cents_off, sign) }));
const dealWorth = (d, sign) => (d.percent_off !== null ? t('{n}% off', { n: d.percent_off }) : t('{amount} off', { amount: money(d.cents_off, sign) }));
const runsOut = (c) => (c.days_left === null ? null : c.days_left < 0 ? t('ran out') : c.days_left === 0 ? t('last day today') : c.days_left === 1 ? t('runs out tomorrow') : t('until {day}', { day: shortDay(c.expires_on) }));

/**
 * The grocery list, by aisle, with what things cost as you shop. Ticking something off puts it in the pantry.
 *
 * Two things can come in the address. `?shop=1` (the Shop button) is the list ready for the store: the stores to tap, the
 * find box and the lines, and nothing else until Done. `?find=milk` (an answer in the top search) opens with the find box filled in.
 */
export default function Groceries() {
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const shopping = params.get('shop') === '1';
  const asked = params.get('find') ?? '';
  const [find, setFind] = useState(asked);
  useEffect(() => { if (asked) setFind(asked); }, [asked]);
  const [wholeList, setWholeList] = useState(false);   // while shopping: every store's lines, not only this one's
  // What was looked for leaves the address with it, so going back or a reload does not bring it up again.
  const lookFor = (words) => { setFind(words); if (params.has('find')) setParams((was) => { const next = new URLSearchParams(was); next.delete('find'); return next; }, { replace: true }); };
  const adult = useSignInKind() === 'adult'; // scanning a note adds to-dos and groceries, which only an adult may
  const [items, setItems] = useState(null);
  const [home, setHome] = useState([]);              // what the pantry already has of what is on the list: [{ id, note }]
  const [again, setAgain] = useState(0);             // changes when a trip was just written down, so its card is fetched
  const [shop, setShop] = useState(null);
  const [text, setText] = useState('');
  const suggested = useFoodSuggestions(text);
  const [typed, setTyped] = useState({});           // prices being typed, by line
  const [sizes, setSizes] = useState({});           // sizes being typed, by line
  const [putAway, setPutAway] = useState(true);
  const [treatSay, setTreatSay] = useState('');      // said when a treat goes in and the treat money is used up
  const [laterText, setLaterText] = useState('');
  const [nextOpen, setNextOpen] = useState(false);     // the empty next-trip list stays a single row until someone asks for it
  const [needs, setNeeds] = useState([]);              // for each line still to get: the planned meals that need it, and whether it looks left over
  const [noStorePick, setNoStoreOpen] = useState(null); // with only this store shown: whether the lines with no store are unfolded
  const noStoreOpen = noStorePick ?? shopping;         // they can be got here too, so while shopping they start unfolded
  // How the list is laid out: by aisle, or by the store each thing is got at. Remembered on this device.
  const [byPicked, setBy] = useState(() => { try { return window.localStorage.getItem('grocery-by') === 'shop' ? 'shop' : 'aisle'; } catch { return 'aisle'; } });
  const by = shopping ? 'aisle' : byPicked;            // in the store, the order to walk it in
  // By store: whether to show only where you are (with what can be got anywhere). Remembered on this device.
  const [justHere, setJustHere] = useState(() => { try { return window.localStorage.getItem('grocery-just-here') === '1'; } catch { return false; } });
  const onlyHere = (on) => { setJustHere(on); try { window.localStorage.setItem('grocery-just-here', on ? '1' : '0'); } catch { /* remembered for this visit only */ } };
  const layOut = (how) => { setBy(how); try { window.localStorage.setItem('grocery-by', how); } catch { /* remembered for this visit only */ } };
  // While shopping, prices and the running total stay out of the way until asked for (remembered on this device).
  const [showPrices, setShowPrices] = useState(() => { try { return window.localStorage.getItem('shop-prices') === '1'; } catch { return false; } });
  const togglePrices = () => { const on = !showPrices; setShowPrices(on); try { window.localStorage.setItem('shop-prices', on ? '1' : '0'); } catch { /* remembered for this visit only */ } };
  const [modal, setSheet] = useState(null);
  // In the phone app after the trial: the list, checking off and SNAP stay free. What opens one of these sheets gets the
  // short note about the unlock instead. Adding to a trip or a price then would be refused, so nothing is typed in vain.
  const gate = useFeatureGate();
  const setModal = (m) => {
    const name = !m ? null : m.tagNew || m.tag || m.price ? t('Keeping prices') : m.scan || m.lineScan ? t('Scanning groceries') : m.money ? t('A budget for the trip')
      : m.trip !== undefined ? t('Adding up a trip') : m.arrange ? t('Sorting by store') : m.coupon || m.book ? t('Keeping coupons and deals') : null;
    if (name) gate.run(name, () => setSheet(m))(); else setSheet(m);
  };
  // The photo handoff below is set up once, so it reaches this visit's setModal (and whether the trial has ended) through here.
  const openSheet = useRef(setModal);
  openSheet.current = setModal;
  const [message, setMessage] = useState(state?.added != null
    ? `${plural(state.added, "{n} item from the week's meals.", "{n} items from the week's meals.")}${state.check?.length ? ` ${t("You have some {foods}: check there's enough.", { foods: state.check.join(', ') })}` : ''}` : '');
  const [next, setNext] = useState({ items: [], likely_day: '', cold_last: true, unavailable: true });   // the next-trip list, and whether cold food goes last
  const loadNext = useCallback(() => axios.get('/api/kitchen/next-trip').then(({ data }) => setNext(data)).catch(() => {}), []);
  const [wish, setWish] = useState({ people: [], unavailable: true });   // gift wishlists, one for each person (adults only)
  const loadWish = useCallback(() => axios.get('/api/wishlist').then(({ data }) => setWish(data)).catch(() => setWish({ people: [], unavailable: true })), []);
  const loadShop = useCallback(() => axios.get('/api/shopping').then(({ data }) => setShop(data)).catch(() => {}), []);
  const loadHome = useCallback(() => axios.get('/api/kitchen/grocery/at-home').then(({ data }) => { setHome(data); return data; }).catch(() => []), []);
  const loadNeeds = useCallback(() => axios.get('/api/kitchen/grocery/needs').then(({ data }) => setNeeds(data)).catch(() => setNeeds([])), []);
  const load = useCallback(() => { axios.get('/api/kitchen/grocery').then(({ data }) => setItems(data)).catch(() => setItems((shown) => shown ?? [])) /* a lost connection leaves the list as it was */; loadShop(); loadHome(); loadNext(); loadWish(); loadNeeds(); }, [loadShop, loadHome, loadNext, loadWish, loadNeeds]);
  useEffect(() => { load(); }, [load]);
  // Meals from today on that were typed in by name. They put nothing on the list, and an empty list says so.
  const [noRecipe, setNoRecipe] = useState([]);
  useEffect(() => {
    const today = toDateInput(new Date());
    axios.get('/api/kitchen/plan', { params: { start: today, days: 14 } }).then(({ data }) => setNoRecipe(typedMeals(data))).catch(() => setNoRecipe([]));
  }, []);
  const [allergy, loadAllergy] = useAllergyStatus();
  // A photo picked in the Ask box: a receipt opens the receipt reader, a note opens Scan a note, each with that photo already
  // being read on this device. Held in memory only (photoHandoff.js). With one store holding what was checked off, that store is used.
  useEffect(() => {
    const offered = async (kind, fresh) => {
      const n = fresh ? Date.now() : undefined;     // a photo given while this page is open starts a new reader
      if (kind === 'note') { openSheet.current({ scanNote: true, n }); return; }
      if (kind !== 'receipt') return;
      let store = '';
      try {
        const done = ((await axios.get('/api/shopping')).data.stops || []).filter((x) => x.done > 0);
        if (done.length === 1) store = done[0].store || '';
      } catch { /* the store is only a help; the reader asks for it */ }
      openSheet.current({ trip: store, n });
    };
    if (photoHandoff.has('receipt')) offered('receipt', false); else if (photoHandoff.has('note')) offered('note', false);
    return photoHandoff.listen((kind) => offered(kind, true));
  }, []);
  if (!items || !shop) return null;

  const sign = shop.currency;
  const lineOf = (g) => shop.lines.find((l) => l.id === g.id) || { price_cents: null, saved_cents: 0, deal: null, size: '', assumed: false, last: null, coupons: [], usual_store: null, usual_size: '', likely_store: null, moved_to: null, store: null, estimate_cents: null, cheaper: null, taxable: false, treat: false, off_budget: false, snap: null, snap_fix: null, snap_food: false };
  const add = async (e, label = text) => {
    e?.preventDefault();
    try {
      const before = new Set(items.map((g) => g.id));
      const { data } = await axios.post('/api/kitchen/grocery', { label });
      setItems(data); setText(''); loadShop(); loadAllergy();
      // Said right away, and nothing is blocked: the line is on the list either way.
      const have = await loadHome();
      const fresh = data.find((g) => !before.has(g.id));
      const said = fresh && have.find((h) => h.id === fresh.id);
      setMessage(said ? `${fresh.label}: ${homeNote(said.note)}.` : '');
    } catch (err) { setMessage(errorMessage(err, t("Couldn't add it"))); }
  };
  const price = async (g, cents, assumed = false, size = null) => {
    if (gate.ended) { loadShop(); return null; }       // checking off is free for good: it must not stumble over the price
    try { const { data } = await axios.put(`/api/shopping/prices/${g.id}`, { cents, assumed, size: size || null }); setShop(data); return data; } catch (err) { setMessage(errorMessage(err, t("Couldn't save that price"))); loadShop(); return null; }
  };
  // A price typed on a line is kept when the box loses focus or Enter is pressed, without checking the line.
  const keepTyped = async (g) => {
    const raw = typed[g.id];
    if (raw === undefined || gate.ended) return;
    const cents = centsOf(raw);
    const had = lineOf(g).price_cents;
    if (raw.trim() === '') { if (had !== null) await price(g, null); return; }
    if (cents === null) { setMessage(t("That doesn't look like a price. Type it like 3.49.")); return; }
    if (cents !== had) await price(g, cents, false, (sizes[g.id] ?? '').trim() || (had !== null && !lineOf(g).assumed ? lineOf(g).size : ''));
  };
  // Into the cart: with the price typed, or else last time's standing in. Out of it: the price goes too.
  const tick = async (g) => {
    const { data } = await axios.post(`/api/kitchen/grocery/${g.id}/tick`, { done: !g.done, put_away: putAway });
    setItems(data);
    setTreatSay('');
    if (!g.done && find) lookFor('');                 // found and got: back to the list for the next one
    if (g.done) { await price(g, null); return; }
    const kept = lineOf(g);
    const mine = centsOf(typed[g.id] ?? '') ?? (kept.price_cents !== null && !kept.assumed ? kept.price_cents : null);
    const last = lineOf(g).last;
    // A price kept earlier on this line was kept with its size: the same size goes in with it.
    const size = (sizes[g.id] ?? '').trim() || (kept.price_cents !== null && !kept.assumed ? kept.size : '');
    const after = mine !== null ? await price(g, mine, false, size) : last ? await price(g, last.cents, true, size) : (loadShop(), null);
    if (after) setTreatSay(treatNote(shop, after, g.label, sign));
    setTyped((all) => ({ ...all, [g.id]: undefined }));
    setSizes((all) => ({ ...all, [g.id]: undefined }));
  };
  const atHome = (g) => home.find((h) => h.id === g.id);
  // The person has seen the note and wants it gone for this line. It stays on the list.
  const dismissHome = async (g) => { setHome((all) => all.filter((h) => h.id !== g.id)); await axios.post(`/api/kitchen/grocery/${g.id}/have-ok`).catch(() => loadHome()); };
  const remove = async (g) => { await axios.delete(`/api/kitchen/grocery/${g.id}`).catch(() => {}); load(); };
  // A line that looks left over: kept (not asked about again for two weeks), or taken off to the trash.
  const keepLine = async (g) => { try { setNeeds((await axios.post(`/api/kitchen/grocery/${g.id}/keep`)).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't keep that"))); } };
  const removeAll = async (lines) => {
    for (const g of lines) await axios.delete(`/api/kitchen/grocery/${g.id}`).catch(() => {});
    setMessage(plural(lines.length, 'Took {n} line off. It waits in the trash for 30 days.', 'Took {n} lines off. They wait in the trash for 30 days.'));
    load();
  };
  const clearDone = async () => { const { data } = await axios.post('/api/kitchen/grocery/clear-done'); setItems(data); loadShop(); };
  const low = async () => {
    const { data } = await axios.post('/api/kitchen/grocery/from-pantry-low');
    setItems(data.items); loadShop();
    setMessage(data.added ? plural(data.added, 'Added {n} item running low in the pantry.', 'Added {n} items running low in the pantry.') : t('Nothing in the pantry is running low.'));
  };
  const saveStore = async (e) => { if (!gate.ended && (e.target.value.trim() || null) !== shop.store) setShop((await axios.put('/api/shopping/settings', { store: e.target.value.trim() || null })).data); };
  // The stores to tap while shopping: the ones with something left to get first, then the rest, each once.
  const pickStore = gate.run(t('Sorting by store'), async (name) => {
    setWholeList(false);
    if ((shop.store || '') === name) return;
    try { setShop((await axios.put('/api/shopping/settings', { store: name })).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't save that. Try again."))); }
  });
  // One tap moves a line to another store for this trip. Nothing moves unless this is tapped.
  const move = async (g, store) => {
    try { setShop((await axios.put(`/api/shopping/move/${g.id}`, { store })).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't move that"))); }
  };
  const mark = async (g, change) => {
    try {
      const { data } = await axios.put(`/api/shopping/marks/${g.id}`, change);
      setShop(data); setTreatSay(change.treat ? treatNote(shop, data, g.label, sign) : '');
    } catch (err) { setMessage(errorMessage(err, t("Couldn't mark that"))); }
  };
  // A line for the trip after this one: it leaves today's list and joins it again once this trip is done.
  const later = async (g) => {
    try { setNext((await axios.post('/api/kitchen/next-trip', { grocery_id: g.id })).data); setMessage(t('{name} is on the next-trip list. It joins this list once this trip is done.', { name: g.label })); load(); } catch (err) { setMessage(errorMessage(err, t("Couldn't move that"))); }
  };
  const wishCall = async (call) => {
    try { setWish((await call()).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't change the wishlist"))); loadWish(); }
  };
  const nextCall = async (call, then) => {
    try { setNext((await call()).data); loadShop(); if (then) then(); } catch (err) { setMessage(errorMessage(err, t("Couldn't change the next-trip list"))); loadNext(); }
  };
  const use = gate.run(t('Keeping coupons and deals'), async (c) => setShop((await axios.post(`/api/shopping/coupons/${c.id}/use`, { using: !c.used_on })).data));

  const open = items.filter((g) => !g.done);
  const done = items.filter((g) => g.done);
  // The heading each thing sits under. By store, where you are now comes first and "any store" last.
  // Cold food last (on unless turned off): fridge foods after every aisle, freezer foods after those.
  // The group names stay English here (they are compared); they are put into words only where they are shown.
  const coldOn = next.cold_last;
  const COLD = { fridge: 'Fridge', freezer: 'Freezer' };
  const groupOf = (g) => (by === 'shop' ? lineOf(g).likely_store || 'Any store' : coldOn && g.cold ? COLD[g.cold] : g.aisle || 'Everything else');
  const here = (shop.store || '').toLowerCase();
  // Only the store you are at: its lines, laid out as chosen (by aisle, they run in its order). Lines with no store
  // sit apart at the end, folded, since they can be got anywhere. Other stores' lines are counted, not shown.
  const storeOf = (g) => (lineOf(g).store || '').toLowerCase();
  const hereLines = here ? open.filter((g) => storeOf(g) === here) : [];
  const canNarrow = hereLines.length > 0 && open.some((g) => storeOf(g) !== here);
  const narrowed = canNarrow && (shopping ? !wholeList : justHere);
  const noStore = narrowed ? open.filter((g) => storeOf(g) === '') : [];
  const elsewhere = narrowed ? open.length - hereLines.length - noStore.length : 0;
  const listed = narrowed ? hereLines : open;
  const needOf = (g) => needs.find((n) => n.id === g.id);
  const stale = open.filter((g) => needOf(g)?.stale);
  // By aisle at a store with an order of its own: the aisles run in that order, any not in it after, as before.
  const walk = shop.aisle_order ? shop.aisle_order.map((a) => a.toLowerCase()) : [];
  const walked = (a) => { const i = walk.indexOf(a.toLowerCase()); return i < 0 ? 1e9 : i; };
  const coldRank = (a) => (a === COLD.freezer ? 2 : a === COLD.fridge ? 1 : 0);
  const aisles = [...new Set(listed.map(groupOf))].sort((a, b) => (by !== 'shop' ? coldRank(a) - coldRank(b) || walked(a) - walked(b)
    : (b.toLowerCase() === here) - (a.toLowerCase() === here) || (a === 'Any store') - (b === 'Any store') || a.localeCompare(b)));
  // What sits in a group: in the cold groups, and by store, cold food after the rest, each kept in the store's aisle order.
  const inGroup = (group) => {
    const here = listed.filter((g) => groupOf(g) === group);
    if (!coldOn) return here;
    const rank = (g) => (g.cold === 'freezer' ? 2 : g.cold === 'fridge' ? 1 : 0);
    return by === 'shop' ? here.sort((a, b) => rank(a) - rank(b) || walked(a.aisle || 'Everything else') - walked(b.aisle || 'Everything else'))
      : coldRank(group) > 0 ? here.sort((a, b) => walked(a.aisle || 'Everything else') - walked(b.aisle || 'Everything else')) : here;
  };
  const shownGroups = aisles;
  // The checkout check while still in the store: what is left to get here, by name.
  const leftHere = here && done.length > 0 ? hereLines : [];
  // The find box looks through the whole list, whatever is folded away: every store, what is in the buggy, and the next trip.
  const finding = find.trim() !== '';
  const foundOpen = finding ? findOnList(open, find) : [];
  const foundDone = finding ? findOnList(done, find) : done;
  const foundNext = finding ? findOnList(next.items, find) : [];
  const storesToTap = [...new Set([...(shop.stops || []).filter((x) => x.store && x.open > 0).map((x) => x.store), ...(shop.store ? [shop.store] : []), ...shop.stores])];
  const atStore = (name) => name.toLowerCase() === here;
  const sums = shop.totals;
  const stops = shop.stops || [];
  const stopFor = (group) => stops.find((s) => (s.store || 'Any store').toLowerCase() === group.toLowerCase());
  const trip = shop.trip;
  const tripSet = trip.budget_cents !== null || trip.treat_cents !== null;
  // With SNAP tags on, the buggy's total splits into SNAP and Other once something with a price is in it.
  const snapSplit = Boolean(shop.snap_on && trip.snap && sums.trolley_cents > 0);
  const putAwayBox = (
    <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-600 dark:text-life-200">
        <input type="checkbox" checked={putAway} onChange={(e) => setPutAway(e.target.checked)} className="accent-life-600" /> {t('Checking something off adds it to the pantry')}
      </label>
  );
  const coldLastBox = next.unavailable ? null : (
        <div className="text-sm text-gray-600 dark:text-life-200" data-cold-last>
          <label className="flex min-h-[44px] items-center gap-2">
            <input type="checkbox" checked={next.cold_last} onChange={(e) => nextCall(() => axios.put('/api/kitchen/cold-last', { on: e.target.checked }))} className="accent-life-600" /> {t('Cold food last')}
          </label>
          <p className="-mt-1 pl-6 text-xs text-gray-500 dark:text-life-300">{t('Fridge and freezer foods go at the end, so they stay cold on the way home.')}</p>
        </div>
  );
  // A list with nothing on it, and nothing waiting (a next-trip list, a coupon, a book, a trip budget), shows only the
  // box, Scan and More (owner, Dec 17, 2026). The rest is under More until something is on the list.
  const bare = items.length === 0 && next.items.length === 0 && !nextOpen && shop.coupons.length === 0 && shop.book.length === 0 && !tripSet;
  const anyMoney = sums.trolley_cents > 0 || sums.left_cents > 0 || shop.coupons.length > 0;
  // One line while shopping: a big box to check, its name, and the price. The rest is on the full list.
  const storeRow = (g, l) => (
    <li key={g.id} className="flex items-center gap-1 py-1" data-shop-line={g.label}>
      <label className="flex min-h-[48px] min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input type="checkbox" checked={false} onChange={() => tick(g)} aria-label={t('Got {name}', { name: g.label })} className="h-7 w-7 shrink-0 accent-life-600" />
        <span className="min-w-0 flex-1 break-words text-base text-gray-800 dark:text-life-50">{g.label}
          {(g.amount || l.usual_size) && <span className="ml-2 text-sm text-gray-500 dark:text-life-300">{g.amount || l.usual_size}</span>}
          {l.coupons.length > 0 && <span className="ml-2 rounded bg-honey-100 px-1.5 text-[11px] text-honey-700"><Icon of="coupon" size={14} /> {t('coupon')}</span>}
          {shop.snap_on && <SnapTag snap={l.snap} />}
          {g.note && <span className="block text-xs text-gray-500 dark:text-life-300">{sayIt(g.note)}</span>}
        </span>
      </label>
      {g.ingredient_id && (!l.likely_store || finding || !narrowed) && (
        <button type="button" onClick={() => setModal({ usual: g })} data-set-store aria-label={l.likely_store ? t('{name}: change the store', { name: g.label }) : t('{name}: set the store', { name: g.label })}
          className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3 text-xs ${l.likely_store ? 'bg-life-50 text-life-700 dark:bg-life-700 dark:text-life-100' : 'text-life-700 underline dark:text-life-200'}`}>{l.likely_store || t('Set store')}</button>
      )}
      {allergy.grocery_ids.includes(g.id) && <CheckLabelNote onOpen={() => setModal({ usual: g })} />}
      {!gate.ended && (showPrices || l.price_cents !== null) && <input inputMode="decimal" value={typed[g.id] ?? (l.price_cents !== null && !l.assumed ? (l.price_cents / 100).toFixed(2) : '')} onChange={(e) => setTyped({ ...typed, [g.id]: e.target.value })} onBlur={() => keepTyped(g)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        placeholder={l.last ? (l.last.cents / 100).toFixed(2) : t('price')} aria-label={t('Price of {name}', { name: g.label })} className={`${inputClass} min-h-[44px] !w-16 shrink-0 !px-2 text-right`} />}
    </li>
  );
  // One line still to get, as the list shows it. `aisle` is the heading it sits under.
  const lineRow = (g, aisle) => {
                const l = lineOf(g);
                if (shopping) return storeRow(g, l);
                return (
                  <li key={g.id} className="flex flex-wrap items-start gap-x-0.5 gap-y-0 py-1">
                    <label className="min-h-11 -mx-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={false} onChange={() => tick(g)} aria-label={t('Got {name}', { name: g.label })} className="h-5 w-5 accent-life-600" /></label>
                    <span className="min-w-[8rem] flex-1 basis-[calc(100%-2rem)] pl-2 text-sm sm:basis-0">
                      {g.ingredient_id
                        ? <button type="button" onClick={() => setModal({ usual: g })} aria-label={t('{name}: where and what size', { name: g.label })} className="py-3 text-left text-gray-800 underline decoration-dotted underline-offset-4 hover:underline dark:text-life-50">{g.label}</button>
                        : <span className="inline-block py-3 text-gray-800 dark:text-life-50">{g.label}</span>}
                      {(g.amount || l.usual_size) && <span className="ml-2 text-gray-500 dark:text-life-300">{g.amount || l.usual_size}</span>}
                      {by !== 'shop' && coldRank(aisle) > 0 && g.aisle && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{t(g.aisle)}</span>}
                      {by !== 'shop' && l.usual_store && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{l.usual_store}</span>}
                      {l.coupons.length > 0 && <span className="ml-2 rounded bg-honey-100 px-1.5 text-[11px] text-honey-700"><Icon of="coupon" size={14} /> {t('coupon')}</span>}
                      {l.taxable && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{t('taxable')}</span>}
                      {l.treat && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{t('treat')}</span>}
                      {shop.snap_on && <SnapTag snap={l.snap} />}
                      {allergy.grocery_ids.includes(g.id) && <CheckLabelNote onOpen={() => setModal({ usual: g })} />}
                      {g.note && <span className="block text-xs text-gray-400"><NoteText of={sayIt(g.note)} /></span>}
                      {needOf(g)?.meals.length > 0 && <span className="block text-xs text-life-700 dark:text-life-200" data-needed-for={g.label}>{forMeals(needOf(g).meals)}</span>}
                      {!next.unavailable && <button type="button" onClick={() => later(g)} data-next-trip-add={g.label} className="ml-2 inline-flex min-h-[44px] items-center text-xs text-life-700 underline dark:text-life-200">{t('Save for later')}</button>}
                      {atHome(g) && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-life-700 dark:text-life-200" data-at-home>
                          {homeNote(atHome(g).note)}
                          <button type="button" onClick={() => remove(g)} className="inline-flex min-h-[44px] items-center underline" data-take-off aria-label={t('Take {name} off the list', { name: g.label })}>{t('Take off')}</button>
                          <button type="button" onClick={() => dismissHome(g)} className="inline-flex min-h-[44px] items-center underline" data-home-ok aria-label={t('Dismiss the note about {name}', { name: g.label })}>{t('Dismiss')}</button>
                        </span>
                      )}
                      {l.cheaper && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-life-700 dark:text-life-200" data-cheaper>
                          {t('{amount} less at {store}', { amount: money(l.cheaper.saves_cents, sign), store: l.cheaper.store })}
                          <button type="button" onClick={() => move(g, l.cheaper.store)} className="min-h-[44px] underline" data-move>{t('Move it there')}</button>
                        </span>
                      )}
                      {l.moved_to && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-life-300" data-moved>
                          {t('Moved to {store} for this trip', { store: l.moved_to })}
                          <button type="button" onClick={() => move(g, null)} className="min-h-[44px] underline">{t('Put it back')}</button>
                        </span>
                      )}
                      {l.deal && (
                        <span className="block text-xs text-life-700 dark:text-life-200" data-deal>
                          <Icon of="coupon" size={14} /> {t('On savings:')} {dealWorth(l.deal, sign)}{l.deal.store ? ` ${t('at {store}', { store: l.deal.store })}` : ''}{l.deal.until ? ` ${t('until {day}', { day: shortDay(l.deal.until) })}` : ''}
                        </span>
                      )}
                      {l.last && (
                        <button type="button" onClick={() => setModal({ history: g })} className="inline-flex min-h-11 items-center block text-xs text-gray-500 hover:underline dark:text-life-300">
                          {t('last time {amount}', { amount: money(l.last.cents, sign) })}{l.last.saved_cents > 0 ? `, ${t('{amount} off', { amount: money(l.last.saved_cents, sign) })}` : ''}{l.last.amount ? ` ${t('for {amount}', { amount: l.last.amount })}` : ''}{l.last.store ? ` · ${l.last.store}` : ''} · {shortDay(l.last.day)}
                        </button>
                      )}
                    </span>
                    {/* The list gives no amount, so the size is whatever was picked up: a 30 oz tin, a dozen. */}
                    {!gate.ended && !g.amount && (
                      <input value={sizes[g.id] ?? ''} onChange={(e) => setSizes({ ...sizes, [g.id]: e.target.value })} placeholder={l.usual_size || l.last?.amount || t('size')}
                        aria-label={t('Size of {name}', { name: g.label })} className={`${inputClass} min-h-[44px] !w-16 !px-1 text-center`} />
                    )}
                    {!gate.ended && <><input inputMode="decimal" value={typed[g.id] ?? (l.price_cents !== null && !l.assumed ? (l.price_cents / 100).toFixed(2) : '')} onChange={(e) => setTyped({ ...typed, [g.id]: e.target.value })} onBlur={() => keepTyped(g)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder={l.last ? (l.last.cents / 100).toFixed(2) : t('price')}
                      aria-label={t('Price of {name}', { name: g.label })} className={`${inputClass} min-h-[44px] !w-16 !px-2 text-right`} />
                    <button type="button" onClick={() => setModal({ tag: g })} aria-label={t('Photo of the price tag for {name}', { name: g.label })} data-line-tag
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-life-600 hover:bg-life-50 dark:text-life-200 dark:hover:bg-life-700"><Icon of="receipt" /></button>
                    <button type="button" onClick={() => setModal({ lineScan: g })} aria-label={t('Scan {name}', { name: g.label })} data-line-scan
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-life-600 hover:bg-life-50 dark:text-life-200 dark:hover:bg-life-700"><Icon of="scan" /></button></>}
                    <button type="button" onClick={() => remove(g)} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Remove {name}', { name: g.label })}>✕</button>
                  </li>
    );
  };
  return (
    <div className="space-y-4">
      {shopping ? (
        <div className="flex flex-wrap items-center gap-2" data-shopping>
          <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Shopping')}</h1>
          <Link to="/groceries" className={`${quietButtonClass} min-h-[44px]`} data-shopping-done>{t('Done')}</Link>
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Groceries')}</h1>
        {!bare && <button type="button" onClick={() => setModal({ tagNew: true })} className={`${quietButtonClass} min-h-[44px]`} data-tag-new><Icon of="receipt" /> {t('Price tag')}</button>}
        <button type="button" onClick={() => setModal({ scan: true })} className={`${quietButtonClass} min-h-[44px]`}><Icon of="scan" /> {t('Scan')}</button>
      </div>
      )}
      {!shopping && <TripCard again={again} />}
      {message && <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-100">{message}</p>}

      {/* The running total: stays in sight under the header (App.jsx measures it) while the list scrolls. */}
      {items.length > 0 && (!shopping || showPrices || done.length > 0) && (
        <div data-buggy-bar className="sticky top-[calc(var(--header-height,6rem)+0.5rem)] z-20 rounded-2xl bg-life-700 px-4 py-3 text-white shadow-lg" aria-live="polite">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="mr-auto"><span className="text-xs font-medium text-white/70">{t('In the buggy')}</span> <span className="text-2xl font-semibold" data-total="trolley">{money(sums.trolley_cents, sign)}</span></p>
            {sums.coupons_cents > 0 && <p className="text-sm">{t('coupons −{amount}', { amount: money(sums.coupons_cents, sign) })} · <span className="font-semibold" data-total="to-pay">{t('to pay {amount}', { amount: money(sums.to_pay_cents, sign) })}</span></p>}
          </div>
          <p className="text-xs text-white/80">
            {open.length === 0 ? t('Everything is in.') : sums.left_cents > 0 ? t('About {amount} still to get, going by last time', { amount: money(sums.left_cents, sign) }) : t('Type a price as each item goes in')}
            {open.length > 0 && sums.left_unknown > 0 && sums.left_cents > 0 && t(', and {n} with no price yet', { n: sums.left_unknown })}
            {sums.trolley_unpriced > 0 && ` · ${t('{n} in the buggy with no price', { n: sums.trolley_unpriced })}`}
          </p>
          {leftHere.length > 0 && (
            <p className="mt-1 text-sm font-medium" data-left-here>
              {t('Still to get at {store}: {list}', { store: shop.store, list: leftHere.slice(0, 3).map((g) => g.label).join(', ') })}{leftHere.length > 3 ? plural(leftHere.length - 3, ', and {n} more', ', and {n} more') : ''}
            </p>
          )}
          {trip.outside_cents > 0 && <p className="text-xs text-white/80" data-outside>{t('{amount} of it is kept out of the budget', { amount: money(trip.outside_cents, sign) })}</p>}
          {shop.period && (
            <p className="text-xs text-white/80" data-period-line>
              {shop.period.left_cents >= 0
                ? t('This pay period: {amount} left of {total}, counting the buggy', { amount: money(shop.period.left_cents, sign), total: money(shop.period.cents, sign) })
                : t('This pay period: {amount} over the {total} plan, counting the buggy', { amount: money(-shop.period.left_cents, sign), total: money(shop.period.cents, sign) })}
            </p>
          )}
          {trip.budget_cents !== null && trip.budget_cents > 0 && (
            <div className="mt-2" data-budget-bar-wrap>
              <div role="progressbar" aria-label={t('Trip budget used')} aria-valuemin={0} aria-valuemax={trip.budget_cents} aria-valuenow={Math.min(trip.total_cents, trip.budget_cents)}
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/25" data-budget-bar data-over={trip.over_budget ? 'yes' : 'no'}>
                <div style={{ width: `${Math.min(100, Math.max(0, trip.total_cents - trip.outside_cents - trip.treat_spent_cents) / trip.budget_cents * 100)}%` }} className={trip.over_budget ? 'bg-honey-100' : 'bg-white'} data-bar-food />
                <div style={{ width: `${Math.min(100, Math.max(0, trip.treat_spent_cents) / trip.budget_cents * 100)}%` }} className="bg-honey-400" data-bar-treat />
              </div>
              <p className="mt-1 text-xs text-white/80" data-budget-line>
                {trip.left_cents >= 0 ? t('{amount} left of {total}', { amount: money(trip.left_cents, sign), total: money(trip.budget_cents, sign) }) : t('{amount} over the {total} budget', { amount: money(-trip.left_cents, sign), total: money(trip.budget_cents, sign) })}
                {trip.tax_cents > 0 && t(', counting {amount} tax', { amount: money(trip.tax_cents, sign) })}
              </p>
            </div>
          )}
          {treatSay && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-treat-say>{treatSay}</p>}
        </div>
      )}

      {shopping && storesToTap.length > 0 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5" role="group" aria-label={t('Which store')} data-stores>
          {storesToTap.map((name) => (
            <button key={name} type="button" onClick={() => pickStore(name)} aria-pressed={atStore(name) && !(canNarrow && wholeList)}
              className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold ${atStore(name) && !(canNarrow && wholeList) ? 'bg-avocado-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-200 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{name}</button>
          ))}
          {canNarrow && <button type="button" onClick={() => setWholeList(true)} aria-pressed={wholeList}
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold ${wholeList ? 'bg-avocado-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-200 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`} data-whole-list>{t('Whole list')}</button>}
        </div>
      )}
      {shopping && here && open.length > 0 && hereLines.length === 0 && !finding && (
        <p className="text-sm text-gray-600 dark:text-life-200" data-nothing-here>{t('Nothing is set to {store} yet, so this is the whole list. Tap Set store on a line to add it.', { store: shop.store })}</p>
      )}

      {(!shopping || open.length === 0) && <form onSubmit={add} className="flex w-full min-w-0 gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} list="food-names" placeholder={t('Add something: 2 lb chicken thighs')} aria-label={t('Add to the list')} className={`${inputClass} min-h-[44px]`} />
        <FoodDatalist id="food-names" names={suggested} />
        <button type="submit" disabled={!text.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Add')}</button>
      </form>}

      {(items.length > (shopping ? 8 : 1) || (!shopping && next.items.length > 0) || finding) && (
        <div className="relative" data-find-box>
          <Icon of="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 dark:text-life-300" />
          <input type="search" enterKeyHint="search" value={find} onChange={(e) => lookFor(e.target.value)} placeholder={t('Find on this list')} aria-label={t('Find on this list')} className={`${inputClass} min-h-[44px] !pl-10 !pr-12 [&::-webkit-search-cancel-button]:hidden`} />
          {find && <button type="button" onClick={() => lookFor('')} aria-label={t('Clear what you typed')} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-gray-500 hover:text-gray-800 dark:text-life-200">✕</button>}
        </div>
      )}
      {finding && (
        <section className={cardClass} data-found aria-label={t('Found on the list')} aria-live="polite">
          {foundOpen.length > 0 && <ul className="divide-y divide-life-50 dark:divide-life-700">{foundOpen.map((g) => lineRow(g, groupOf(g)))}</ul>}
          {foundOpen.length === 0 && foundDone.length === 0 && foundNext.length === 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100" data-find-none>
              <span className="mr-auto">{t('Not on the list.')}</span>
              <button type="button" onClick={async (e) => { await add(e, find.trim()); }} className={`${buttonClass} min-h-[44px] max-w-full`} data-find-add><span className="truncate">{t('Add {name}', { name: find.trim() })}</span></button>
            </div>
          )}
          {foundOpen.length === 0 && foundDone.length > 0 && <p className="text-sm text-gray-700 dark:text-life-100" data-find-got>{t('Already in the buggy. It is below.')}</p>}
          {foundNext.length > 0 && (
            <p className="mt-2 text-sm text-gray-700 first:mt-0 dark:text-life-100" data-find-next>{t('On the next-trip list: {list}', { list: foundNext.map((x) => x.label).join(', ') })}</p>
          )}
        </section>
      )}

      {/* One row of controls: how the list is laid out, then More for the now-and-then tools. */}
      {!shopping && <div className="flex flex-wrap items-center gap-2 text-sm">
        {open.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('How the list is laid out')}>
            <span className="text-xs text-gray-500 dark:text-life-300">{t('Laid out')}</span>
            {[['aisle', 'by aisle'], ['shop', 'by store']].map(([how, label]) => (
              <button key={how} type="button" onClick={how === 'shop' ? gate.run(t('Sorting by store'), () => layOut(how)) : () => layOut(how)} aria-pressed={by === how}
                className={`inline-flex min-h-[44px] items-center rounded-full px-3 py-1 ${by === how ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{t(label)}</button>
            ))}
          </div>
        )}
        {open.length > 1 && canNarrow && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-1.5 text-xs text-gray-600 dark:text-life-200">
            <input type="checkbox" checked={justHere} onChange={(e) => onlyHere(e.target.checked)} className="accent-life-600" data-only-here />
            {t('Only {store}', { store: shop.store })}
          </label>
        )}
        {adult && !bare && <button type="button" onClick={() => setModal({ scanNote: true })} className={`${quietButtonClass} min-h-[44px]`} data-scan-note><Icon of="scan" /> {t('Scan a note')}</button>}
        <MoreTools>
          {bare && <button type="button" onClick={() => setModal({ tagNew: true })} className={`${quietButtonClass} min-h-[44px]`} data-tag-new><Icon of="receipt" /> {t('Price tag')}</button>}
          {bare && adult && <button type="button" onClick={() => setModal({ scanNote: true })} className={`${quietButtonClass} min-h-[44px]`} data-scan-note><Icon of="scan" /> {t('Scan a note')}</button>}
          {bare && !next.unavailable && <button type="button" onClick={() => setNextOpen(true)} className={`${quietButtonClass} min-h-[44px]`} data-next-trip-open>{t('Add for next trip')}</button>}
          {bare && <button type="button" onClick={() => setModal({ coupon: {} })} className={`${quietButtonClass} min-h-[44px]`} data-coupon-add>{t('+ Add a coupon')}</button>}
          {bare && <button type="button" onClick={() => setModal({ book: true })} className={`${quietButtonClass} min-h-[44px]`} data-book-add>{t('+ Type in a savings book')}</button>}
          {bare && <div className="basis-full">{putAwayBox}{coldLastBox}</div>}
          <button type="button" onClick={low} className={`${quietButtonClass} min-h-[44px]`}>{t("Add what's running low")}</button>
          {items.length > 0 && <button type="button" onClick={() => setModal({ share: true })} className={`${quietButtonClass} min-h-[44px]`}>{t('Share the list')}</button>}
          {open.length > 0 && cardsOffered() && <button type="button" onClick={() => setModal({ card: true })} className={`${quietButtonClass} min-h-[44px]`} data-grocery-card>{t('Send a card')}</button>}
          <button type="button" onClick={() => setModal({ paste: true })} className="min-h-[44px] px-1 text-sm text-life-600 underline dark:text-life-200">{t('Paste a list')}</button>
          {items.length > 0 && !tripSet && <button type="button" onClick={() => setModal({ money: true })} className={`${quietButtonClass} min-h-[44px]`} data-trip-money-set>{t('Set a budget')}</button>}
          <label className="w-full text-xs text-gray-600 dark:text-life-200 sm:w-40">{t('Shopping at')}
            <input key={shop.store || ''} list="my-shops" defaultValue={shop.store || ''} onBlur={saveStore} placeholder={t('which store')} aria-label={t('Shopping at')} className={`${inputClass} mt-0.5`} />
          </label>
          <datalist id="my-shops">{shop.stores.map((name) => <option key={name} value={name} />)}</datalist>
          {by === 'aisle' && shop.store_id !== null && (
            <span className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-life-300">
              <button type="button" onClick={() => setModal({ arrange: true })} className={`${quietButtonClass} min-h-[44px]`}>{t('Arrange aisles for {store}', { store: shop.store })}</button>
              {shop.aisle_order ? <span>{t("In {store}'s order.", { store: shop.store })}</span> : <span>{t('The usual order.')}</span>}
            </span>
          )}
        </MoreTools>
      </div>}
      {!shopping && by === 'aisle' && shop.aisle_order_from === 'learned' && shop.store_id !== null && open.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-life-300" data-learned-note>
          {t('Order learned from your past trips to {store}.', { store: shop.store })}
          <button type="button" onClick={() => setModal({ arrange: true })} className="inline-flex min-h-[44px] items-center underline">{t('Set it by hand')}</button>
        </p>
      )}
      {open.length > 0 && !finding && <AllergyLine status={allergy} />}
      {!shopping && !finding && stale.length > 0 && (
        <section className={cardClass} data-stale aria-label={t('Left over on the list')}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Left over on the list?')}</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Taken off, they wait in the trash for 30 days.')}</p>
          <ul className="mt-1 divide-y divide-life-50 dark:divide-life-700">
            {stale.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-2 py-1 text-sm" data-stale-line={g.label}>
                <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{g.label}
                  <span className="block text-xs text-gray-500 dark:text-life-300">{needOf(g).stale === 'meal_gone' ? t('No planned meal needs it now') : t('On the list since {day}', { day: shortDay(needOf(g).since) })}</span>
                </span>
                <button type="button" onClick={() => keepLine(g)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} data-stale-keep aria-label={t('Keep {name} on the list', { name: g.label })}>{t('Keep')}</button>
                <button type="button" onClick={() => removeAll([g])} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} data-stale-off aria-label={t('Take {name} off the list', { name: g.label })}>{t('Take off')}</button>
              </li>
            ))}
          </ul>
          {stale.length > 1 && <div className="text-right"><button type="button" onClick={() => removeAll(stale)} className={`${quietButtonClass} min-h-[44px]`} data-stale-all>{plural(stale.length, 'Take {n} off', 'Take all {n} off')}</button></div>}
        </section>
      )}
      {!finding && <div className={cardClass} data-list>
        {open.length === 0 ? <p className="py-4 text-center text-sm text-gray-500 dark:text-life-200" data-empty-list>{noRecipe.length > 0
          ? plural(noRecipe.length,'{names} has no recipe, so nothing was added for it. Add what it needs in the box above.', '{names} have no recipe, so nothing was added for them. Add what they need in the box above.', { names: mealNames(noRecipe) })
          : t('Nothing to buy yet. Add items in the box above, or plan meals from recipes and press "Make the grocery list" on the week.')}</p> : shownGroups.map((aisle) => (
          <div key={aisle} className="mb-3 last:mb-0">
            {(aisles.length > 1 || by === 'shop') && <h2 className="mb-1 text-xs font-semibold text-life-600 first-letter:uppercase dark:text-life-300">{by === 'shop' && aisle !== 'Any store' ? aisle : t(aisle)}{by === 'shop' && aisle.toLowerCase() === here && <span className="ml-2 text-gray-500 dark:text-life-300">{t('where you are')}</span>}{by === 'shop' && stopFor(aisle)?.estimate_cents > 0 && <span className="ml-2 text-gray-500 dark:text-life-300">{t('about {amount}', { amount: money(stopFor(aisle).estimate_cents, sign) })}</span>}</h2>}
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {inGroup(aisle).map((g) => lineRow(g, aisle))}
            </ul>
          </div>
        ))}
        {noStore.length > 0 && (
          <div className="mt-3 border-t border-life-50 pt-2 dark:border-life-700" data-no-store>
            <button type="button" onClick={() => setNoStoreOpen(!noStoreOpen)} aria-expanded={noStoreOpen} className="flex min-h-[44px] items-center text-xs font-semibold text-life-600 dark:text-life-300">
              {noStoreOpen ? t('No store set ({n})', { n: noStore.length }) : plural(noStore.length, 'Show {n} with no store set', 'Show {n} with no store set')}
            </button>
            {noStoreOpen && <ul className="divide-y divide-life-50 dark:divide-life-700">{noStore.map((g) => lineRow(g, g.aisle || 'Everything else'))}</ul>}
          </div>
        )}
        {elsewhere > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-life-300" data-elsewhere>
            {plural(elsewhere, '{n} more for other stores.', '{n} more for other stores.')}
            <button type="button" onClick={() => (shopping ? setWholeList(true) : onlyHere(false))} className="inline-flex min-h-[44px] items-center underline">{t('Show all')}</button>
          </p>
        )}
      </div>}

      {!shopping && items.length > 0 && (tripSet || snapSplit) && (
        <section className={cardClass} data-trip-money aria-label={t("This trip's budget")}>
          <div className="flex items-center gap-2">
            <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('This trip')}</h2>
            {tripSet && <button type="button" onClick={() => setModal({ money: true })} className={`${quietButtonClass} min-h-[44px]`} data-trip-money-set>{t('Change')}</button>}
          </div>
          {!tripSet && !snapSplit ? null : (
            <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-life-100" data-trip-figures>
              {trip.budget_cents !== null && <><dt>{t('Budget')}</dt><dd className="text-right tabular-nums" data-budget>{money(trip.budget_cents, sign)}</dd></>}
              <dt>{trip.tax_cents > 0 ? t('In the buggy with tax') : t('In the buggy')}</dt><dd className="text-right tabular-nums" data-spent>{money(trip.total_cents, sign)}</dd>
              {snapSplit && <><dt data-snap-line>SNAP</dt><dd className="text-right tabular-nums" data-snap-total>{money(trip.snap.snap_cents, sign)}</dd><dt>{t('Other')}</dt><dd className="text-right tabular-nums" data-other-total>{money(trip.snap.other_cents, sign)}</dd></>}
              {trip.tax_cents > 0 && <><dt className="text-gray-500 dark:text-life-300">{t('Tax in that')}</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-tax>{money(trip.tax_cents, sign)}</dd></>}
              {trip.left_cents !== null && <><dt className="font-medium">{trip.left_cents >= 0 ? t('Left') : t('Over by')}</dt><dd className="text-right font-medium tabular-nums" data-left>{money(Math.abs(trip.left_cents), sign)}</dd></>}
              {trip.treat_cents !== null && <><dt>{t('Treat money')}</dt><dd className="text-right tabular-nums" data-treat>{t('{amount} of {total}', { amount: money(trip.treat_spent_cents, sign), total: money(trip.treat_cents, sign) })}</dd></>}
              {shop.grocery_budget && <><dt className="text-gray-500 dark:text-life-300">{t('Food this month')}</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-month-food>{shop.grocery_budget.left_cents >= 0 ? t('{amount} left of {total}', { amount: money(shop.grocery_budget.left_cents, sign), total: money(shop.grocery_budget.planned_cents, sign) }) : t('{amount} over {total}', { amount: money(-shop.grocery_budget.left_cents, sign), total: money(shop.grocery_budget.planned_cents, sign) })}</dd></>}
              {trip.food_budget_cents !== null && trip.treat_cents !== null && <><dt className="text-gray-500 dark:text-life-300">{t('Food budget')}</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-food>{t('{amount} of {total}', { amount: money(trip.food_spent_cents, sign), total: money(trip.food_budget_cents, sign) })}</dd></>}
            </dl>
          )}
          {snapSplit && <p className="mt-1 text-xs text-gray-500 dark:text-life-300" data-snap-note>{t(SNAP_NOTE)} {t('Other is everything not tagged SNAP, with tax.')}</p>}
          {trip.over_budget && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-warning="budget">{t('The buggy is {amount} over the trip budget.', { amount: money(-trip.left_cents, sign) })}</p>}
          {trip.over_treat && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-warning="treat">{t('Treats are {amount} over the treat money.', { amount: money(-trip.treat_left_cents, sign) })}</p>}
          {trip.tax_bp > 0 && !items.some((g) => lineOf(g).taxable) && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Tax is added only to items you mark taxable.')}</p>}
        </section>
      )}

      {!shopping && items.length > 0 && stops.some((s) => s.store) && (
        <section className={cardClass} data-trip-card aria-label={t('The list by store')}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('The list by store')}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {stops.map((s) => (
              <li key={s.store || 'none'} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-stop={s.store || 'Any store'}>
                <span className="min-w-0 flex-1">
                  <span className="block text-gray-800 dark:text-life-50">{s.store || t('Any store')}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300" data-stop-estimate>
                    {s.open > 0 ? t('{n} to get', { n: s.open }) : t('all in the buggy')}{s.done > 0 && s.open > 0 ? `, ${t('{n} in the buggy', { n: s.done })}` : ''}
                    {` · ${s.estimate_cents > 0 ? t('about {amount}', { amount: money(s.estimate_cents, sign) }) : t('no prices yet')}`}
                    {s.unknown > 0 && s.estimate_cents > 0 ? `, ${t('{n} with no price', { n: s.unknown })}` : ''}
                  </span>
                </span>
                {s.done > 0 && <button type="button" onClick={() => setModal({ trip: s.store || '' })} className={`${quietButtonClass} min-h-[44px]`} data-done-at={s.store || ''}>{s.store ? t('Done at {store}', { store: s.store }) : t('Done at this store')}</button>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-list-total>
            {rich(t('The whole list comes to about {amount}.'), { amount: <span className="font-semibold tabular-nums">{money(stops.reduce((n, s) => n + s.estimate_cents, 0), sign)}</span> })}
            {shop.grocery_budget && (
              <> {rich(t('{name} has {amount} left this month'), { name: shop.grocery_budget.name, amount: <span className="tabular-nums">{money(Math.max(0, shop.grocery_budget.left_cents), sign)}</span> })}
              {shop.grocery_budget.after_cents >= 0 ? rich(t(', and {amount} after this list.'), { amount: <span className="tabular-nums">{money(shop.grocery_budget.after_cents, sign)}</span> }) : rich(t(', so this list goes over by {amount}.'), { amount: <span className="font-semibold tabular-nums text-red-600" data-over>{money(-shop.grocery_budget.after_cents, sign)}</span> })}</>
            )}
          </p>
        </section>
      )}

      {!shopping && !bare && putAwayBox}
      {!shopping && !bare && coldLastBox}

      {!shopping && !next.unavailable && next.items.length === 0 && !nextOpen && !bare && (
        <button type="button" onClick={() => setNextOpen(true)} className={`${quietButtonClass} min-h-[44px] w-full justify-start`} data-next-trip-open>{t('Add for next trip')}</button>
      )}
      {!shopping && !next.unavailable && (next.items.length > 0 || nextOpen) && (
        <section className={cardClass} data-next-trip aria-label={t('The next-trip list')}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Next trip')}{next.items.length > 0 ? ` (${next.items.length})` : ''}</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">{t("Kept off today's list. They join the list once this trip is done.")}</p>
          {next.items.length === 0 ? <p className="mt-2 text-sm text-gray-400 dark:text-life-400">{t('Nothing yet. Tap "Save for later" on a line, or type something below.')}</p> : (
            <ul className="mt-1 divide-y divide-life-50 dark:divide-life-700">
              {next.items.map((it) => {
                const sale = it.sale || shop.next_deals?.[it.id] || null;
                return (
                  <li key={it.id} className="py-2" data-next-item={it.label}>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50">{it.label}{it.amount && <span className="ml-2 text-gray-500 dark:text-life-300">{it.amount}</span>}</span>
                      <button type="button" onClick={() => nextCall(() => axios.post(`/api/kitchen/next-trip/${it.id}/now`), load)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} data-next-now>{t('Put on the list now')}</button>
                      <button type="button" onClick={() => nextCall(() => axios.delete(`/api/kitchen/next-trip/${it.id}`))} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Take {name} off the next-trip list', { name: it.label })}>✕</button>
                    </div>
                    {sale && (
                      <p className={`text-xs ${sale.warn ? 'font-medium text-honey-700' : 'text-gray-500 dark:text-life-300'}`} data-next-sale={sale.warn ? 'warn' : 'ok'}>
                        {sale.over ? t('Sale ended {day}', { day: shortDay(sale.until) }) : sale.warn ? t('Sale ends {day}, before your next trip', { day: shortDay(sale.until) }) : t('On sale until {day}', { day: shortDay(sale.until) })}{sale.from === 'deal' ? ` ${t('(savings book)')}` : ''}
                      </p>
                    )}
                    <label className="flex min-h-[44px] items-center gap-2 text-xs text-gray-500 dark:text-life-300">{t('Sale ends')}
                      <input type="date" value={it.sale?.until || ''} onChange={(e) => nextCall(() => axios.put(`/api/kitchen/next-trip/${it.id}`, { sale_until: e.target.value || null }))} aria-label={t('Day the sale ends for {name}', { name: it.label })} className={`${inputClass} min-h-[44px] !w-40`} />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={(e) => { e.preventDefault(); if (!laterText.trim()) return; nextCall(() => axios.post('/api/kitchen/next-trip', { label: laterText }), () => setLaterText('')); }} className="mt-2 flex gap-2">
            <input value={laterText} onChange={(e) => setLaterText(e.target.value)} placeholder={t('Add for next trip')} aria-label={t('Add to the next-trip list')} className={`${inputClass} min-h-[44px]`} />
            <button type="submit" disabled={!laterText.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Keep')}</button>
          </form>
        </section>
      )}

      {!shopping && !wish.unavailable && wish.people.some((p) => p.items.length > 0) && (
        <section className={cardClass} data-wishlists aria-label={t('Wishlists')}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Wishlists')}</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Gifts you spotted. Someone who signs in never sees their own list.')}</p>
          {wish.people.filter((p) => p.items.length > 0).map((p) => (
            <div key={p.key} className="mt-2" data-wish-person={p.name}>
              <h3 className="text-sm font-medium text-gray-800 dark:text-life-50">{p.name}</h3>
              <ul className="divide-y divide-life-50 dark:divide-life-700">
                {p.items.map((it) => (
                  <li key={it.id} className="py-2" data-wish-item={it.label}>
                    <div className="flex items-center gap-2">
                      <span className={`min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50 ${it.got_on ? 'line-through opacity-60' : ''}`}>{it.label}
                        {it.cents !== null && <span className="ml-2 text-gray-500 dark:text-life-300">{money(it.cents, sign)}</span>}
                        {it.store && <span className="ml-2 text-gray-500 dark:text-life-300">{t('at {store}', { store: it.store })}</span>}
                      </span>
                      <button type="button" onClick={() => wishCall(() => axios.delete(`/api/wishlist/${it.id}`))} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Take {name} off the wishlist for {person}', { name: it.label, person: p.name })}>✕</button>
                    </div>
                    {it.note && <p className="text-xs text-gray-500 dark:text-life-300" data-wish-note><NoteText of={it.note} /></p>}
                    {it.link && <p className="text-xs"><a href={it.link} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center break-all text-life-700 underline dark:text-life-200" data-wish-link>{t('Open the link for {name}', { name: it.label })}</a></p>}
                    {it.sale && !it.got_on && (
                      <p className={`text-xs ${it.sale.soon ? 'font-medium text-honey-700' : 'text-gray-500 dark:text-life-300'}`} data-wish-sale>
                        {it.sale.over ? t('Sale ended {day}', { day: shortDay(it.sale.until) }) : t('Sale ends {day}', { day: shortDay(it.sale.until) })}
                      </p>
                    )}
                    <button type="button" onClick={() => wishCall(() => axios.put(`/api/wishlist/${it.id}`, { got: !it.got_on }))} aria-pressed={Boolean(it.got_on)} aria-label={it.got_on ? t('Put {name} back as not got for {person}', { name: it.label, person: p.name }) : t('Mark {name} got for {person}', { name: it.label, person: p.name })} className="min-h-[44px] px-1 text-xs text-life-700 hover:underline dark:text-life-200" data-wish-got>
                      {it.got_on ? t('Got it {day}. Not got yet?', { day: shortDay(it.got_on) }) : t('Mark got')}
                    </button>
                    <label className="flex min-h-[44px] items-center gap-2 text-xs text-gray-500 dark:text-life-300">{t('Sale ends')}
                      <input type="date" value={it.sale?.until || ''} onChange={(e) => wishCall(() => axios.put(`/api/wishlist/${it.id}`, { sale_until: e.target.value || null }))} aria-label={t('Day the sale ends for {name}', { name: it.label })} className={`${inputClass} min-h-[44px] !w-40`} />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {foundDone.length > 0 && (
        <div className={cardClass} data-got-it>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-life-300">{t('Got it ({n})', { n: done.length })}</h2>
            <button type="button" onClick={clearDone} className="min-h-[44px] px-1 text-xs text-life-600 hover:underline dark:text-life-200">{t('Clear these')}</button>
          </div>
          <ul>
            {foundDone.map((g) => {
              const l = lineOf(g);
              return (
                <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-0 py-1" data-got={g.label}>
                  <label className="min-h-11 -mx-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked onChange={() => tick(g)} aria-label={t('Not got {name}', { name: g.label })} className="h-5 w-5 accent-life-600" /></label>
                  <span className="min-w-0 flex-1 text-sm text-gray-400"><span className="line-through">{g.label} {g.amount}</span>{!g.amount && l.size && <span className="ml-1 text-xs">{l.size}</span>}{shop.snap_on && <SnapTag snap={l.snap} />}</span>
                  <button type="button" onClick={() => setModal({ price: g })} aria-label={t('Price of {name}', { name: g.label })}
                    className={`min-h-[44px] rounded px-1.5 text-sm ${l.price_cents === null ? 'text-life-600 underline dark:text-life-200' : l.assumed ? 'bg-honey-100 text-honey-700' : 'text-gray-700 dark:text-life-100'}`}>
                    {l.price_cents === null ? t('add price') : `${l.assumed ? '≈ ' : ''}${money(l.price_cents, sign)}`}
                  </button>
                  {!shopping && <span className="flex basis-full items-center gap-2 pl-8 text-xs" role="group" aria-label={t('Marks for {name}', { name: g.label })}>
                    {[['taxable', 'Taxable'], ['treat', 'Treat'], ['off_budget', 'Off budget']].map(([key, label]) => (
                      <button key={key} type="button" aria-pressed={l[key]} onClick={() => mark(g, { [key]: !l[key] })} data-mark={key}
                        className={`inline-flex min-h-[44px] items-center rounded-full px-3 ${l[key] ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{t(label)}</button>
                    ))}
                  </span>}
                </li>
              );
            })}
          </ul>
          {done.some((g) => lineOf(g).assumed) && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t("≈ is last time's price standing in. Tap it to put in what it really cost.")}</p>}
        </div>
      )}

      {/* The store tools, within reach of a thumb under the list, and the way to finish here. */}
      {shopping && (
        <div className="flex flex-wrap gap-2" data-shopping-tools>
          <button type="button" onClick={() => setModal({ tagNew: true })} className={`${quietButtonClass} min-h-[44px] flex-1`}><Icon of="receipt" /> {t('Price tag')}</button>
          <button type="button" onClick={() => setModal({ scan: true })} className={`${quietButtonClass} min-h-[44px] flex-1`}><Icon of="scan" /> {t('Scan')}</button>
          <button type="button" onClick={togglePrices} aria-pressed={showPrices} data-prices-toggle className={`${quietButtonClass} min-h-[44px] flex-1`}>{showPrices ? t('Hide prices') : t('Prices')}</button>
          {stops.filter((s) => s.done > 0).map((s) => (
            <button key={s.store || 'none'} type="button" onClick={() => setModal({ trip: s.store || '' })} className={`${buttonClass} min-h-[44px] basis-full`} data-done-at={s.store || ''}>{s.store ? t('Done at {store}', { store: s.store }) : t('Done at this store')}</button>
          ))}
        </div>
      )}

      {!shopping && shop.coupons.length === 0 && !bare && (
        <button type="button" onClick={() => setModal({ coupon: {} })} className={`${quietButtonClass} min-h-[44px] w-full justify-start`} data-coupon-add>{t('+ Add a coupon')}</button>
      )}
      {shop.coupons.length > 0 && <div className={cardClass}>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('Coupons')}</h2>
          <button type="button" onClick={() => setModal({ coupon: {} })} className="min-h-[44px] text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add a coupon')}</button>
        </div>
        {(
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {shop.coupons.map((c) => (
              <li key={c.id} className="flex items-start gap-3 py-2">
                <label className="min-h-11 -mx-3 -my-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={Boolean(c.used_on)} onChange={() => use(c)} disabled={!c.used_on && c.days_left !== null && c.days_left < 0} aria-label={t('Using {name} today', { name: c.label })} className="h-5 w-5 accent-life-600" /></label>
                <button type="button" onClick={() => setModal({ coupon: c })} className="min-w-0 flex-1 text-left text-sm">
                  <span className={c.days_left !== null && c.days_left < 0 ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}>{c.label}</span>
                  <span className="ml-2 font-medium text-life-700 dark:text-life-200">{couponWorth(c, sign)}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {[c.ingredient ? t('for {name}', { name: c.ingredient }) : t('for the whole trip'), c.store && t('at {store}', { store: c.store }), c.code && t('code {code}', { code: c.code }), c.note].filter(Boolean).join(' · ')}
                  </span>
                </button>
                {c.used_on ? <span className="text-xs text-life-700 dark:text-life-200">−{money(c.worth_cents, sign)}</span>
                  : runsOut(c) && <span className={`rounded px-1.5 text-[11px] ${c.days_left <= 2 ? 'bg-honey-100 text-honey-700' : 'text-gray-500 dark:text-life-300'}`}>{runsOut(c)}</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t("Check one to use it on today's trip.")}</p>
      </div>}

      {!shopping && shop.book.length === 0 && !bare && (
        <button type="button" onClick={() => setModal({ book: true })} className={`${quietButtonClass} min-h-[44px] w-full justify-start`} data-book-add>{t('+ Type in a savings book')}</button>
      )}
      {!shopping && shop.book.length > 0 && <div className={cardClass} data-book>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('Savings book')}</h2>
          <button type="button" onClick={() => setModal({ book: true })} className="min-h-[44px] text-sm text-life-600 hover:underline dark:text-life-200" data-book-add>{t('+ Type in a savings book')}</button>
        </div>
        {(
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {shop.book.map((b) => (
              <li key={b.id} className="flex items-center gap-2 py-1" data-book-item={b.item}>
                <span className="min-w-0 flex-1 text-sm">
                  <span className={b.state === 'over' ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}>{b.item}</span>
                  <span className="ml-2 font-medium text-life-700 dark:text-life-200">{dealWorth(b, sign)}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {[b.store && t('at {store}', { store: b.store }), b.state === 'soon' ? t('from {day}', { day: shortDay(b.starts_on) }) : b.state === 'over' ? t('ended') : b.expires_on ? t('until {day}', { day: shortDay(b.expires_on) }) : t('on now')].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button type="button" onClick={async () => setShop((await axios.delete(`/api/shopping/coupons/${b.id}`)).data)} aria-label={t('Take {name} out of the book', { name: b.item })} className="flex h-11 w-11 items-center justify-center text-gray-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ul>
        )}
      </div>}

      {!shopping && anyMoney && (
        <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-life-300">{t('Prices are shown in')}
          <select value={sign} onChange={async (e) => setShop((await axios.put('/api/shopping/settings', { currency: e.target.value })).data)} aria-label={t('Money sign')} className="rounded border border-life-200 bg-card px-1 py-0.5 text-gray-800 dark:border-life-700 dark:bg-life-800 dark:text-life-50">
            {[...new Set([sign, '$', '£', '€', 'kr', '¥', '₹', 'R'])].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      )}

      {gate.note}
      {modal?.price && (
        <Modal title={modal.price.label} onClose={() => setModal(null)}>
          <PriceForm line={lineOf(modal.price)} fixedSize={modal.price.amount} sign={sign} onTag={() => setModal({ tag: modal.price })} onSave={async (cents, size) => { await price(modal.price, cents, false, size); setModal(null); }} />
        </Modal>
      )}
      {modal?.tagNew && (
        <Modal title={t('Price tag')} onClose={() => setModal(null)}>
          <PriceTag line={null} lines={open} shop={shop} sign={sign} putAway={putAway} people={wish.unavailable ? [] : wish.people} house={!wish.unavailable} onSaved={(text, data, label) => { setModal(null); setMessage(text); if (data) setTreatSay(treatNote(shop, data, label, sign)); load(); }} />
        </Modal>
      )}
      {modal?.tag && (
        <Modal title={t('Price tag: {name}', { name: modal.tag.label })} onClose={() => setModal(null)}>
          <PriceTag line={modal.tag} lines={open} shop={shop} sign={sign} putAway={putAway} people={wish.unavailable ? [] : wish.people} house={!wish.unavailable} onSaved={(text, data, label) => { setModal(null); setMessage(text); if (data) setTreatSay(treatNote(shop, data, label, sign)); load(); }} />
        </Modal>
      )}
      {modal?.money && (
        <Modal title={t("This trip's money")} onClose={() => setModal(null)}>
          <TripMoneyForm trip={trip} period={shop.period} food={shop.grocery_budget} sign={sign} onSaved={(data) => { setShop(data); setModal(null); }} />
        </Modal>
      )}
      {modal?.trip !== undefined && (
        <Modal title={modal.trip ? t('Done at {store}', { store: modal.trip }) : t('Done at the store')} onClose={() => setModal(null)}>
          <TripDone key={modal.n} store={modal.trip} sign={sign} onDone={(text) => { setModal(null); setMessage(text); load(); setAgain((n) => n + 1); }} />
        </Modal>
      )}
      {modal?.lineScan && (
        <Modal title={t('Scan {name}', { name: modal.lineScan.label })} onClose={() => { setModal(null); load(); }}>
          <LineScan line={modal.lineScan} sign={sign} putAway={putAway} onChanged={load} onClose={() => { setModal(null); load(); }} />
        </Modal>
      )}
      {modal?.scan && (
        <Modal title={t('Scan a grocery')} onClose={() => { setModal(null); load(); }}>
          <ScanGrocery open={open} sign={sign} putAway={putAway} onChanged={load} />
        </Modal>
      )}
      {modal?.arrange && (
        <Modal title={t('Aisles at {store}', { store: shop.store })} onClose={() => setModal(null)}>
          <ArrangeAisles shop={shop} onSaved={(data) => { setShop(data); setModal(null); }} />
        </Modal>
      )}
      {modal?.share && (
        <Modal title={t('Share the list')} onClose={() => setModal(null)}>
          <ShareList items={items} lines={shop.lines} store={shop.store} startGrouping={by === 'shop' ? 'store' : 'aisle'} />
        </Modal>
      )}
      {modal?.card && <Modal title={t('Send a card')} onClose={() => setModal(null)}><GroceryCard items={open} /></Modal>}
      {modal?.paste && (
        <Modal title={t('Paste a list')} onClose={() => setModal(null)}>
          <PasteList onDone={(data) => {
            setItems(data.items); setModal(null); loadShop(); loadHome();
            setMessage(`${plural(data.added, 'Added {n} item', 'Added {n} items')}${data.already ? plural(data.already, ', and {n} was already on the list', ', and {n} were already on the list') : ''}.`);
          }} />
        </Modal>
      )}
      {modal?.scanNote && (
        <Modal title={t('Scan a note')} onClose={() => setModal(null)}>
          <ScanNote key={modal.n} onDone={(said) => { setModal(null); load(); setMessage(said); }} />
        </Modal>
      )}
      {modal?.usual && (
        <Modal title={modal.usual.label} onClose={() => setModal(null)}>
          <UsualForm line={lineOf(modal.usual)} snapOn={shop.snap_on} hasAmount={Boolean(modal.usual.amount)} extra={modal.usual.ingredient_id ? <LabelCheck ingredientId={modal.usual.ingredient_id} status={allergy} onChecked={loadAllergy} /> : null} onSave={async (body, marks) => {
            const was = lineOf(modal.usual);
            // Only what changed is sent, so fixing a SNAP tag (free for good) never waits on the store or size (part of the unlock).
            let data = shop;
            if (shop.snap_on && was.snap_food && (marks.snap ?? '') !== (was.snap_fix ?? '')) data = (await axios.put(`/api/shopping/snap-fix/${modal.usual.id}`, { fix: marks.snap || null })).data;
            if ((body.store ?? '') !== (was.usual_store || '') || (body.size ?? '') !== (was.usual_size || '')) data = (await axios.put(`/api/shopping/usual/${modal.usual.id}`, body)).data;
            if (marks.taxable !== was.taxable || marks.treat !== was.treat || marks.off_budget !== was.off_budget) data = (await axios.put(`/api/shopping/marks/${modal.usual.id}`, { taxable: marks.taxable, treat: marks.treat, off_budget: marks.off_budget })).data;
            setShop(data); setModal(null);
          }} />
        </Modal>
      )}
      {modal?.history && <Modal title={t('{name}: what it has cost', { name: modal.history.label })} onClose={() => setModal(null)}><History line={modal.history} sign={sign} /></Modal>}
      {modal?.book && (
        <Modal title={t("A store's savings book")} onClose={() => setModal(null)}>
          <BookForm shop={shop} onDone={(data, text) => { setShop(data); setModal(null); setMessage(text); }} />
        </Modal>
      )}
      {modal?.coupon && (
        <Modal title={modal.coupon.id ? modal.coupon.label : t('A coupon')} onClose={() => setModal(null)}>
          <CouponForm coupon={modal.coupon} sign={sign} lines={open.filter((g) => g.ingredient_id)} store={shop.store} onDone={(data) => { setShop(data); setModal(null); }} />
        </Modal>
      )}
    </div>
  );
}

/** Whole cents scaled so a list of parts adds up to a total: in proportion, with what is left over going to the largest. */
function scaled(parts, total) {
  const sum = parts.reduce((n, p) => n + p.cents, 0);
  if (parts.length === 0) return [];
  const out = parts.map((p) => (sum > 0 ? Math.floor(p.cents * total / sum) : 0));
  const rest = total - out.reduce((n, c) => n + c, 0);
  out[sum > 0 ? out.indexOf(Math.max(...out)) : 0] += rest;
  return out;
}

/**
 * Done shopping at a store: what the receipt came to (the estimate from the prices is filled in), the prices on the way
 * (change one and the estimate follows), and, if the receipt covers more than groceries, how it splits. The split is
 * suggested from what each thing belongs to: the week's meals, a project's supplies, the household.
 */
function TripDone({ store, sign, onDone }) {
  const [plan, setPlan] = useState(null);
  const [name, setName] = useState(store);
  const [total, setTotal] = useState('');
  const [touched, setTouched] = useState(false);          // the total was typed: the estimate no longer overwrites it
  const [split, setSplit] = useState(false);
  const [amounts, setAmounts] = useState({});             // by part key, typed
  const [places, setPlaces] = useState({});               // by part key: the category chosen
  const [prices, setPrices] = useState({});
  const [saves, setSaves] = useState({});                 // savings being typed, by line
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);         // while a receipt photo is being read
  const [read, setRead] = useState(null);                 // what was read, to be checked: { receipt, lines, fix: [{ id, full, saved }] }
  const [pasting, setPasting] = useState('');
  const [photo, setPhoto] = useState(null);               // the receipt photo, made small, as base64
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [seen, setSeen] = useState({ day: null, loose: 0, note: '' });
  const [away, setAway] = useState({});                 // checkout: the amount typed for a line that goes to the pantry, by line
  // A receipt photo handed over from the Ask box: taken once, here, and read as soon as the list is loaded.
  const handed = useRef(null);
  const handedTaken = useRef(false);
  const readHanded = useRef(null);
  const [source, setSource] = useState(null);           // how the handed photo was read, for the line at the top: { file, words, by, chosen }
  useEffect(() => { if (!handedTaken.current) { handedTaken.current = true; handed.current = photoHandoff.take('receipt'); } }, []);
  const load = useCallback(async () => {
    const { data } = await axios.get('/api/shopping/trip', { params: { store } });   // the lines are listed under the store they came with
    setPlan(data);
    return data;
  }, [store]);
  useEffect(() => { load().then((data) => { setTotal((data.estimate_cents / 100).toFixed(2)); setAmounts({}); }).catch(() => setPlan({ lines: [], parts: [], categories: [], projects: [], estimate_cents: 0, unpriced: 0 })); }, [load]);
  useEffect(() => {
    if (plan && handed.current && readHanded.current) { const got = handed.current; handed.current = null; setSource(got); readHanded.current(got.file, got.words); }
  }, [plan]);
  if (!plan) return null;
  const gaps = read ? receiptGaps(read.receipt.items, read.fix.map((f) => f.id), read.lines) : null;
  const totalCents = centsOf(total);
  const guess = totalCents === null ? [] : scaled(plan.parts, totalCents);
  const cents = (p, i) => (amounts[p.key] !== undefined ? centsOf(amounts[p.key]) : guess[i]);
  const placed = plan.parts.reduce((n, p, i) => n + (cents(p, i) ?? 0), 0);
  const off = totalCents === null ? 0 : totalCents - placed;
  const will = plan.lines.filter((l) => l.pantry === 'will');
  const skipped = plan.lines.filter((l) => l.pantry === 'not_food' || l.pantry === 'never_buy');
  // A line that did not come home leaves the buggy and stays on the list. One already in the pantry stays: ticking it off put it there.
  const takeOut = async (line) => {
    setError('');
    try {
      await axios.post(`/api/kitchen/grocery/${line.id}/tick`, { done: false, put_away: false });
      const data = await load();
      if (!touched) setTotal((data.estimate_cents / 100).toFixed(2));
    } catch (err) { setError(errorMessage(err, t("Couldn't take that out"))); }
  };
  // The checkout check: a line still on the list that did come along goes in the buggy now (checkout puts it away).
  const gotIt = async (line) => {
    setError('');
    try {
      await axios.post(`/api/kitchen/grocery/${line.id}/tick`, { done: true, put_away: false });
      const data = await load();
      if (!touched) setTotal((data.estimate_cents / 100).toFixed(2));
    } catch (err) { setError(errorMessage(err, t("Couldn't put that in the buggy"))); }
  };
  // Checked off, but the receipt did not ring it up: out of the buggy, and it stays on the list.
  const notRungUp = async (line) => {
    await takeOut(line);
    setRead((r) => (r ? { ...r, lines: r.lines.filter((l) => l.id !== line.id) } : r));
  };
  const setPrice = async (line, typed, savedTyped) => {
    const value = centsOf(typed ?? (line.cents === null ? '' : (line.cents / 100).toFixed(2)));
    if (value === null) return;
    const saved = savedTyped === undefined ? line.saved_cents : (centsOf(savedTyped) ?? 0);
    await axios.put(`/api/shopping/prices/${line.id}`, { cents: value, saved_cents: saved, assumed: false });
    setPrices((all) => ({ ...all, [line.id]: undefined }));
    setSaves((all) => ({ ...all, [line.id]: undefined }));
    const data = await load();
    if (!touched) setTotal((data.estimate_cents / 100).toFixed(2));
  };
  // The photo of a receipt: read on this device into words, then the words are sent to Life Is to find the lines. The photo itself goes nowhere until it is saved.
  const useWords = async (words) => {
    const { data } = await axios.post('/api/shopping/receipt', { text: words, from: store });
    if (data.receipt.items.length === 0) { setError(t("Couldn't find any lines on that. A sharper photo, straight on and in good light, reads best. You can also type the prices in by hand.")); return; }
    setRead({
      ...data,
      fix: data.receipt.items.map((it, i) => ({ id: data.ties[i].id === null ? '' : String(data.ties[i].id), full: (it.cents / 100).toFixed(2), saved: it.saved_cents ? (it.saved_cents / 100).toFixed(2) : '' })),
    });
  };
  // `already` is the words read off this photo already (by the Ask box, on this device or by the person's AI): nothing is read twice.
  const readReceiptFile = async (file, already) => {
    setError('');
    setProgress(t('Getting the reader ready…'));
    try {
      const { readPhotos, receiptPicture } = await import('../components/readPhoto');
      const words = already && already.trim() ? already : await readPhotos([file], setProgress);
      if (!words.trim()) { setError(t('No words could be read from that. A sharper photo, straight on and in good light, reads best.')); return; }
      setPhoto(await receiptPicture(file).catch(() => null));
      await useWords(words);
    } catch (err) { setError(err?.response ? errorMessage(err, t("Couldn't use that receipt")) : t("The photo couldn't be read on this device.")); } finally { setProgress(null); }
  };
  readHanded.current = readReceiptFile;
  const chooseReceipt = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) { setSource(null); await readReceiptFile(file); }
  };
  const mend = (i, change) => setRead((r) => ({ ...r, fix: r.fix.map((f, j) => (j === i ? { ...f, ...change } : f)) }));
  const useRead = async () => {
    setError('');
    try {
      const { receipt } = read;
      // Two receipt lines for one list line (two cans rung up one by one) add up to its price.
      const byLine = new Map();
      for (const f of read.fix) {
        const full = centsOf(f.full);
        const saved = f.saved === '' ? 0 : centsOf(f.saved);
        if (f.id === '' || full === null || saved === null || saved > full) continue;
        const was = byLine.get(f.id) ?? { full: 0, saved: 0 };
        byLine.set(f.id, { full: was.full + full, saved: was.saved + saved });
      }
      let used = 0;
      for (const [id, p] of byLine) {
        await axios.put(`/api/shopping/prices/${id}`, { cents: p.full - p.saved, saved_cents: p.saved, assumed: false });
        used += 1;
      }
      const data = await load();
      if (receipt.total_cents !== null) { setTotal((receipt.total_cents / 100).toFixed(2)); setTouched(true); } else if (!touched) setTotal((data.estimate_cents / 100).toFixed(2));
      if (!name.trim() && receipt.store) setName(receipt.store);
      setSeen({ day: receipt.day, loose: receipt.loose_saved_cents, note: `${plural(used, 'Prices updated for {n} item from the receipt', 'Prices updated for {n} items from the receipt')}${read.fix.some((f) => f.id === '') ? `. ${t('Lines not on the list were left out')}` : ''}.` });
      setRead(null);
    } catch (err) { setError(errorMessage(err, t("Couldn't use those"))); }
  };
  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const body = { store: name, from: store, total_cents: totalCents };
      body.saved_cents = plan.saved_cents + seen.loose;
      if (seen.day) body.day = seen.day;
      if (photo && keepPhoto) body.photo = photo;
      body.away = true;
      body.amounts = will.filter((l) => (away[l.id] ?? '').trim() !== '' && away[l.id].trim() !== l.adds).map((l) => ({ id: l.id, amount: away[l.id].trim() }));
      if (split && plan.parts.length > 0) body.parts = plan.parts.map((p, i) => ({ label: p.label, cents: cents(p, i), category_id: places[p.key] !== undefined ? (places[p.key] === '' ? null : Number(places[p.key])) : p.category_id, project_id: p.project_id, outside: p.key === 'outside' }));
      const { data } = await axios.post('/api/shopping/trip', body);
      let ask = '';
      try {
        const { data: d } = await axios.get('/api/shopping/drops');
        const mine = d.drops.filter((x) => x.store.toLowerCase() === data.store.toLowerCase());
        if (mine.length > 0) ask = ` ${t('Ask {store} for {list}.', { store: data.store, list: mine.map((x) => t('{amount} back on {item}', { amount: money(x.ask_cents, sign), item: x.item })).join(', ') })}`;
      } catch { /* the note is only a help */ }
      onDone(`${data.moved > 0 ? `${plural(data.moved, 'Moved {n} food to the pantry.', 'Moved {n} foods to the pantry.')} ` : ''}${plural(data.entries, 'Wrote {amount} for {store} as one spending entry.', 'Wrote {amount} for {store} as {n} spending entries.', { amount: money(data.total_cents, sign), store: data.store })}${data.saved_cents > 0 ? ` ${t('You saved {amount}.', { amount: money(data.saved_cents, sign) })}` : ''}${data.receipt ? ` ${t('The receipt photo is kept with it.')}` : ''} ${t("If the bank brings in the same charge later, it won't be counted again.")}${ask}`);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <form onSubmit={save} className="space-y-3" data-trip-modal>
      {plan.left?.length > 0 && (
        <section className="space-y-1 rounded-xl bg-honey-100 p-3 text-honey-700" data-left aria-label={t('Still on the list')}>
          <h3 className="font-semibold">{store ? t('Still on the list for {store}', { store }) : t('Still on the list')}</h3>
          <p className="text-xs">{t('Check these before you pay. Anything you leave stays on the list.')}</p>
          <ul className="divide-y divide-honey-400/30">
            {plan.left.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1 text-sm" data-left-line={l.label}>
                <span className="min-w-0 flex-1">{l.label}{l.amount && <span className="ml-2 opacity-80">{l.amount}</span>}{store && l.store === null && <span className="block text-xs opacity-80">{t('No store set')}</span>}</span>
                <button type="button" onClick={() => gotIt(l)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} aria-label={t('Got {name}', { name: l.label })} data-left-got>{t('Got it')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!store && <Field label={t('Which store *')}><input required list="my-shops" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></Field>}
      <div className="space-y-1" data-receipt-reader>
        <PhotoKindLine kind="receipt" source={source} />
        <label className={`${quietButtonClass} inline-flex min-h-[44px] cursor-pointer items-center gap-2`}>
          <Icon of="receipt" size={18} /> {progress ? progress : photo ? t('Read another photo') : t('Read a receipt photo')}
          <input type="file" accept="image/*" onChange={chooseReceipt} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of the receipt')} data-receipt-file />
        </label>
        <p className="text-xs text-gray-500 dark:text-life-300">{!source?.sent && <>{rich(t('The words are read {here}. Nothing is sent to anyone.'), { here: <span className="font-medium">{t('here on this device')}</span> })} </>}{t('Check off what you got first, so each line on the receipt can be matched to the list. You check everything before it is saved.')}</p>
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-life-700 dark:text-life-200">{t("Or paste or type the receipt's words")}</summary>
          <textarea rows={5} value={pasting} onChange={(e) => setPasting(e.target.value)} aria-label={t("The receipt's words")} className={inputClass} data-receipt-words />
          <button type="button" disabled={!pasting.trim()} onClick={async () => { setError(''); try { await useWords(pasting); } catch (err) { setError(errorMessage(err, t("Couldn't use that"))); } }} className={`${quietButtonClass} mt-1 min-h-[44px]`} data-receipt-read>{t('Read these words')}</button>
        </details>
      </div>
      {read && (
        <section className="space-y-2 rounded-xl bg-life-50/70 p-3 dark:bg-life-700/60" data-receipt-check aria-label={t('Check what was read')}>
          <h3 className="font-semibold text-life-800 dark:text-life-50">{t('Check what was read')}</h3>
          <p className="text-xs text-gray-600 dark:text-life-100" data-receipt-says>
            {[read.receipt.store && t('From {store}', { store: read.receipt.store }), read.receipt.total_cents !== null && t('total {amount}', { amount: money(read.receipt.total_cents, sign) }), read.receipt.tax_cents && t('tax {amount}', { amount: money(read.receipt.tax_cents, sign) }),
              read.receipt.said_saved_cents !== null && t('it says you saved {amount}', { amount: money(read.receipt.said_saved_cents, sign) })].filter(Boolean).join(', ') || t('No total was found')}.
            {read.receipt.adds_up === true && ` ${t('The lines add up to its subtotal.')}`}{read.receipt.adds_up === false && ` ${t('The lines do not add up to its subtotal, so look closely.')}`}
          </p>
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            {read.receipt.items.map((it, i) => (
              <li key={i} className="space-y-1 py-2 text-sm" data-receipt-line={it.text}>
                <span className="block text-gray-800 dark:text-life-50">{it.text}{it.saving_notes.length > 0 && <span className="block text-xs text-life-700 dark:text-life-200">{it.saving_notes.join(', ')}</span>}</span>
                <span className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-2">
                  <select value={read.fix[i].id} onChange={(e) => mend(i, { id: e.target.value })} aria-label={t('Which item on the list is {name}', { name: it.text })} className={`${inputClass} min-h-[44px]`}>
                    <option value="">{t('Not on the list')}</option>
                    {read.lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                  </select>
                  <input inputMode="decimal" value={read.fix[i].full} onChange={(e) => mend(i, { full: e.target.value })} aria-label={t('Full price of {name}', { name: it.text })} className={`${inputClass} min-h-[44px] text-right`} />
                  <input inputMode="decimal" value={read.fix[i].saved} onChange={(e) => mend(i, { saved: e.target.value })} placeholder={t('off')} aria-label={t('Saving on {name}', { name: it.text })} className={`${inputClass} min-h-[44px] text-right`} />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('The first price is the full price, the second is what came off. A line that is not on the list is left out.')}</p>
          {gaps && (gaps.missing.length > 0 || gaps.short.length > 0) && (
            <div className="space-y-1 rounded-lg bg-honey-100 p-2 text-sm text-honey-700" data-receipt-gaps>
              {gaps.missing.length > 0 && <p className="font-medium">{t('Checked off, but not found on the receipt:')}</p>}
              {gaps.missing.map((g) => (
                <p key={g.id} className="flex flex-wrap items-center gap-x-2" data-receipt-missing={g.label}>
                  <span className="min-w-0 flex-1">{g.label}</span>
                  <button type="button" onClick={() => notRungUp(g)} className="inline-flex min-h-[44px] items-center underline" aria-label={t('Take {name} out of the buggy', { name: g.label })}>{t('Take out')}</button>
                </p>
              ))}
              {gaps.short.map((g) => <p key={g.id} data-receipt-short={g.label}>{t('{name}: the list says {want}, the receipt has {got}', { name: g.label, want: g.want, got: g.got })}</p>)}
              <p className="text-xs">{t('The photo can miss a line, so check the paper receipt. Ask the store about anything you paid for and did not get.')}</p>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setRead(null)} className={`${quietButtonClass} min-h-[44px]`}>{t('Not now')}</button>
            <button type="button" onClick={useRead} className={`${buttonClass} min-h-[44px]`} data-receipt-use>{t('Use these')}</button>
          </div>
        </section>
      )}
      {seen.note && <p className="text-xs text-life-700 dark:text-life-200" data-receipt-note>{seen.note}</p>}
      {photo && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} className="h-5 w-5 accent-life-600" data-keep-photo /> {t('Keep the photo with the spending')}
        </label>
      )}
      {plan.lines.length > 0 && (
        <section className="space-y-2 rounded-xl bg-life-50/70 p-3 dark:bg-life-700/60" data-checkout aria-label={t('Checkout')}>
          <h3 className="font-semibold text-life-800 dark:text-life-50">{t('Checkout')}</h3>
          <p className="text-xs text-gray-600 dark:text-life-100">{t('Check what came home. Take out anything that did not, and fix an amount. Then it all goes in the pantry.')}</p>
          <ul className="divide-y divide-life-100 dark:divide-life-700" aria-label={t('In the buggy')}>
            {plan.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1 text-sm" data-checkout-line={l.label} data-pantry={l.pantry}>
                <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{l.label}
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {l.pantry === 'in' ? t('Already in the pantry') : l.pantry === 'will' ? t('Goes in the pantry') : l.pantry === 'never_buy' ? t('A food you never buy, so it stays out of the pantry') : t('Not food, so it stays out of the pantry')}
                  </span>
                </span>
                {l.pantry === 'will' && <input value={away[l.id] ?? l.adds} onChange={(e) => setAway({ ...away, [l.id]: e.target.value })} aria-label={t('Amount of {name} that came home', { name: l.label })} className={`${inputClass} min-h-[44px] !w-24 text-right`} data-checkout-amount />}
                {l.pantry !== 'in' && <button type="button" onClick={() => takeOut(l)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} aria-label={t('Take {name} out of the buggy', { name: l.label })} data-checkout-out>{t('Take out')}</button>}
              </li>
            ))}
          </ul>
          <p className="text-sm text-gray-700 dark:text-life-100" data-checkout-count>
            {will.length > 0 ? plural(will.length, '{n} food goes in the pantry.', '{n} foods go in the pantry.') : t('Nothing more goes in the pantry.')}
            {skipped.length > 0 && ` ${t('Left out: {list}.', { list: skipped.map((l) => l.label).join(', ') })}`}
          </p>
        </section>
      )}
      <ul className="divide-y divide-life-50 dark:divide-life-700" aria-label={t('What was got')}>
        {plan.lines.length === 0 && <li className="py-2 text-sm text-gray-500 dark:text-life-300">{t('Nothing from the list is in the buggy for this store. You can still write down what the receipt came to.')}</li>}
        {plan.lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2 py-1 text-sm">
            <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{l.label}{plan.snap && <SnapTag snap={l.snap} />}{l.assumed && <span className="ml-1 text-xs text-gray-500 dark:text-life-300">{t("(last time's price)")}</span>}
              {l.saved_cents > 0 && <span className="block text-xs text-life-700 dark:text-life-200" data-saved-note>{t('{full}, {saved} off, paid {paid}', { full: money(l.cents + l.saved_cents, sign), saved: money(l.saved_cents, sign), paid: money(l.cents, sign) })}</span>}</span>
            <input inputMode="decimal" aria-label={t('Price of {name}', { name: l.label })} value={prices[l.id] ?? (l.cents === null ? '' : (l.cents / 100).toFixed(2))} placeholder={t('paid')}
              onChange={(e) => setPrices({ ...prices, [l.id]: e.target.value })} onBlur={(e) => { if (prices[l.id] !== undefined) setPrice(l, e.target.value); }} className={`${inputClass} min-h-[44px] !w-20 text-right`} />
            <input inputMode="decimal" aria-label={t('Saved on {name}', { name: l.label })} value={saves[l.id] ?? (l.saved_cents > 0 ? (l.saved_cents / 100).toFixed(2) : '')} placeholder={t('off')}
              onChange={(e) => setSaves({ ...saves, [l.id]: e.target.value })} onBlur={(e) => { if (saves[l.id] !== undefined) setPrice(l, prices[l.id], e.target.value); }} className={`${inputClass} min-h-[44px] !w-16 text-right`} />
          </li>
        ))}
      </ul>
      <Field label={t('What the receipt came to ({sign}) *', { sign })}>
        <input required inputMode="decimal" autoFocus value={total} onChange={(e) => { setTotal(e.target.value); setTouched(true); }} aria-label={t('Receipt total')} data-trip-total className={inputClass} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300" data-trip-estimate>
        {t('The prices paid come to {amount}', { amount: money(plan.estimate_cents, sign) })}{plan.saved_cents > 0 ? ` ${t('({amount} saved)', { amount: money(plan.saved_cents, sign) })}` : ''}{plan.unpriced > 0 ? plural(plan.unpriced, ', and {n} item has no price', ', and {n} items have no price') : ''}. {t('Tax and anything not on the list are in the receipt, not here.')}
      </p>
      {plan.snap && <p className="text-xs text-gray-500 dark:text-life-300" data-trip-snap>{t('SNAP {snap}, other {other}.', { snap: money(plan.snap.snap_cents, sign), other: money(plan.snap.other_cents, sign) })} {t(SNAP_NOTE)}</p>}
      {plan.parts.length > 0 && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} data-split-toggle className="h-5 w-5 accent-life-600" /> {t('Split this receipt')}{plan.parts.length > 1 ? ` (${plan.parts.map((p) => partName(p).toLowerCase()).join(', ')})` : ''}
        </label>
      )}
      {split && (
        <div className="space-y-2" data-split>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Worked out from what each item is for. Change an amount if the receipt says different.')}</p>
          {plan.parts.map((p, i) => (
            <div key={p.key} className="flex flex-wrap items-center gap-2 text-sm" data-part={p.key}>
              <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{partName(p)}<span className="block text-xs text-gray-500 dark:text-life-300">{plural(p.lines, '{n} item', '{n} items')}</span></span>
              {p.project_id === null && (
                <select aria-label={t('Category for {name}', { name: partName(p) })} value={places[p.key] ?? (p.category_id ?? '')} onChange={(e) => setPlaces({ ...places, [p.key]: e.target.value })} className={`${inputClass} !w-32`}>
                  <option value="">{t('No category')}</option>
                  {plan.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input inputMode="decimal" aria-label={t('Amount for {name}', { name: partName(p) })} value={amounts[p.key] ?? (guess[i] === undefined ? '' : (guess[i] / 100).toFixed(2))} onChange={(e) => setAmounts({ ...amounts, [p.key]: e.target.value })} className={`${inputClass} !w-24 text-right`} />
            </div>
          ))}
          <p className={`text-sm ${off === 0 ? 'text-gray-600 dark:text-life-100' : 'text-red-600'}`} data-split-left>{off === 0 ? t('The parts add up to the receipt.') : off > 0 ? t('{amount} still to place.', { amount: money(Math.abs(off), sign) }) : t('{amount} too much.', { amount: money(Math.abs(off), sign) })}</p>
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={totalCents === null || !name.trim() || (split && off !== 0)} className={buttonClass} data-trip-save>{will.length > 0 ? t('Put away and write it down') : t('Write it down')}</button></div>
    </form>
  );
}

function PriceForm({ line, fixedSize, sign, onSave, onTag }) {
  const [text, setText] = useState(line.price_cents === null ? '' : (line.price_cents / 100).toFixed(2));
  const [size, setSize] = useState(line.size || line.last?.amount || '');
  const cents = centsOf(text);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(text.trim() === '' ? null : cents, fixedSize ? null : size); }} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('What it cost ({sign})', { sign })}><input autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /></Field>
        {fixedSize ? <Field label={t('For')}><input value={fixedSize} disabled className={inputClass} /></Field>
          : <Field label={t('The size you bought')}><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz, 2 lb, 6" className={inputClass} /></Field>}
      </div>
      {!fixedSize && <p className="text-xs text-gray-500 dark:text-life-300">{t('With a size, stores and package sizes can be compared for one ounce, pound or each.')}</p>}
      {line.assumed && <p className="text-xs text-gray-500 dark:text-life-300">{t("This is last time's price, standing in. Saving it here records it as what you paid today.")}</p>}
      <button type="button" onClick={onTag} className={`${quietButtonClass} min-h-[44px]`} data-price-tag-from-price>{t('Read a price tag photo')}</button>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onSave(null)} className="text-sm text-red-600 hover:underline">{t('No price')}</button>
        <button type="submit" disabled={text.trim() !== '' && cents === null} className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

function History({ line, sign }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { axios.get(`/api/shopping/prices/${line.id}/history`).then(({ data }) => setRows(data)).catch(() => setRows([])); }, [line.id]);
  if (!rows) return null;
  if (rows.length === 0) return <p className="text-sm text-gray-600 dark:text-life-100">{t('No prices yet.')}</p>;
  const lowest = Math.min(...rows.map((r) => r.cents));
  return (
    <ul className="divide-y divide-life-50 dark:divide-life-700">
      {rows.map((r, i) => (
        <li key={`${r.day}-${i}`} className="flex items-baseline gap-2 py-1.5 text-sm">
          <span className="w-20 font-medium text-gray-800 dark:text-life-50">{money(r.cents, sign)}</span>
          <span className="flex-1 text-gray-600 dark:text-life-200">{[r.saved_cents > 0 && t('{saved} off, paid {paid}', { saved: money(r.saved_cents, sign), paid: money(r.cents - r.saved_cents, sign) }), r.amount && t('for {amount}', { amount: r.amount }), r.store].filter(Boolean).join(' · ')}</span>
          {rows.length > 1 && r.cents === lowest && <span className="rounded bg-life-100 px-1.5 text-[11px] text-life-700">{t('lowest')}</span>}
          <span className="text-xs text-gray-500 dark:text-life-300">{fromDateInput(r.day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </li>
      ))}
    </ul>
  );
}

/** A store's monthly savings book, typed in a line to a thing: "Coffee 4.00", "Cereal 20%". */
function BookForm({ shop, onDone }) {
  const [store, setStore] = useState(shop.store || shop.stores[0] || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const { data } = await axios.post('/api/shopping/book', { store: store || null, text, starts_on: from || null, expires_on: to || null });
      onDone(data.summary, `${plural(data.added, 'Put {n} item in the savings book', 'Put {n} items in the savings book')}${data.skipped.length ? `. ${t("Couldn't read: {list}", { list: data.skipped.join('; ') })}` : ''}.`);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-book-form>
      <Field label={t('Which store *')}><input required list="my-shops" value={store} onChange={(e) => setStore(e.target.value)} aria-label={t('Store for the book')} className={`${inputClass} min-h-[44px]`} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Starts')}><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('Book starts')} className={`${inputClass} min-h-[44px]`} /></Field>
        <Field label={t('Ends')}><input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('Book ends')} className={`${inputClass} min-h-[44px]`} /></Field>
      </div>
      <Field label={t('One item to a line, with what comes off *')}>
        <textarea required rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("The book's savings")} placeholder={t('Coffee 4.00\nEggs 1.00\nCereal 20%')} className={inputClass} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Dollars off (4.00) or a percent (20%). The list then says which items on it have a saving now. Nothing is used by itself.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={!store.trim() || !text.trim()} className={`${buttonClass} min-h-[44px]`} data-book-save>{t('Put them in the book')}</button></div>
    </form>
  );
}

function CouponForm({ coupon, sign, lines, store, onDone }) {
  const [form, setForm] = useState({
    label: coupon.label || '', grocery_id: '', kind: coupon.percent_off != null ? 'percent' : 'money',
    value: coupon.percent_off != null ? String(coupon.percent_off) : coupon.cents_off != null ? (coupon.cents_off / 100).toFixed(2) : '',
    store: coupon.store ?? store ?? '', code: coupon.code || '', expires_on: coupon.expires_on || '', note: coupon.note || '',
  });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = {
      label: form.label, grocery_id: form.grocery_id === '' ? null : Number(form.grocery_id), cents_off: form.kind === 'money' ? centsOf(form.value) : null,
      percent_off: form.kind === 'percent' ? Number(form.value) : null, store: form.store || null, code: form.code || null, expires_on: form.expires_on || null, note: form.note || null,
    };
    try { onDone((coupon.id ? await axios.put(`/api/shopping/coupons/${coupon.id}`, body) : await axios.post('/api/shopping/coupons', body)).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const remove = async () => onDone((await axios.delete(`/api/shopping/coupons/${coupon.id}`)).data);
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What it says *')}><input required autoFocus={!coupon.id} value={form.label} onChange={set('label')} placeholder={t('e.g. $2 off any coffee')} className={inputClass} /></Field>
      {!coupon.id ? (
        <Field label={t("What it's for")}>
          <select value={form.grocery_id} onChange={set('grocery_id')} className={inputClass}>
            <option value="">{t('The whole trip')}</option>
            {lines.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </Field>
      ) : <p className="text-xs text-gray-500 dark:text-life-300">{coupon.ingredient ? t('For {name}.', { name: coupon.ingredient }) : t('For the whole trip.')}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('It takes off')}>
          <select value={form.kind} onChange={set('kind')} className={inputClass}><option value="money">{t('An amount ({sign})', { sign })}</option><option value="percent">{t('A percentage (%)')}</option></select>
        </Field>
        <Field label={form.kind === 'money' ? t('How much ({sign}) *', { sign }) : t('How much (%) *')}><input required inputMode="decimal" value={form.value} onChange={set('value')} placeholder={form.kind === 'money' ? '2.00' : '10'} className={inputClass} /></Field>
        <Field label={t('Only at')}><input list="my-shops" value={form.store} onChange={set('store')} placeholder={t('any store')} className={inputClass} /></Field>
        <Field label={t('Good until')}><input type="date" value={form.expires_on} onChange={set('expires_on')} className={inputClass} /></Field>
        <Field label={t('Code, if it has one')}><input value={form.code} onChange={set('code')} className={inputClass} /></Field>
        <Field label={t('A note')}><input value={form.note} onChange={set('note')} placeholder={t('in the app, in the drawer…')} className={inputClass} /></Field>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-between">
        {coupon.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">{t('Remove')}</button> : <span />}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

/**
 * Scan something in the store. Known and on the list: type its price and it goes in the cart. Not seen
 * before: say which thing on the list it is (or add it), and it's known from then on.
 */
function ScanGrocery({ open, sign, putAway, onChanged }) {
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState(null);           // what the last scan turned out to be
  const [product, setProduct] = useState(null);     // its name from the lookup, when that's on
  const [text, setText] = useState('');
  const [which, setWhich] = useState('');
  const [name, setName] = useState('');
  const [size, setSize] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const again = () => { setSeen(null); setProduct(null); setText(''); setWhich(''); setName(''); setSize(''); setError(''); setRound(round + 1); };
  const look = useCallback(async (code) => {
    setDone(''); setError('');
    try {
      const { data } = await axios.get('/api/shopping/scan', { params: { code } });
      setSeen(data);
      setSize(data.ingredient?.size || data.last?.amount || '');
      if (!data.ingredient) {
        // A new product: if looking groceries up is on, ask what it's called, to save typing.
        const found = await lookUpProduct(data.barcode);
        if (found) { setProduct(found); setName(found.name); setSize(found.size || ''); }
      }
    } catch (err) { setError(errorMessage(err, t("Couldn't look that up"))); setSeen({ failed: true }); }
  }, []);
  if (!seen) return <div className="space-y-2">{done && <p className="rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800">{done}</p>}<Scanner key={round} onCode={look} label={t('Point the camera at the barcode on the package')} /></div>;
  const another = <button type="button" onClick={again} className={quietButtonClass}>{t('Scan another')}</button>;
  if (seen.failed) return <div className="space-y-3"><p className="text-sm text-red-600">{error}</p>{another}</div>;

  const inTrolley = async (line, barcode) => {
    try {
      await axios.post(`/api/kitchen/grocery/${line.id}/tick`, { done: true, put_away: putAway });
      const cents = centsOf(text);
      const bought = line.amount ? null : size.trim() || null;   // the list's own amount stands when it has one
      if (cents !== null) await axios.put(`/api/shopping/prices/${line.id}`, { cents, barcode, size: bought });
      else if (seen.last) await axios.put(`/api/shopping/prices/${line.id}`, { cents: seen.last.cents, assumed: true, barcode, size: bought });
      onChanged();
      setDone(cents !== null ? t('{name} is in the buggy at {amount}.', { name: line.label, amount: money(cents, sign) })
        : seen.last ? t("{name} is in the buggy (≈ {amount}, last time's price).", { name: line.label, amount: money(seen.last.cents, sign) }) : t('{name} is in the buggy.', { name: line.label }));
      again();
    } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); }
  };
  const addToList = async (label) => {
    const { data } = await axios.post('/api/kitchen/grocery', { label });
    onChanged();
    // The line just added is the newest one still to get.
    return data.filter((g) => !g.done).reduce((a, b) => (b.id > a.id ? b : a));
  };
  // Say what a new barcode is: one of the lines, or something new that goes on the list.
  const teach = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const line = which === '' ? await addToList(name) : { id: Number(which) };
      const label = product ? [product.name, product.brand, product.size].filter(Boolean).join(', ') : null;
      setSeen((await axios.put('/api/shopping/scan', { code: seen.barcode, grocery_id: line.id, product: label, size: size.trim() || null })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };

  if (!seen.ingredient) {
    return (
      <form onSubmit={teach} className="space-y-3">
        <p className="text-sm text-gray-800 dark:text-life-50">{rich(t("Life Is hasn't seen this one before ({barcode}). Say what it is once, and it's known from then on."), { barcode: <span className="font-mono">{seen.barcode}</span> })}</p>
        {product && <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50"><span className="block text-xs text-gray-500 dark:text-life-300">{t("Open Food Facts says it's")}</span>{[product.name, product.brand, product.size].filter(Boolean).join(' · ')}</p>}
        <Field label={t("It's this, on the list")}>
          <select value={which} onChange={(e) => setWhich(e.target.value)} className={inputClass}>
            <option value="">{t('Something not on the list yet')}</option>
            {open.filter((g) => g.ingredient_id).map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </Field>
        {which === '' && <Field label={t('What to call it on the list *')}><input required value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. coffee')} className={inputClass} /></Field>}
        <Field label={t('The size on the package')}><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz, 400 g, 6" className={inputClass} /></Field>
        {which === '' && <p className="text-xs text-gray-500 dark:text-life-300">{t('Use the everyday name ("coffee", not the brand), so recipes and the pantry know it as the same thing. It\'s added to the list.')}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">{another}<button type="submit" className={buttonClass}>{t("That's what it is")}</button></div>
      </form>
    );
  }
  const what = <p className="text-sm text-gray-800 dark:text-life-50"><span className="font-medium">{seen.ingredient.name}</span>{(seen.ingredient.product || seen.ingredient.size) && <span className="block text-xs text-gray-500 dark:text-life-300">{[seen.ingredient.product, seen.ingredient.size].filter(Boolean).join(' · ')}</span>}</p>;
  const lastLine = seen.last && <p className="text-xs text-gray-500 dark:text-life-300">{t('Last time {amount}', { amount: money(seen.last.cents, sign) })}{seen.last.amount ? ` ${t('for {amount}', { amount: seen.last.amount })}` : ''}{seen.last.store ? ` ${t('at {store}', { store: seen.last.store })}` : ''}, {shortDay(seen.last.day)}.</p>;
  if (seen.line?.done) return <div className="space-y-3">{what}<p className="text-sm text-gray-600 dark:text-life-100">{t("That's already in the buggy.")}</p>{lastLine}{another}</div>;
  if (!seen.line) {
    return (
      <div className="space-y-3">
        {what}{lastLine}
        <p className="text-sm text-gray-600 dark:text-life-100">{t("It isn't on the list.")}</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">{another}
          <button type="button" onClick={async () => { const line = await addToList(seen.ingredient.name); setSeen({ ...seen, line: { id: line.id, label: line.label, amount: line.amount, done: false } }); }} className={buttonClass}>{t('Add it to the list')}</button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); inTrolley(seen.line, seen.barcode); }} className="space-y-3">
      {what}
      <p className="text-sm text-gray-600 dark:text-life-100">{t('On the list')}{seen.line.amount ? `: ${seen.line.amount}` : ''}.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('What it costs ({sign})', { sign })}><input autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={seen.last ? (seen.last.cents / 100).toFixed(2) : t('price')} className={inputClass} /></Field>
        {!seen.line.amount && <Field label={t('Size')}><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz" className={inputClass} /></Field>}
      </div>
      {lastLine}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-end gap-2">{another}<button type="submit" className={buttonClass}>{t('In the buggy')}</button></div>
    </form>
  );
}

/**
 * Scan from one line of the list. A barcode not seen before is taught as this line's grocery (a grocery can
 * have several barcodes: store brand, organic). The line is ticked off as soon as the scan matches, with
 * last time's price standing in (marked assumed) until a price is typed. A barcode known as something else
 * is asked about, never changed without a say.
 */
function LineScan({ line, sign, putAway, onChanged, onClose }) {
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState(null);           // what the scan turned out to be
  const [step, setStep] = useState('scan');         // scan, ask (it's something else), price, or failed
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const again = () => { setSeen(null); setStep('scan'); setText(''); setTouched(false); setError(''); setRound((n) => n + 1); };

  // The scan matched: the line goes in the buggy, with last time's price standing in unless one is typed next.
  const take = async (data) => {
    await axios.post(`/api/kitchen/grocery/${line.id}/tick`, { done: true, put_away: putAway });
    if (data.last) await axios.put(`/api/shopping/prices/${line.id}`, { cents: data.last.cents, assumed: true, barcode: data.barcode });
    onChanged();
    setSeen(data); setText(data.last ? (data.last.cents / 100).toFixed(2) : ''); setTouched(false); setStep('price');
  };
  const look = useCallback(async (code) => {
    setError('');
    try {
      const { data } = await axios.get('/api/shopping/scan', { params: { code } });
      if (data.ingredient && data.ingredient.id !== line.ingredient_id) { setSeen(data); setStep('ask'); return; }
      if (data.ingredient) { await take(data); return; }
      // New to Life Is: this barcode is this line's grocery from now on.
      const found = await lookUpProduct(data.barcode);
      const label = found ? [found.name, found.brand, found.size].filter(Boolean).join(', ') : null;
      await take((await axios.put('/api/shopping/scan', { code: data.barcode, grocery_id: line.id, product: label, size: found?.size || null })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't look that up"))); setStep('failed'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line.id, line.ingredient_id, putAway]);
  const guard = (fn) => async () => { setError(''); try { await fn(); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); } };
  const inPlace = guard(() => take(seen));
  const fromNow = guard(async () => take((await axios.put('/api/shopping/scan', { code: seen.barcode, grocery_id: line.id })).data));
  const finish = async (e) => {
    e.preventDefault();
    const cents = centsOf(text);
    try {
      if (touched && cents !== null) await axios.put(`/api/shopping/prices/${line.id}`, { cents, barcode: seen.barcode });
      onChanged(); onClose();
    } catch (err) { setError(errorMessage(err, t("Couldn't save that price"))); }
  };

  if (step === 'scan') return <Scanner key={round} onCode={look} label={t('Point the camera at the barcode on the {name}', { name: line.label.toLowerCase() })} />;
  if (step === 'failed') return <div className="space-y-3"><p className="text-sm text-red-600">{error}</p><button type="button" onClick={again} className={quietButtonClass}>{t('Scan again')}</button></div>;
  if (step === 'ask') {
    return (
      <div className="space-y-3" data-in-place>
        <p className="text-sm font-medium text-gray-800 dark:text-life-50">{t('This is {found}. Get it in place of {name} this time?', { found: seen.ingredient.name.toLowerCase(), name: line.label.toLowerCase() })}</p>
        {seen.ingredient.product && <p className="text-xs text-gray-500 dark:text-life-300">{seen.ingredient.product}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-col gap-2">
          <button type="button" onClick={inPlace} className={buttonClass}>{t('Yes, get it this time')}</button>
          <button type="button" onClick={fromNow} className={quietButtonClass}>{t("It's {name} from now on", { name: line.label.toLowerCase() })}</button>
          <button type="button" onClick={again} className={quietButtonClass}>{t('Scan again')}</button>
        </div>
      </div>
    );
  }
  const last = seen.last;
  return (
    <form onSubmit={finish} className="space-y-3" data-line-scan-price>
      <p className="rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800">{t('{name} is in the buggy.', { name: line.label })}</p>
      <Field label={t('What it costs ({sign})', { sign })}>
        <input autoFocus inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); setTouched(true); }} placeholder={t('price')} className={inputClass} />
      </Field>
      {last
        ? <p className="text-xs text-gray-500 dark:text-life-300">{t('Last time {amount}', { amount: money(last.cents, sign) })}{last.amount ? ` ${t('for {amount}', { amount: last.amount })}` : ''}{last.store ? ` ${t('at {store}', { store: last.store })}` : ''}, {shortDay(last.day)}. {t('Leave it as it is and that price is used, marked as a guess.')}</p>
        : <p className="text-xs text-gray-500 dark:text-life-300">{t('No price yet. Type one, or leave it empty.')}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Done')}</button></div>
    </form>
  );
}

/**
 * A photo of a shelf price tag, read on this device (nothing is sent anywhere). The price it finds is put in a box to check or fix,
 * and saving it is the same as typing a price: the line goes in the buggy at that price. With no line chosen (line is null), the
 * tag is for a line on the list the person names, or for a new item, which is added to the list and put in the buggy. Sold by the
 * pound: the price per pound is kept and the person types the weight.
 */
function PriceTag({ line, lines, shop, sign, putAway, people = [], house = false, onSaved }) {
  const shopLine = (line && shop.lines.find((l) => l.id === line.id)) || { last: null, usual_size: '', price_cents: null, taxable: false, per_lb_cents: null };
  const trip = shop.trip;
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [found, setFound] = useState(null);             // what the words said: { prices, unit, size, per_lb_cents, by_the_pound }
  const [text, setText] = useState('');
  const [size, setSize] = useState('');
  const [pasting, setPasting] = useState('');
  const [item, setItem] = useState('');                 // with no line chosen: what the tag is for
  const [byPound, setByPound] = useState(false);
  const [perLbText, setPerLbText] = useState('');
  const [weightText, setWeightText] = useState('');
  const [where, setWhere] = useState('buggy');          // where the tag goes: 'buggy' (today), 'next' (next-trip list), 'wish' (a person's wishlist) or 'house' (the house wishlist)
  const [person, setPerson] = useState(people[0]?.key || '');
  const [storeText, setStoreText] = useState(shop.store || '');
  const [saleDay, setSaleDay] = useState('');
  const lastPerLb = shopLine.per_lb_cents ?? shopLine.last?.per_lb_cents ?? null;
  const useWords = (words) => {
    const read = readPriceTag(words);
    setFound(read);
    // With no line chosen, a line on the list named on the tag is the one.
    if (!line && !item.trim()) { const named = lines.find((g) => words.toLowerCase().includes(g.label.toLowerCase())); if (named) setItem(named.label); }
    if (read.by_the_pound) { setError(''); setByPound(true); setPerLbText((read.per_lb_cents / 100).toFixed(2)); setText(''); return; }
    if (read.price === null) { setError(t("Couldn't find a price in that. Try again with the tag straight on and in good light, or type the price below.")); return; }
    setError('');
    setByPound(false);
    setText((read.price / 100).toFixed(2));
    if (!line?.amount && read.size) setSize(read.size);
  };
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setFound(null);
    setProgress(t('Getting the reader ready…'));
    try {
      const { readPhotos } = await import('../components/readPhoto');
      const words = await readPhotos([file], setProgress);
      if (!words.trim()) { setError(t("Couldn't read any words from that photo. Try again with the tag straight on and in good light, or type the price below.")); return; }
      useWords(words);
    } catch { setError(t("The photo couldn't be read on this device. You can type the price below.")); } finally { setProgress(null); }
  };
  const perLb = centsOf(perLbText);
  const weight = Number.parseFloat(weightText.replace(',', '.'));
  const weightOk = Number.isFinite(weight) && weight > 0 && weight <= 999;
  const pound = byPound && where === 'buggy';
  const cents = pound ? (perLb !== null && weightOk ? Math.round(perLb * weight) : null) : centsOf(text);
  // Budget first: what the trip budget has left once this is in the buggy (with tax when the item is marked taxable).
  const taxOn = (c) => (shopLine.taxable ? Math.round(c * trip.tax_bp / 10000) : 0);
  const budgetAfter = trip.left_cents !== null && cents !== null
    ? trip.left_cents - (cents + taxOn(cents)) + (line?.done && shopLine.price_cents !== null ? shopLine.price_cents + taxOn(shopLine.price_cents) : 0) : null;
  const name = line ? line.label : item.trim();
  // A gentle note when the pantry already has this food. Nothing is blocked, and it can be dismissed for this item.
  const [have, setHave] = useState(null);
  const [haveShut, setHaveShut] = useState('');
  useEffect(() => {
    if (!name) { setHave(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => { axios.get('/api/kitchen/grocery/have', { params: { name } }).then(({ data }) => { if (live) setHave(data); }).catch(() => { if (live) setHave(null); }); }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [name]);
  const save = async (e) => {
    e.preventDefault();
    if (!name || (where === 'buggy' && cents === null)) return;
    setError('');
    if (where !== 'buggy') {
      try {
        if (where === 'next') {
          const same = line || lines.find((g) => g.label.toLowerCase() === name.toLowerCase());
          await axios.post('/api/kitchen/next-trip', { ...(same ? { grocery_id: same.id } : { label: name }), sale_until: saleDay || null });
          onSaved(saleDay ? t('{name} is on the next-trip list, with the sale ending {day}.', { name, day: shortDay(saleDay) }) : t('{name} is on the next-trip list.', { name }), null, name);
        } else if (where === 'house') {
          await axios.post('/api/house-wishlist', { label: name, cents, store: storeText.trim() || null });
          onSaved(t('{name} is on the house wishlist.', { name }), null, name);
        } else {
          const who = people.find((p) => p.key === person);
          if (!who) return;
          await axios.post('/api/wishlist', { for_user: who.user_id, for_member: who.member_id, label: name, cents, store: storeText.trim() || null, sale_until: saleDay || null });
          onSaved(t('{name} is on the wishlist for {person}.', { name, person: who.name }), null, name);
        }
      } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
      return;
    }
    try {
      let target = line;
      let isNew = false;
      if (!target) {
        target = lines.find((g) => g.label.toLowerCase() === name.toLowerCase());
        if (!target) {
          const known = new Set(lines.map((g) => g.id));
          const { data: all } = await axios.post('/api/kitchen/grocery', { label: name });
          target = all.find((g) => !g.done && !known.has(g.id)) || all.find((g) => g.label.toLowerCase() === name.toLowerCase());
          isNew = true;
        }
      }
      if (!target.done) await axios.post(`/api/kitchen/grocery/${target.id}/tick`, { done: true, put_away: putAway });
      const body = { cents, assumed: false, size: byPound ? `${weight} lb` : target.amount ? null : size.trim() || null };
      if (byPound) body.per_lb_cents = perLb;
      const { data } = await axios.put(`/api/shopping/prices/${target.id}`, body);
      const said = { name: target.label, amount: money(cents, sign) };
      const sentence = isNew ? t('{name} is on the list and in the buggy at {amount}', said) : t('{name} is in the buggy at {amount}', said);
      onSaved(`${sentence}${byPound ? ` ${t('({weight} lb at {price} a pound)', { weight, price: money(perLb, sign) })}` : ''}.`, data, target.label);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that price"))); }
  };
  const chosen = people.find((p) => p.key === person) || people[0] || null;
  const unitText = found?.unit ? `${found.unit.value < 1 ? `${Math.round(found.unit.value * 100)}¢` : money(Math.round(found.unit.value * 100), sign)} ${t('per {unit}', { unit: found.unit.per })}` : '';
  return (
    <form onSubmit={save} className="space-y-3" data-price-tag>
      <div className="space-y-1">
        <label className={`${quietButtonClass} inline-flex min-h-[44px] cursor-pointer items-center gap-2`}>
          <Icon of="receipt" size={18} /> {progress || (found ? t('Read another photo') : t('Take or choose a photo'))}
          <input type="file" accept="image/*" onChange={choose} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of the price tag')} data-tag-file />
        </label>
        <p className="text-xs text-gray-500 dark:text-life-300">{rich(t('The words are read {here}. Nothing is sent to anyone.'), { here: <span className="font-medium">{t('here on this device')}</span> })}</p>
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-life-700 dark:text-life-200">{t("Or type the tag's words")}</summary>
          <textarea rows={3} value={pasting} onChange={(e) => setPasting(e.target.value)} aria-label={t("The tag's words")} className={inputClass} data-tag-words />
          <button type="button" disabled={!pasting.trim()} onClick={() => useWords(pasting)} className={`${quietButtonClass} mt-1 min-h-[44px]`} data-tag-read>{t('Read these words')}</button>
        </details>
      </div>
      {error && <p className="text-sm text-red-600" role="alert" data-tag-error>{error}</p>}
      {found && (found.price !== null || found.by_the_pound) && (
        <p className="text-xs text-gray-600 dark:text-life-100" data-tag-says>
          {found.by_the_pound ? t('The tag says {amount} a pound. Type the weight.', { amount: money(found.per_lb_cents, sign) })
            : `${t('The tag says {amount}', { amount: money(found.price, sign) })}${found.size ? `, ${found.size}` : ''}${unitText ? `, ${unitText}` : ''}. ${t('Check it before you save.')}`}
        </p>
      )}
      {found && !byPound && found.prices.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-life-100">
          <span>{t('Other prices on it:')}</span>
          {found.prices.filter((p) => p !== cents).map((p) => (
            <button key={p} type="button" onClick={() => setText((p / 100).toFixed(2))} className={`${quietButtonClass} min-h-[44px]`} data-tag-other>{money(p, sign)}</button>
          ))}
        </div>
      )}
      {!line && (
        <Field label={t('What is it')}>
          <input value={item} onChange={(e) => setItem(e.target.value)} list="tag-items" placeholder={t('on the list, or a new item')} className={inputClass} data-tag-item />
          <datalist id="tag-items">{lines.map((g) => <option key={g.id} value={g.label} />)}</datalist>
        </Field>
      )}
      <div role="radiogroup" aria-label={t('Put it')} className="space-y-1" data-tag-where>
        <p className="text-sm font-medium text-gray-800 dark:text-life-50">{t('Put it')}</p>
        {[['buggy', t('In the buggy')], ['next', t('On the next trip')], ...(chosen ? [['wish', t('On the wishlist for {person}', { person: chosen.name })]] : []), ...(house ? [['house', t('On the house wishlist')]] : [])].map(([key, words]) => (
          <button key={key} type="button" role="radio" aria-checked={where === key} onClick={() => setWhere(key)}
            className={`flex min-h-[44px] w-full items-center rounded-xl border px-3 text-left text-sm ${where === key ? 'border-life-700 bg-life-100 font-medium text-life-800 dark:bg-life-700 dark:text-life-50' : 'border-life-200 text-gray-800 dark:border-life-600 dark:text-life-50'}`} data-tag-where-option={key}>{words}</button>
        ))}
        {where === 'wish' && people.length > 1 && (
          <Field label={t('Wishlist for')}><select value={chosen?.key || ''} onChange={(e) => setPerson(e.target.value)} className={`${inputClass} min-h-[44px]`} data-tag-person>{people.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></Field>
        )}
        {where === 'wish' && chosen?.user_id !== null && chosen && <p className="text-xs text-gray-500 dark:text-life-300">{t('{person} will not see this.', { person: chosen.name })}</p>}
      </div>
      {where !== 'buggy' && (
        <div className="grid grid-cols-1 gap-3">
          {(where === 'wish' || where === 'house') && <Field label={t('Store')}><input value={storeText} onChange={(e) => setStoreText(e.target.value)} list="my-shops" placeholder={t('which store')} className={inputClass} data-tag-store /></Field>}
          {where !== 'house' && <Field label={t('Sale ends (optional)')}><input type="date" value={saleDay} onChange={(e) => setSaleDay(e.target.value)} className={inputClass} data-tag-sale /></Field>}
          {where !== 'house' && <p className="text-xs text-gray-500 dark:text-life-300">{where === 'next' ? t('Life Is reminds you before the sale ends.') : t('Life Is reminds you before the sale ends. The price is optional.')}</p>}
        </div>
      )}
      {where === 'buggy' && <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={byPound} onChange={(e) => { setByPound(e.target.checked); if (e.target.checked && !perLbText && lastPerLb !== null) setPerLbText((lastPerLb / 100).toFixed(2)); }} className="h-5 w-5 accent-life-600" data-tag-by-pound /> {t('Sold by the pound')}
      </label>}
      {pound ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Per pound ({sign})', { sign })}><input inputMode="decimal" value={perLbText} onChange={(e) => setPerLbText(e.target.value)} placeholder={t('price')} className={inputClass} data-tag-per-lb /></Field>
            <Field label={t('Weight (lb)')}><input inputMode="decimal" value={weightText} onChange={(e) => setWeightText(e.target.value)} placeholder="1.5" className={inputClass} data-tag-weight /></Field>
          </div>
          <p className="text-sm text-gray-800 dark:text-life-50" data-tag-total>{cents === null ? t('Type the weight to get the price.') : t('{weight} lb comes to {amount}.', { weight, amount: money(cents, sign) })}</p>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Price ({sign})', { sign })}><input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={shopLine.last ? (shopLine.last.cents / 100).toFixed(2) : t('price')} className={inputClass} data-tag-price /></Field>
          {line?.amount ? <Field label={t('For')}><input value={line.amount} disabled className={inputClass} /></Field>
            : <Field label={t('Size')}><input value={size} onChange={(e) => setSize(e.target.value)} placeholder={shopLine.usual_size || shopLine.last?.amount || '30 oz, 2 lb, 6'} className={inputClass} /></Field>}
        </div>
      )}
      {have && haveShut !== name && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-lg bg-life-50 px-3 text-sm text-life-800 dark:bg-life-800 dark:text-life-100" role="status" data-tag-have>
          {homeNote(have.note)}.
          <button type="button" onClick={() => setHaveShut(name)} className="inline-flex min-h-[44px] items-center underline" data-tag-have-ok>{t('Dismiss')}</button>
        </p>
      )}
      {where === 'buggy' && budgetAfter !== null && (
        <p className={`rounded-lg px-3 py-2 text-sm ${budgetAfter < 0 ? 'bg-honey-100 text-honey-700' : 'bg-life-50 text-life-800 dark:bg-life-800 dark:text-life-100'}`} role="status" data-tag-budget>
          {budgetAfter >= 0 ? t('{amount} left of the trip budget after this.', { amount: money(budgetAfter, sign) }) : t('That puts the buggy {amount} over the trip budget. It can still go in.', { amount: money(-budgetAfter, sign) })}
        </p>
      )}
      <div className="text-right"><button type="submit" disabled={!name || (where === 'buggy' && cents === null)} className={`${buttonClass} min-h-[44px]`} data-tag-save>{where === 'next' ? t('Keep for next trip') : where === 'wish' || where === 'house' ? t('Put on the wishlist') : line?.done ? t('Save the price') : t('Put it in the buggy')}</button></div>
    </form>
  );
}

/** The budget for this trip, treat money (part of it), and the tax rate. Tax is added only to items marked taxable. */
function TripMoneyForm({ trip, period, food, sign, onSaved }) {
  const [budget, setBudget] = useState(trip.budget_cents === null ? '' : (trip.budget_cents / 100).toFixed(2));
  // The grocery plan for each pay period: an amount, how many days a period runs, and a day one started.
  const [plan, setPlan] = useState(period ? (period.cents / 100).toFixed(2) : '');
  const [days, setDays] = useState(period ? String(period.days) : '14');
  const [start, setStart] = useState(period ? period.from : toDateInput(new Date()));
  const [treat, setTreat] = useState(trip.treat_cents === null ? '' : (trip.treat_cents / 100).toFixed(2));
  const [tax, setTax] = useState(trip.tax_bp ? String(trip.tax_bp / 100) : '');
  const [error, setError] = useState('');
  const budgetCents = budget.trim() === '' ? null : centsOf(budget);
  const treatCents = treat.trim() === '' ? null : centsOf(treat);
  const taxBp = tax.trim() === '' ? null : Math.round(Number.parseFloat(tax.replace(',', '.')) * 100);
  const taxOk = taxBp === null || (Number.isFinite(taxBp) && taxBp >= 0 && taxBp <= 3000);
  const planCents = plan.trim() === '' ? null : centsOf(plan);
  const dayCount = Number.parseInt(days, 10);
  const planOk = plan.trim() === '' || (planCents !== null && planCents > 0 && dayCount >= 1 && dayCount <= 62 && Boolean(start));
  const valid = (budget.trim() === '' || budgetCents !== null) && (treat.trim() === '' || treatCents !== null) && taxOk && planOk;
  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.put('/api/shopping/settings', { tax_bp: taxBp });
      await axios.put('/api/shopping/period', planCents === null ? { cents: null } : { cents: planCents, days: dayCount, start });
      const { data } = await axios.put('/api/shopping/budget', { budget_cents: budgetCents, treat_cents: treatCents });
      onSaved(data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <form onSubmit={save} className="space-y-3" data-trip-money-form>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Trip budget ({sign})', { sign })}><input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder={t('none')} className={inputClass} data-budget-input /></Field>
        <Field label={t('Treat money ({sign})', { sign })}><input inputMode="decimal" value={treat} onChange={(e) => setTreat(e.target.value)} placeholder={t('none')} className={inputClass} data-treat-input /></Field>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Treat money comes out of the budget. It is not extra. Lines you mark as a treat count against it.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Plan each pay period ({sign})', { sign })}><input inputMode="decimal" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder={t('none')} className={inputClass} data-period-input /></Field>
        <Field label={t('Days in a pay period')}><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className={inputClass} data-period-days /></Field>
      </div>
      {plan.trim() !== '' && <Field label={t('A pay period started on')}><input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} data-period-start /></Field>}
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Every trip you write down counts against it, less what you keep out of the budget.')}{period ? ` ${t('This pay period runs {from} to {to}.', { from: shortDay(period.from), to: shortDay(period.to) })}` : ''}</p>
      {food && <p className="text-xs text-gray-500 dark:text-life-300" data-month-hint>{t('Food budget this month: {amount} left of {total}.', { amount: money(Math.max(0, food.left_cents), sign), total: money(food.planned_cents, sign) })}</p>}
      <Field label={t('Sales tax (%)')}><input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder={t('no tax')} className={inputClass} data-tax-input /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Kept until you change it. Tax is added only to items you mark taxable. Nothing is taxed by default.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={!valid} className={`${buttonClass} min-h-[44px]`} data-trip-money-save>{t('Save')}</button></div>
    </form>
  );
}

/** Where a thing is usually bought, and in what size. Kept for the thing, so it holds every time it's on the list. */
function UsualForm({ line, hasAmount, snapOn, extra, onSave, onMarks }) {
  const [form, setForm] = useState({ store: line.usual_store || '', size: line.usual_size || '' });
  const [marks, setMarks] = useState({ taxable: line.taxable, treat: line.treat, off_budget: line.off_budget, snap: line.snap_fix || '' });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await onSave({ store: form.store.trim() || null, size: form.size.trim() || null }, marks); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <div className="space-y-4">
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Usually bought at')}><input list="my-shops" value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })} placeholder={line.likely_store ? t('last time: {store}', { store: line.likely_store }) : t('any store')} className={inputClass} /></Field>
      <Field label={t('Usual size')}><input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="30 oz, 3 lb, 6" className={inputClass} /></Field>
      <div className="space-y-1">
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={marks.taxable} onChange={(e) => setMarks({ ...marks, taxable: e.target.checked })} className="h-5 w-5 accent-life-600" data-mark-taxable /> {t('Taxable')}</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={marks.treat} onChange={(e) => setMarks({ ...marks, treat: e.target.checked })} className="h-5 w-5 accent-life-600" data-mark-treat /> {t('A treat (counts against treat money)')}</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={marks.off_budget} onChange={(e) => setMarks({ ...marks, off_budget: e.target.checked })} className="h-5 w-5 accent-life-600" data-mark-off-budget /> {t('Kept out of the grocery budget (like pet food)')}</label>
      </div>
      {snapOn && line.snap_food && <SnapChoice value={marks.snap} now={line.snap} onChange={(v) => setMarks({ ...marks, snap: v })} />}
      <p className="text-xs text-gray-500 dark:text-life-300">
        {t("This is remembered for the item itself, so it's here every time it's on the list. The store lets the list be laid out by store.")}{' '}
        {t('The size shows on the list when a line gives no amount{note}, and is the size a price is taken to be for unless you type another.', { note: hasAmount ? t(' (this one does, so its own amount is used)') : '' })}
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
    </form>
    {extra}
    </div>
  );
}
