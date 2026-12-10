import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import ArrangeAisles from '../components/ArrangeAisles';
import PasteList from '../components/PasteList';
import ScanNote from '../components/ScanNote';
import { useSignInKind } from '../components/signInKind';
import Scanner from '../components/Scanner';
import ShareList from '../components/ShareList';
import TripCard from '../components/TripCard';
import { FoodDatalist, useFoodSuggestions } from '../components/FoodSuggestions';
import { lookUpProduct } from '../components/productLookup';
import { readPriceTag } from '../components/priceTag';
import { SnapChoice, SnapTag, SNAP_NOTE } from '../components/SnapTag';
import { CheckLabelNote, LabelCheck, useAllergyStatus } from '../components/Allergies';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, fromDateInput, MoreTools } from '../components/ui';
import { dateLocale } from '../lang.js';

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
  const over = now.treat_left_cents < 0 ? ` Treats are ${money(-now.treat_left_cents, sign)} over.` : '';
  const name = label ? label.charAt(0).toUpperCase() + label.slice(1) : label;
  return was.treat_left_cents <= 0 ? `Treat money is used up. ${name} goes in anyway.${over}` : `${name} uses up the treat money. It goes in anyway.${over}`;
};
const shortDay = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const couponWorth = (c, sign) => (c.percent_off !== null ? `${c.percent_off}% off` : `${money(c.cents_off, sign)} off`);
const dealWorth = (d, sign) => (d.percent_off !== null ? `${d.percent_off}% off` : `${money(d.cents_off, sign)} off`);
const runsOut = (c) => (c.days_left === null ? null : c.days_left < 0 ? 'ran out' : c.days_left === 0 ? 'last day today' : c.days_left === 1 ? 'runs out tomorrow' : `until ${shortDay(c.expires_on)}`);

/** The grocery list, by aisle, with what things cost as you shop. Ticking something off puts it in the pantry. */
export default function Groceries() {
  const { state } = useLocation();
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
  // How the list is laid out: by aisle, or by the store each thing is got at. Remembered on this device.
  const [by, setBy] = useState(() => { try { return window.localStorage.getItem('grocery-by') === 'shop' ? 'shop' : 'aisle'; } catch { return 'aisle'; } });
  // By store: whether to show only where you are (with what can be got anywhere). Remembered on this device.
  const [justHere, setJustHere] = useState(() => { try { return window.localStorage.getItem('grocery-just-here') === '1'; } catch { return false; } });
  const onlyHere = (on) => { setJustHere(on); try { window.localStorage.setItem('grocery-just-here', on ? '1' : '0'); } catch { /* remembered for this visit only */ } };
  const layOut = (how) => { setBy(how); try { window.localStorage.setItem('grocery-by', how); } catch { /* remembered for this visit only */ } };
  const [modal, setModal] = useState(null);
  const [message, setMessage] = useState(state?.added != null
    ? `${state.added} item${state.added === 1 ? '' : 's'} from the week's meals.${state.check?.length ? ` You have some ${state.check.join(', ')}: check there's enough.` : ''}` : '');
  const [next, setNext] = useState({ items: [], likely_day: '', cold_last: true, unavailable: true });   // the next-trip list, and whether cold food goes last
  const loadNext = useCallback(() => axios.get('/api/kitchen/next-trip').then(({ data }) => setNext(data)).catch(() => {}), []);
  const [wish, setWish] = useState({ people: [], unavailable: true });   // gift wishlists, one for each person (adults only)
  const loadWish = useCallback(() => axios.get('/api/wishlist').then(({ data }) => setWish(data)).catch(() => setWish({ people: [], unavailable: true })), []);
  const loadShop = useCallback(() => axios.get('/api/shopping').then(({ data }) => setShop(data)).catch(() => {}), []);
  const loadHome = useCallback(() => axios.get('/api/kitchen/grocery/at-home').then(({ data }) => { setHome(data); return data; }).catch(() => []), []);
  const load = useCallback(() => { axios.get('/api/kitchen/grocery').then(({ data }) => setItems(data)).catch(() => setItems([])); loadShop(); loadHome(); loadNext(); loadWish(); }, [loadShop, loadHome, loadNext, loadWish]);
  useEffect(() => { load(); }, [load]);
  const [allergy, loadAllergy] = useAllergyStatus();
  if (!items || !shop) return null;

  const sign = shop.currency;
  const lineOf = (g) => shop.lines.find((l) => l.id === g.id) || { price_cents: null, saved_cents: 0, deal: null, size: '', assumed: false, last: null, coupons: [], usual_store: null, usual_size: '', likely_store: null, moved_to: null, store: null, estimate_cents: null, cheaper: null, taxable: false, treat: false, snap: null, snap_fix: null, snap_food: false };
  const add = async (e) => {
    e.preventDefault();
    try {
      const before = new Set(items.map((g) => g.id));
      const { data } = await axios.post('/api/kitchen/grocery', { label: text });
      setItems(data); setText(''); loadShop();
      // Said right away, and nothing is blocked: the line is on the list either way.
      const have = await loadHome();
      const fresh = data.find((g) => !before.has(g.id));
      const said = fresh && have.find((h) => h.id === fresh.id);
      setMessage(said ? `${fresh.label}: ${said.note}.` : '');
    } catch (err) { setMessage(errorMessage(err, "Couldn't add it")); }
  };
  const price = async (g, cents, assumed = false, size = null) => {
    try { const { data } = await axios.put(`/api/shopping/prices/${g.id}`, { cents, assumed, size: size || null }); setShop(data); return data; } catch (err) { setMessage(errorMessage(err, "Couldn't save that price")); loadShop(); return null; }
  };
  // Into the cart: with the price typed, or else last time's standing in. Out of it: the price goes too.
  const tick = async (g) => {
    const { data } = await axios.post(`/api/kitchen/grocery/${g.id}/tick`, { done: !g.done, put_away: putAway });
    setItems(data);
    setTreatSay('');
    if (g.done) { await price(g, null); return; }
    const mine = centsOf(typed[g.id] ?? '');
    const last = lineOf(g).last;
    const size = (sizes[g.id] ?? '').trim();
    const after = mine !== null ? await price(g, mine, false, size) : last ? await price(g, last.cents, true, size) : (loadShop(), null);
    if (after) setTreatSay(treatNote(shop, after, g.label, sign));
    setTyped((all) => ({ ...all, [g.id]: undefined }));
    setSizes((all) => ({ ...all, [g.id]: undefined }));
  };
  const atHome = (g) => home.find((h) => h.id === g.id);
  // The person has seen the note and wants it gone for this line. It stays on the list.
  const dismissHome = async (g) => { setHome((all) => all.filter((h) => h.id !== g.id)); await axios.post(`/api/kitchen/grocery/${g.id}/have-ok`).catch(() => loadHome()); };
  const remove = async (g) => { await axios.delete(`/api/kitchen/grocery/${g.id}`).catch(() => {}); load(); };
  const clearDone = async () => { const { data } = await axios.post('/api/kitchen/grocery/clear-done'); setItems(data); loadShop(); };
  const low = async () => {
    const { data } = await axios.post('/api/kitchen/grocery/from-pantry-low');
    setItems(data.items); loadShop();
    setMessage(data.added ? `Added ${data.added} item${data.added === 1 ? '' : 's'} running low in the pantry.` : 'Nothing in the pantry is running low.');
  };
  const saveStore = async (e) => { if ((e.target.value.trim() || null) !== shop.store) setShop((await axios.put('/api/shopping/settings', { store: e.target.value.trim() || null })).data); };
  // One tap moves a line to another store for this trip. Nothing moves unless this is tapped.
  const move = async (g, store) => {
    try { setShop((await axios.put(`/api/shopping/move/${g.id}`, { store })).data); } catch (err) { setMessage(errorMessage(err, "Couldn't move that")); }
  };
  const mark = async (g, change) => {
    try {
      const { data } = await axios.put(`/api/shopping/marks/${g.id}`, change);
      setShop(data); setTreatSay(change.treat ? treatNote(shop, data, g.label, sign) : '');
    } catch (err) { setMessage(errorMessage(err, "Couldn't mark that")); }
  };
  // A line for the trip after this one: it leaves today's list and joins it again once this trip is done.
  const later = async (g) => {
    try { setNext((await axios.post('/api/kitchen/next-trip', { grocery_id: g.id })).data); setMessage(`${g.label} is on the next-trip list. It joins this list once this trip is done.`); load(); } catch (err) { setMessage(errorMessage(err, "Couldn't move that")); }
  };
  const wishCall = async (call) => {
    try { setWish((await call()).data); } catch (err) { setMessage(errorMessage(err, "Couldn't change the wishlist")); loadWish(); }
  };
  const nextCall = async (call, then) => {
    try { setNext((await call()).data); loadShop(); if (then) then(); } catch (err) { setMessage(errorMessage(err, "Couldn't change the next-trip list")); loadNext(); }
  };
  const use = async (c) => setShop((await axios.post(`/api/shopping/coupons/${c.id}/use`, { using: !c.used_on })).data);

  const open = items.filter((g) => !g.done);
  const done = items.filter((g) => g.done);
  // The heading each thing sits under. By store, where you are now comes first and "any store" last.
  // Cold food last (on unless turned off): fridge foods after every aisle, freezer foods after those.
  const coldOn = next.cold_last;
  const COLD = { fridge: 'Fridge', freezer: 'Freezer' };
  const groupOf = (g) => (by === 'shop' ? lineOf(g).likely_store || 'Any store' : coldOn && g.cold ? COLD[g.cold] : g.aisle || 'Everything else');
  const here = (shop.store || '').toLowerCase();
  // By aisle at a store with an order of its own: the aisles run in that order, any not in it after, as before.
  const walk = shop.aisle_order ? shop.aisle_order.map((a) => a.toLowerCase()) : [];
  const walked = (a) => { const i = walk.indexOf(a.toLowerCase()); return i < 0 ? 1e9 : i; };
  const coldRank = (a) => (a === COLD.freezer ? 2 : a === COLD.fridge ? 1 : 0);
  const aisles = [...new Set(open.map(groupOf))].sort((a, b) => (by !== 'shop' ? coldRank(a) - coldRank(b) || walked(a) - walked(b)
    : (b.toLowerCase() === here) - (a.toLowerCase() === here) || (a === 'Any store') - (b === 'Any store') || a.localeCompare(b)));
  const isHere = (group) => group.toLowerCase() === here;
  const canNarrow = by === 'shop' && aisles.some(isHere) && aisles.some((a) => !isHere(a) && a !== 'Any store');
  // What sits in a group: in the cold groups, and by store, cold food after the rest, each kept in the store's aisle order.
  const inGroup = (group) => {
    const here = open.filter((g) => groupOf(g) === group);
    if (!coldOn) return here;
    const rank = (g) => (g.cold === 'freezer' ? 2 : g.cold === 'fridge' ? 1 : 0);
    return by === 'shop' ? here.sort((a, b) => rank(a) - rank(b) || walked(a.aisle || 'Everything else') - walked(b.aisle || 'Everything else'))
      : coldRank(group) > 0 ? here.sort((a, b) => walked(a.aisle || 'Everything else') - walked(b.aisle || 'Everything else')) : here;
  };
  const shownGroups = canNarrow && justHere ? aisles.filter((a) => isHere(a) || a === 'Any store') : aisles;
  const elsewhere = open.filter((g) => !shownGroups.includes(groupOf(g))).length;
  const t = shop.totals;
  const stops = shop.stops || [];
  const stopFor = (group) => stops.find((s) => (s.store || 'Any store').toLowerCase() === group.toLowerCase());
  const trip = shop.trip;
  const tripSet = trip.budget_cents !== null || trip.treat_cents !== null;
  // With SNAP tags on, the buggy's total splits into SNAP and Other once something with a price is in it.
  const snapSplit = Boolean(shop.snap_on && trip.snap && t.trolley_cents > 0);
  const anyMoney = t.trolley_cents > 0 || t.left_cents > 0 || shop.coupons.length > 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Groceries</h1>
        <button type="button" onClick={() => setModal({ tagNew: true })} className={`${quietButtonClass} min-h-[44px]`} data-tag-new><Icon of="receipt" /> Price tag</button>
        <button type="button" onClick={() => setModal({ scan: true })} className={`${quietButtonClass} min-h-[44px]`}><Icon of="scan" /> Scan</button>
      </div>
      <TripCard again={again} />
      {message && <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-100">{message}</p>}

      {/* The running total: stays in sight under the header (App.jsx measures it) while the list scrolls. */}
      {items.length > 0 && (
        <div data-buggy-bar className="sticky top-[calc(var(--header-height,6rem)+0.5rem)] z-20 rounded-2xl bg-life-700 px-4 py-3 text-white shadow-lg" aria-live="polite">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="mr-auto"><span className="text-xs uppercase tracking-wide text-white/70">In the buggy</span> <span className="text-2xl font-semibold" data-total="trolley">{money(t.trolley_cents, sign)}</span></p>
            {t.coupons_cents > 0 && <p className="text-sm">coupons −{money(t.coupons_cents, sign)} · <span className="font-semibold" data-total="to-pay">to pay {money(t.to_pay_cents, sign)}</span></p>}
          </div>
          <p className="text-xs text-white/80">
            {open.length === 0 ? 'Everything is in.' : t.left_cents > 0 ? `About ${money(t.left_cents, sign)} still to get, going by last time` : 'Type a price as each item goes in'}
            {open.length > 0 && t.left_unknown > 0 && t.left_cents > 0 && `, and ${t.left_unknown} with no price yet`}
            {t.trolley_unpriced > 0 && ` · ${t.trolley_unpriced} in the buggy with no price`}
          </p>
          {trip.budget_cents !== null && trip.budget_cents > 0 && (
            <div className="mt-2" data-budget-bar-wrap>
              <div role="progressbar" aria-label="Trip budget used" aria-valuemin={0} aria-valuemax={trip.budget_cents} aria-valuenow={Math.min(trip.total_cents, trip.budget_cents)}
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/25" data-budget-bar data-over={trip.over_budget ? 'yes' : 'no'}>
                <div style={{ width: `${Math.min(100, Math.max(0, trip.total_cents - trip.treat_spent_cents) / trip.budget_cents * 100)}%` }} className={trip.over_budget ? 'bg-honey-100' : 'bg-white'} data-bar-food />
                <div style={{ width: `${Math.min(100, Math.max(0, trip.treat_spent_cents) / trip.budget_cents * 100)}%` }} className="bg-honey-400" data-bar-treat />
              </div>
              <p className="mt-1 text-xs text-white/80" data-budget-line>
                {trip.left_cents >= 0 ? `${money(trip.left_cents, sign)} left of ${money(trip.budget_cents, sign)}` : `${money(-trip.left_cents, sign)} over the ${money(trip.budget_cents, sign)} budget`}
                {trip.tax_cents > 0 && `, counting ${money(trip.tax_cents, sign)} tax`}
              </p>
            </div>
          )}
          {treatSay && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-treat-say>{treatSay}</p>}
        </div>
      )}

      {items.length > 0 && (tripSet || snapSplit || (trip.tax_bp > 0 && !items.some((g) => lineOf(g).taxable))) && (
        <section className={cardClass} data-trip-money aria-label="This trip's budget">
          <div className="flex items-center gap-2">
            <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">This trip</h2>
            {tripSet && <button type="button" onClick={() => setModal({ money: true })} className={`${quietButtonClass} min-h-[44px]`} data-trip-money-set>Change</button>}
          </div>
          {!tripSet && !snapSplit ? null : (
            <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-life-100" data-trip-figures>
              {trip.budget_cents !== null && <><dt>Budget</dt><dd className="text-right tabular-nums" data-budget>{money(trip.budget_cents, sign)}</dd></>}
              <dt>In the buggy{trip.tax_cents > 0 ? ' with tax' : ''}</dt><dd className="text-right tabular-nums" data-spent>{money(trip.total_cents, sign)}</dd>
              {snapSplit && <><dt data-snap-line>SNAP</dt><dd className="text-right tabular-nums" data-snap-total>{money(trip.snap.snap_cents, sign)}</dd><dt>Other</dt><dd className="text-right tabular-nums" data-other-total>{money(trip.snap.other_cents, sign)}</dd></>}
              {trip.tax_cents > 0 && <><dt className="text-gray-500 dark:text-life-300">Tax in that</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-tax>{money(trip.tax_cents, sign)}</dd></>}
              {trip.left_cents !== null && <><dt className="font-medium">{trip.left_cents >= 0 ? 'Left' : 'Over by'}</dt><dd className="text-right font-medium tabular-nums" data-left>{money(Math.abs(trip.left_cents), sign)}</dd></>}
              {trip.treat_cents !== null && <><dt>Treat money</dt><dd className="text-right tabular-nums" data-treat>{money(trip.treat_spent_cents, sign)} of {money(trip.treat_cents, sign)}</dd></>}
              {shop.grocery_budget && <><dt className="text-gray-500 dark:text-life-300">Food this month</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-month-food>{shop.grocery_budget.left_cents >= 0 ? `${money(shop.grocery_budget.left_cents, sign)} left of ${money(shop.grocery_budget.planned_cents, sign)}` : `${money(-shop.grocery_budget.left_cents, sign)} over ${money(shop.grocery_budget.planned_cents, sign)}`}</dd></>}
              {trip.food_budget_cents !== null && trip.treat_cents !== null && <><dt className="text-gray-500 dark:text-life-300">Food budget</dt><dd className="text-right tabular-nums text-gray-500 dark:text-life-300" data-food>{money(trip.food_spent_cents, sign)} of {money(trip.food_budget_cents, sign)}</dd></>}
            </dl>
          )}
          {snapSplit && <p className="mt-1 text-xs text-gray-500 dark:text-life-300" data-snap-note>{SNAP_NOTE} Other is everything not tagged SNAP, with tax.</p>}
          {trip.over_budget && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-warning="budget">The buggy is {money(-trip.left_cents, sign)} over the trip budget.</p>}
          {trip.over_treat && <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-warning="treat">Treats are {money(-trip.treat_left_cents, sign)} over the treat money.</p>}
          {trip.tax_bp > 0 && !items.some((g) => lineOf(g).taxable) && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">Tax is added only to items you mark taxable.</p>}
        </section>
      )}

      <form onSubmit={add} className="flex w-full min-w-0 gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} list="food-names" placeholder="Add something: 2 lb chicken thighs" aria-label="Add to the list" className={`${inputClass} min-h-[44px]`} />
        <FoodDatalist id="food-names" names={suggested} />
        <button type="submit" disabled={!text.trim()} className={`${buttonClass} min-h-[44px]`}>Add</button>
      </form>

      {/* One row of controls: how the list is laid out, then More for the now-and-then tools. */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {open.length > 1 && (
          <div className="flex items-center gap-1.5" role="group" aria-label="How the list is laid out">
            <span className="text-xs text-gray-500 dark:text-life-300">Laid out</span>
            {[['aisle', 'by aisle'], ['shop', 'by store']].map(([how, label]) => (
              <button key={how} type="button" onClick={() => layOut(how)} aria-pressed={by === how}
                className={`inline-flex min-h-[44px] items-center rounded-full px-3 py-1 ${by === how ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
            ))}
          </div>
        )}
        {open.length > 1 && canNarrow && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-1.5 text-xs text-gray-600 dark:text-life-200">
            <input type="checkbox" checked={justHere} onChange={(e) => onlyHere(e.target.checked)} className="accent-life-600" />
            Just {shop.store}
          </label>
        )}
        {adult && <button type="button" onClick={() => setModal({ scanNote: true })} className={`${quietButtonClass} min-h-[44px]`} data-scan-note><Icon of="scan" /> Scan a note</button>}
        <MoreTools>
          <button type="button" onClick={low} className={`${quietButtonClass} min-h-[44px]`}>Add what's running low</button>
          {items.length > 0 && <button type="button" onClick={() => setModal({ share: true })} className={`${quietButtonClass} min-h-[44px]`}>Share the list</button>}
          <button type="button" onClick={() => setModal({ paste: true })} className="min-h-[44px] px-1 text-sm text-life-600 underline dark:text-life-200">Paste a list</button>
          {items.length > 0 && !tripSet && <button type="button" onClick={() => setModal({ money: true })} className={`${quietButtonClass} min-h-[44px]`} data-trip-money-set>Set a budget</button>}
          <label className="w-full text-xs text-gray-600 dark:text-life-200 sm:w-40">Shopping at
            <input key={shop.store || ''} list="my-shops" defaultValue={shop.store || ''} onBlur={saveStore} placeholder="which store" aria-label="Shopping at" className={`${inputClass} mt-0.5`} />
          </label>
          <datalist id="my-shops">{shop.stores.map((name) => <option key={name} value={name} />)}</datalist>
          {by === 'aisle' && shop.store_id !== null && (
            <span className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-life-300">
              <button type="button" onClick={() => setModal({ arrange: true })} className={`${quietButtonClass} min-h-[44px]`}>Arrange aisles for {shop.store}</button>
              {shop.aisle_order ? <span>In {shop.store}'s order.</span> : <span>The usual order.</span>}
            </span>
          )}
        </MoreTools>
      </div>
      {items.length > 0 && stops.some((s) => s.store) && (
        <section className={cardClass} data-trip-card aria-label="The list by store">
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">The list by store</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {stops.map((s) => (
              <li key={s.store || 'none'} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-stop={s.store || 'Any store'}>
                <span className="min-w-0 flex-1">
                  <span className="block text-gray-800 dark:text-life-50">{s.store || 'Any store'}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300" data-stop-estimate>
                    {s.open > 0 ? `${s.open} to get` : 'all in the buggy'}{s.done > 0 && s.open > 0 ? `, ${s.done} in the buggy` : ''}
                    {s.estimate_cents > 0 ? ` · about ${money(s.estimate_cents, sign)}` : ' · no prices yet'}
                    {s.unknown > 0 && s.estimate_cents > 0 ? `, ${s.unknown} with no price` : ''}
                  </span>
                </span>
                {s.done > 0 && <button type="button" onClick={() => setModal({ trip: s.store || '' })} className={`${quietButtonClass} min-h-[44px]`} data-done-at={s.store || ''}>Done at {s.store || 'this store'}</button>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-list-total>
            The whole list comes to about <span className="font-semibold tabular-nums">{money(stops.reduce((n, s) => n + s.estimate_cents, 0), sign)}</span>.
            {shop.grocery_budget && (
              <> {shop.grocery_budget.name} has <span className="tabular-nums">{money(Math.max(0, shop.grocery_budget.left_cents), sign)}</span> left this month
              {shop.grocery_budget.after_cents >= 0 ? <>, and <span className="tabular-nums">{money(shop.grocery_budget.after_cents, sign)}</span> after this list.</> : <>, so this list goes over by <span className="font-semibold tabular-nums text-red-600" data-over>{money(-shop.grocery_budget.after_cents, sign)}</span>.</>}</>
            )}
          </p>
        </section>
      )}
      {by === 'aisle' && shop.aisle_order_from === 'learned' && shop.store_id !== null && open.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-life-300" data-learned-note>
          Order learned from your past trips to {shop.store}.
          <button type="button" onClick={() => setModal({ arrange: true })} className="inline-flex min-h-[44px] items-center underline">Set it by hand</button>
        </p>
      )}
      <div className={cardClass}>
        {open.length === 0 ? <p className="py-4 text-center text-sm text-gray-500 dark:text-life-200">Nothing to buy. Plan the week and press "Make the grocery list", or add items here.</p> : shownGroups.map((aisle) => (
          <div key={aisle} className="mb-3 last:mb-0">
            {(aisles.length > 1 || by === 'shop') && <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">{aisle}{by === 'shop' && aisle.toLowerCase() === here && <span className="ml-2 normal-case text-gray-500 dark:text-life-300">where you are</span>}{by === 'shop' && stopFor(aisle)?.estimate_cents > 0 && <span className="ml-2 normal-case text-gray-500 dark:text-life-300">about {money(stopFor(aisle).estimate_cents, sign)}</span>}</h2>}
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {inGroup(aisle).map((g) => {
                const l = lineOf(g);
                return (
                  <li key={g.id} className="flex flex-wrap items-start gap-x-0.5 gap-y-0 py-1">
                    <label className="min-h-11 -mx-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={false} onChange={() => tick(g)} aria-label={`Got ${g.label}`} className="h-5 w-5 accent-life-600" /></label>
                    <span className="min-w-[8rem] flex-1 basis-[calc(100%-2rem)] pl-2 text-sm sm:basis-0">
                      {g.ingredient_id
                        ? <button type="button" onClick={() => setModal({ usual: g })} aria-label={`${g.label}: where and what size`} className="py-3 text-left text-gray-800 hover:underline dark:text-life-50">{g.label}</button>
                        : <span className="inline-block py-3 text-gray-800 dark:text-life-50">{g.label}</span>}
                      {(g.amount || l.usual_size) && <span className="ml-2 text-gray-500 dark:text-life-300">{g.amount || l.usual_size}</span>}
                      {by !== 'shop' && coldRank(aisle) > 0 && g.aisle && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{g.aisle}</span>}
                      {by !== 'shop' && l.usual_store && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{l.usual_store}</span>}
                      {l.coupons.length > 0 && <span className="ml-2 rounded bg-honey-100 px-1.5 text-[11px] text-honey-700"><Icon of="coupon" size={14} /> coupon</span>}
                      {l.taxable && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">taxable</span>}
                      {l.treat && <span className="ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">treat</span>}
                      {shop.snap_on && <SnapTag snap={l.snap} />}
                      {allergy.grocery_ids.includes(g.id) && <CheckLabelNote onOpen={() => setModal({ usual: g })} />}
                      {g.note && <span className="block text-xs text-gray-400">{g.note}</span>}
                      {!next.unavailable && <button type="button" onClick={() => later(g)} data-next-trip-add={g.label} className="ml-2 inline-flex min-h-[44px] items-center text-xs text-life-700 underline dark:text-life-200">Next trip</button>}
                      {atHome(g) && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-life-700 dark:text-life-200" data-at-home>
                          {atHome(g).note}
                          <button type="button" onClick={() => remove(g)} className="inline-flex min-h-[44px] items-center underline" data-take-off aria-label={`Take ${g.label} off the list`}>Take off</button>
                          <button type="button" onClick={() => dismissHome(g)} className="inline-flex min-h-[44px] items-center underline" data-home-ok aria-label={`Dismiss the note about ${g.label}`}>Dismiss</button>
                        </span>
                      )}
                      {l.cheaper && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-life-700 dark:text-life-200" data-cheaper>
                          {money(l.cheaper.saves_cents, sign)} less at {l.cheaper.store}
                          <button type="button" onClick={() => move(g, l.cheaper.store)} className="min-h-[44px] underline" data-move>Move it there</button>
                        </span>
                      )}
                      {l.moved_to && (
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-life-300" data-moved>
                          Moved to {l.moved_to} for this trip
                          <button type="button" onClick={() => move(g, null)} className="min-h-[44px] underline">Put it back</button>
                        </span>
                      )}
                      {l.deal && (
                        <span className="block text-xs text-life-700 dark:text-life-200" data-deal>
                          <Icon of="coupon" size={14} /> On savings: {dealWorth(l.deal, sign)}{l.deal.store ? ` at ${l.deal.store}` : ''}{l.deal.until ? ` until ${shortDay(l.deal.until)}` : ''}
                        </span>
                      )}
                      {l.last && (
                        <button type="button" onClick={() => setModal({ history: g })} className="inline-flex min-h-11 items-center block text-xs text-gray-500 hover:underline dark:text-life-300">
                          last time {money(l.last.cents, sign)}{l.last.saved_cents > 0 ? `, ${money(l.last.saved_cents, sign)} off` : ''}{l.last.amount ? ` for ${l.last.amount}` : ''}{l.last.store ? ` · ${l.last.store}` : ''} · {shortDay(l.last.day)}
                        </button>
                      )}
                    </span>
                    {/* The list gives no amount, so the size is whatever was picked up: a 30 oz tin, a dozen. */}
                    {!g.amount && (
                      <input value={sizes[g.id] ?? ''} onChange={(e) => setSizes({ ...sizes, [g.id]: e.target.value })} placeholder={l.usual_size || l.last?.amount || 'size'}
                        aria-label={`Size of ${g.label}`} className={`${inputClass} min-h-[44px] !w-14 !px-1 text-center`} />
                    )}
                    <input inputMode="decimal" value={typed[g.id] ?? ''} onChange={(e) => setTyped({ ...typed, [g.id]: e.target.value })} placeholder={l.last ? (l.last.cents / 100).toFixed(2) : 'price'}
                      aria-label={`Price of ${g.label}`} className={`${inputClass} min-h-[44px] !w-16 !px-2 text-right`} />
                    <button type="button" onClick={() => setModal({ tag: g })} aria-label={`Photo of the price tag for ${g.label}`} data-line-tag
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-life-600 hover:bg-life-50 dark:text-life-200 dark:hover:bg-life-700"><Icon of="receipt" /></button>
                    <button type="button" onClick={() => setModal({ lineScan: g })} aria-label={`Scan ${g.label}`} data-line-scan
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-life-600 hover:bg-life-50 dark:text-life-200 dark:hover:bg-life-700"><Icon of="scan" /></button>
                    <button type="button" onClick={() => remove(g)} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={`Remove ${g.label}`}>✕</button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {elsewhere > 0 && <p className="mt-2 text-xs text-gray-500 dark:text-life-300">{elsewhere} more for other stores. Uncheck "Just {shop.store}" to see {elsewhere === 1 ? 'it' : 'them'}.</p>}
      </div>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-600 dark:text-life-200">
        <input type="checkbox" checked={putAway} onChange={(e) => setPutAway(e.target.checked)} className="accent-life-600" /> Checking something off adds it to the pantry
      </label>
      {!next.unavailable && (
        <div className="text-sm text-gray-600 dark:text-life-200" data-cold-last>
          <label className="flex min-h-[44px] items-center gap-2">
            <input type="checkbox" checked={next.cold_last} onChange={(e) => nextCall(() => axios.put('/api/kitchen/cold-last', { on: e.target.checked }))} className="accent-life-600" /> Cold food last
          </label>
          <p className="-mt-1 pl-6 text-xs text-gray-500 dark:text-life-300">Fridge and freezer foods go at the end, so they stay cold on the way home.</p>
        </div>
      )}

      {!next.unavailable && (
        <section className={cardClass} data-next-trip aria-label="The next-trip list">
          <h2 className="font-semibold text-life-800 dark:text-life-50">Next trip{next.items.length > 0 ? ` (${next.items.length})` : ''}</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">Kept off today's list. They join the list once this trip is done.</p>
          {next.items.length === 0 ? <p className="mt-2 text-sm text-gray-400 dark:text-life-400">Nothing yet. Tap "Next trip" on a line, or type something below.</p> : (
            <ul className="mt-1 divide-y divide-life-50 dark:divide-life-700">
              {next.items.map((it) => {
                const sale = it.sale || shop.next_deals?.[it.id] || null;
                return (
                  <li key={it.id} className="py-2" data-next-item={it.label}>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50">{it.label}{it.amount && <span className="ml-2 text-gray-500 dark:text-life-300">{it.amount}</span>}</span>
                      <button type="button" onClick={() => nextCall(() => axios.post(`/api/kitchen/next-trip/${it.id}/now`), load)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} data-next-now>Put on the list now</button>
                      <button type="button" onClick={() => nextCall(() => axios.delete(`/api/kitchen/next-trip/${it.id}`))} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={`Take ${it.label} off the next-trip list`}>✕</button>
                    </div>
                    {sale && (
                      <p className={`text-xs ${sale.warn ? 'font-medium text-honey-700' : 'text-gray-500 dark:text-life-300'}`} data-next-sale={sale.warn ? 'warn' : 'ok'}>
                        {sale.over ? `Sale ended ${shortDay(sale.until)}` : sale.warn ? `Sale ends ${shortDay(sale.until)}, before your next trip` : `On sale until ${shortDay(sale.until)}`}{sale.from === 'deal' ? ' (savings book)' : ''}
                      </p>
                    )}
                    <label className="flex min-h-[44px] items-center gap-2 text-xs text-gray-500 dark:text-life-300">Sale ends
                      <input type="date" value={it.sale?.until || ''} onChange={(e) => nextCall(() => axios.put(`/api/kitchen/next-trip/${it.id}`, { sale_until: e.target.value || null }))} aria-label={`Day the sale ends for ${it.label}`} className={`${inputClass} min-h-[44px] !w-40`} />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={(e) => { e.preventDefault(); if (!laterText.trim()) return; nextCall(() => axios.post('/api/kitchen/next-trip', { label: laterText }), () => setLaterText('')); }} className="mt-2 flex gap-2">
            <input value={laterText} onChange={(e) => setLaterText(e.target.value)} placeholder="Add for next trip" aria-label="Add to the next-trip list" className={`${inputClass} min-h-[44px]`} />
            <button type="submit" disabled={!laterText.trim()} className={`${buttonClass} min-h-[44px]`}>Keep</button>
          </form>
        </section>
      )}

      {!wish.unavailable && wish.people.some((p) => p.items.length > 0) && (
        <section className={cardClass} data-wishlists aria-label="Wishlists">
          <h2 className="font-semibold text-life-800 dark:text-life-50">Wishlists</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">Gifts you spotted. Someone who signs in never sees their own list.</p>
          {wish.people.filter((p) => p.items.length > 0).map((p) => (
            <div key={p.key} className="mt-2" data-wish-person={p.name}>
              <h3 className="text-sm font-medium text-gray-800 dark:text-life-50">{p.name}</h3>
              <ul className="divide-y divide-life-50 dark:divide-life-700">
                {p.items.map((it) => (
                  <li key={it.id} className="py-2" data-wish-item={it.label}>
                    <div className="flex items-center gap-2">
                      <span className={`min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50 ${it.got_on ? 'line-through opacity-60' : ''}`}>{it.label}
                        {it.cents !== null && <span className="ml-2 text-gray-500 dark:text-life-300">{money(it.cents, sign)}</span>}
                        {it.store && <span className="ml-2 text-gray-500 dark:text-life-300">at {it.store}</span>}
                      </span>
                      <button type="button" onClick={() => wishCall(() => axios.delete(`/api/wishlist/${it.id}`))} className="flex h-11 w-11 shrink-0 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={`Take ${it.label} off the wishlist for ${p.name}`}>✕</button>
                    </div>
                    {it.note && <p className="text-xs text-gray-500 dark:text-life-300" data-wish-note>{it.note}</p>}
                    {it.link && <p className="text-xs"><a href={it.link} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center break-all text-life-700 underline dark:text-life-200" data-wish-link>Open the link for {it.label}</a></p>}
                    {it.sale && !it.got_on && (
                      <p className={`text-xs ${it.sale.soon ? 'font-medium text-honey-700' : 'text-gray-500 dark:text-life-300'}`} data-wish-sale>
                        {it.sale.over ? `Sale ended ${shortDay(it.sale.until)}` : `Sale ends ${shortDay(it.sale.until)}`}
                      </p>
                    )}
                    <button type="button" onClick={() => wishCall(() => axios.put(`/api/wishlist/${it.id}`, { got: !it.got_on }))} aria-pressed={Boolean(it.got_on)} aria-label={it.got_on ? `Put ${it.label} back as not got for ${p.name}` : `Mark ${it.label} got for ${p.name}`} className="min-h-[44px] px-1 text-xs text-life-700 hover:underline dark:text-life-200" data-wish-got>
                      {it.got_on ? `Got it ${shortDay(it.got_on)}. Not got yet?` : 'Mark got'}
                    </button>
                    <label className="flex min-h-[44px] items-center gap-2 text-xs text-gray-500 dark:text-life-300">Sale ends
                      <input type="date" value={it.sale?.until || ''} onChange={(e) => wishCall(() => axios.put(`/api/wishlist/${it.id}`, { sale_until: e.target.value || null }))} aria-label={`Day the sale ends for ${it.label}`} className={`${inputClass} min-h-[44px] !w-40`} />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {done.length > 0 && (
        <div className={cardClass}>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-life-300">Got it ({done.length})</h2>
            <button type="button" onClick={clearDone} className="min-h-[44px] px-1 text-xs text-life-600 hover:underline dark:text-life-200">Clear these</button>
          </div>
          <ul>
            {done.map((g) => {
              const l = lineOf(g);
              return (
                <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-0 py-1" data-got={g.label}>
                  <label className="min-h-11 -mx-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked onChange={() => tick(g)} aria-label={`Not got ${g.label}`} className="h-5 w-5 accent-life-600" /></label>
                  <span className="min-w-0 flex-1 text-sm text-gray-400"><span className="line-through">{g.label} {g.amount}</span>{!g.amount && l.size && <span className="ml-1 text-xs">{l.size}</span>}{shop.snap_on && <SnapTag snap={l.snap} />}</span>
                  <button type="button" onClick={() => setModal({ price: g })} aria-label={`Price of ${g.label}`}
                    className={`min-h-[44px] rounded px-1.5 text-sm ${l.price_cents === null ? 'text-life-600 underline dark:text-life-200' : l.assumed ? 'bg-honey-100 text-honey-700' : 'text-gray-700 dark:text-life-100'}`}>
                    {l.price_cents === null ? 'add price' : `${l.assumed ? '≈ ' : ''}${money(l.price_cents, sign)}`}
                  </button>
                  <span className="flex basis-full items-center gap-2 pl-8 text-xs" role="group" aria-label={`Marks for ${g.label}`}>
                    {[['taxable', 'Taxable'], ['treat', 'Treat']].map(([key, label]) => (
                      <button key={key} type="button" aria-pressed={l[key]} onClick={() => mark(g, { [key]: !l[key] })} data-mark={key}
                        className={`inline-flex min-h-[44px] items-center rounded-full px-3 ${l[key] ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          {done.some((g) => lineOf(g).assumed) && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">≈ is last time's price standing in. Tap it to put in what it really cost.</p>}
        </div>
      )}

      <div className={cardClass}>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">Coupons</h2>
          <button type="button" onClick={() => setModal({ coupon: {} })} className="min-h-[44px] text-sm text-life-600 hover:underline dark:text-life-200">+ Add a coupon</button>
        </div>
        {shop.coupons.length === 0 ? <p className="text-sm text-gray-400 dark:text-life-400">None. Add one and the list shows which item it's for; using it takes it off the total.</p> : (
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {shop.coupons.map((c) => (
              <li key={c.id} className="flex items-start gap-3 py-2">
                <label className="min-h-11 -mx-3 -my-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={Boolean(c.used_on)} onChange={() => use(c)} disabled={!c.used_on && c.days_left !== null && c.days_left < 0} aria-label={`Using ${c.label} today`} className="h-5 w-5 accent-life-600" /></label>
                <button type="button" onClick={() => setModal({ coupon: c })} className="min-w-0 flex-1 text-left text-sm">
                  <span className={c.days_left !== null && c.days_left < 0 ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}>{c.label}</span>
                  <span className="ml-2 font-medium text-life-700 dark:text-life-200">{couponWorth(c, sign)}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {[c.ingredient ? `for ${c.ingredient}` : 'for the whole trip', c.store && `at ${c.store}`, c.code && `code ${c.code}`, c.note].filter(Boolean).join(' · ')}
                  </span>
                </button>
                {c.used_on ? <span className="text-xs text-life-700 dark:text-life-200">−{money(c.worth_cents, sign)}</span>
                  : runsOut(c) && <span className={`rounded px-1.5 text-[11px] ${c.days_left <= 2 ? 'bg-honey-100 text-honey-700' : 'text-gray-500 dark:text-life-300'}`}>{runsOut(c)}</span>}
              </li>
            ))}
          </ul>
        )}
        {shop.coupons.length > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">Check one to use it on today's trip.</p>}
      </div>

      <div className={cardClass} data-book>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">Savings book</h2>
          <button type="button" onClick={() => setModal({ book: true })} className="min-h-[44px] text-sm text-life-600 hover:underline dark:text-life-200" data-book-add>+ Type in a book</button>
        </div>
        {shop.book.length === 0 ? <p className="text-sm text-gray-400 dark:text-life-400">None. Type in a store's monthly savings book and the list says which items on it have a saving now.</p> : (
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {shop.book.map((b) => (
              <li key={b.id} className="flex items-center gap-2 py-1" data-book-item={b.item}>
                <span className="min-w-0 flex-1 text-sm">
                  <span className={b.state === 'over' ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}>{b.item}</span>
                  <span className="ml-2 font-medium text-life-700 dark:text-life-200">{dealWorth(b, sign)}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {[b.store && `at ${b.store}`, b.state === 'soon' ? `from ${shortDay(b.starts_on)}` : b.state === 'over' ? 'ended' : b.expires_on ? `until ${shortDay(b.expires_on)}` : 'on now'].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button type="button" onClick={async () => setShop((await axios.delete(`/api/shopping/coupons/${b.id}`)).data)} aria-label={`Take ${b.item} out of the book`} className="flex h-11 w-11 items-center justify-center text-gray-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {anyMoney && (
        <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-life-300">Prices are shown in
          <select value={sign} onChange={async (e) => setShop((await axios.put('/api/shopping/settings', { currency: e.target.value })).data)} aria-label="Money sign" className="rounded border border-life-200 bg-card px-1 py-0.5 text-gray-800 dark:border-life-700 dark:bg-life-800 dark:text-life-50">
            {[...new Set([sign, '$', '£', '€', 'kr', '¥', '₹', 'R'])].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      )}

      {modal?.price && (
        <Modal title={modal.price.label} onClose={() => setModal(null)}>
          <PriceForm line={lineOf(modal.price)} fixedSize={modal.price.amount} sign={sign} onTag={() => setModal({ tag: modal.price })} onSave={async (cents, size) => { await price(modal.price, cents, false, size); setModal(null); }} />
        </Modal>
      )}
      {modal?.tagNew && (
        <Modal title="Price tag" onClose={() => setModal(null)}>
          <PriceTag line={null} lines={open} shop={shop} sign={sign} putAway={putAway} people={wish.unavailable ? [] : wish.people} onSaved={(text, data, label) => { setModal(null); setMessage(text); if (data) setTreatSay(treatNote(shop, data, label, sign)); load(); }} />
        </Modal>
      )}
      {modal?.tag && (
        <Modal title={`Price tag: ${modal.tag.label}`} onClose={() => setModal(null)}>
          <PriceTag line={modal.tag} lines={open} shop={shop} sign={sign} putAway={putAway} people={wish.unavailable ? [] : wish.people} onSaved={(text, data, label) => { setModal(null); setMessage(text); if (data) setTreatSay(treatNote(shop, data, label, sign)); load(); }} />
        </Modal>
      )}
      {modal?.money && (
        <Modal title="This trip's money" onClose={() => setModal(null)}>
          <TripMoneyForm trip={trip} food={shop.grocery_budget} sign={sign} onSaved={(data) => { setShop(data); setModal(null); }} />
        </Modal>
      )}
      {modal?.trip !== undefined && (
        <Modal title={`Done at ${modal.trip || 'the store'}`} onClose={() => setModal(null)}>
          <TripDone store={modal.trip} sign={sign} onDone={(text) => { setModal(null); setMessage(text); load(); setAgain((n) => n + 1); }} />
        </Modal>
      )}
      {modal?.lineScan && (
        <Modal title={`Scan ${modal.lineScan.label}`} onClose={() => { setModal(null); load(); }}>
          <LineScan line={modal.lineScan} sign={sign} putAway={putAway} onChanged={load} onClose={() => { setModal(null); load(); }} />
        </Modal>
      )}
      {modal?.scan && (
        <Modal title="Scan a grocery" onClose={() => { setModal(null); load(); }}>
          <ScanGrocery open={open} sign={sign} putAway={putAway} onChanged={load} />
        </Modal>
      )}
      {modal?.arrange && (
        <Modal title={`Aisles at ${shop.store}`} onClose={() => setModal(null)}>
          <ArrangeAisles shop={shop} onSaved={(data) => { setShop(data); setModal(null); }} />
        </Modal>
      )}
      {modal?.share && (
        <Modal title="Share the list" onClose={() => setModal(null)}>
          <ShareList items={items} lines={shop.lines} store={shop.store} startGrouping={by === 'shop' ? 'store' : 'aisle'} />
        </Modal>
      )}
      {modal?.paste && (
        <Modal title="Paste a list" onClose={() => setModal(null)}>
          <PasteList onDone={(data) => {
            setItems(data.items); setModal(null); loadShop(); loadHome();
            setMessage(`Added ${data.added} item${data.added === 1 ? '' : 's'}${data.already ? `, and ${data.already} ${data.already === 1 ? 'was' : 'were'} already on the list` : ''}.`);
          }} />
        </Modal>
      )}
      {modal?.scanNote && (
        <Modal title="Scan a note" onClose={() => setModal(null)}>
          <ScanNote onDone={(said) => { setModal(null); load(); setMessage(said); }} />
        </Modal>
      )}
      {modal?.usual && (
        <Modal title={modal.usual.label} onClose={() => setModal(null)}>
          <UsualForm line={lineOf(modal.usual)} snapOn={shop.snap_on} hasAmount={Boolean(modal.usual.amount)} extra={modal.usual.ingredient_id ? <LabelCheck ingredientId={modal.usual.ingredient_id} status={allergy} onChecked={loadAllergy} /> : null} onSave={async (body, marks) => {
            let data = (await axios.put(`/api/shopping/usual/${modal.usual.id}`, body)).data;
            const was = lineOf(modal.usual);
            if (marks.taxable !== was.taxable || marks.treat !== was.treat) data = (await axios.put(`/api/shopping/marks/${modal.usual.id}`, marks)).data;
            if (shop.snap_on && was.snap_food && (marks.snap ?? '') !== (was.snap_fix ?? '')) data = (await axios.put(`/api/shopping/snap-fix/${modal.usual.id}`, { fix: marks.snap || null })).data;
            setShop(data); setModal(null);
          }} />
        </Modal>
      )}
      {modal?.history && <Modal title={`${modal.history.label}: what it has cost`} onClose={() => setModal(null)}><History line={modal.history} sign={sign} /></Modal>}
      {modal?.book && (
        <Modal title="A store's savings book" onClose={() => setModal(null)}>
          <BookForm shop={shop} onDone={(data, text) => { setShop(data); setModal(null); setMessage(text); }} />
        </Modal>
      )}
      {modal?.coupon && (
        <Modal title={modal.coupon.id ? modal.coupon.label : 'A coupon'} onClose={() => setModal(null)}>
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
  const load = useCallback(async () => {
    const { data } = await axios.get('/api/shopping/trip', { params: { store } });   // the lines are listed under the store they came with
    setPlan(data);
    return data;
  }, [store]);
  useEffect(() => { load().then((data) => { setTotal((data.estimate_cents / 100).toFixed(2)); setAmounts({}); }).catch(() => setPlan({ lines: [], parts: [], categories: [], projects: [], estimate_cents: 0, unpriced: 0 })); }, [load]);
  if (!plan) return null;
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
    } catch (err) { setError(errorMessage(err, "Couldn't take that out")); }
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
    if (data.receipt.items.length === 0) { setError("Couldn't find any lines on that. A sharper photo, straight on and in good light, reads best. You can also type the prices in by hand."); return; }
    setRead({
      ...data,
      fix: data.receipt.items.map((it, i) => ({ id: data.ties[i].id === null ? '' : String(data.ties[i].id), full: (it.cents / 100).toFixed(2), saved: it.saved_cents ? (it.saved_cents / 100).toFixed(2) : '' })),
    });
  };
  const chooseReceipt = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setProgress('Getting the reader ready…');
    try {
      const { readPhotos, receiptPicture } = await import('../components/readPhoto');
      const words = await readPhotos([file], setProgress);
      if (!words.trim()) { setError('No words could be read from that. A sharper photo, straight on and in good light, reads best.'); return; }
      setPhoto(await receiptPicture(file).catch(() => null));
      await useWords(words);
    } catch (err) { setError(err?.response ? errorMessage(err, "Couldn't use that receipt") : "The photo couldn't be read on this device."); } finally { setProgress(null); }
  };
  const mend = (i, change) => setRead((r) => ({ ...r, fix: r.fix.map((f, j) => (j === i ? { ...f, ...change } : f)) }));
  const useRead = async () => {
    setError('');
    try {
      const { receipt } = read;
      let used = 0;
      for (const f of read.fix) {
        const full = centsOf(f.full);
        const saved = f.saved === '' ? 0 : centsOf(f.saved);
        if (f.id === '' || full === null || saved === null || saved > full) continue;
        await axios.put(`/api/shopping/prices/${f.id}`, { cents: full - saved, saved_cents: saved, assumed: false });
        used += 1;
      }
      const data = await load();
      if (receipt.total_cents !== null) { setTotal((receipt.total_cents / 100).toFixed(2)); setTouched(true); } else if (!touched) setTotal((data.estimate_cents / 100).toFixed(2));
      if (!name.trim() && receipt.store) setName(receipt.store);
      setSeen({ day: receipt.day, loose: receipt.loose_saved_cents, note: `Prices updated for ${used} ${used === 1 ? 'item' : 'items'} from the receipt${read.fix.some((f) => f.id === '') ? `. Lines not on the list were left out` : ''}.` });
      setRead(null);
    } catch (err) { setError(errorMessage(err, "Couldn't use those")); }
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
      if (split && plan.parts.length > 0) body.parts = plan.parts.map((p, i) => ({ label: p.label, cents: cents(p, i), category_id: places[p.key] !== undefined ? (places[p.key] === '' ? null : Number(places[p.key])) : p.category_id, project_id: p.project_id }));
      const { data } = await axios.post('/api/shopping/trip', body);
      let ask = '';
      try {
        const { data: d } = await axios.get('/api/shopping/drops');
        const mine = d.drops.filter((x) => x.store.toLowerCase() === data.store.toLowerCase());
        if (mine.length > 0) ask = ` Ask ${data.store} for ${mine.map((x) => `${money(x.ask_cents, sign)} back on ${x.item}`).join(', ')}.`;
      } catch { /* the note is only a help */ }
      onDone(`${data.moved > 0 ? `Moved ${data.moved} ${data.moved === 1 ? 'food' : 'foods'} to the pantry. ` : ''}Wrote ${money(data.total_cents, sign)} for ${data.store} as ${data.entries === 1 ? 'one spending entry' : `${data.entries} spending entries`}.${data.saved_cents > 0 ? ` You saved ${money(data.saved_cents, sign)}.` : ''}${data.receipt ? ' The receipt photo is kept with it.' : ''} If the bank brings in the same charge later, it won't be counted again.${ask}`);
    } catch (err) { setError(errorMessage(err, "Couldn't save that")); }
  };
  return (
    <form onSubmit={save} className="space-y-3" data-trip-modal>
      {!store && <Field label="Which store *"><input required list="my-shops" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></Field>}
      <div className="space-y-1" data-receipt-reader>
        <label className={`${quietButtonClass} inline-flex min-h-[44px] cursor-pointer items-center gap-2`}>
          <Icon of="receipt" size={18} /> {progress ? progress : photo ? 'Read another photo' : 'Read a receipt photo'}
          <input type="file" accept="image/*" onChange={chooseReceipt} disabled={progress !== null} className="sr-only" aria-label="Choose or take a photo of the receipt" data-receipt-file />
        </label>
        <p className="text-xs text-gray-500 dark:text-life-300">The words are read <span className="font-medium">here on this device</span>. Nothing is sent to anyone. Check off what you got first, so each line on the receipt can be matched to the list. You check everything before it is saved.</p>
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-life-700 dark:text-life-200">Or paste or type the receipt's words</summary>
          <textarea rows={5} value={pasting} onChange={(e) => setPasting(e.target.value)} aria-label="The receipt's words" className={inputClass} data-receipt-words />
          <button type="button" disabled={!pasting.trim()} onClick={async () => { setError(''); try { await useWords(pasting); } catch (err) { setError(errorMessage(err, "Couldn't use that")); } }} className={`${quietButtonClass} mt-1 min-h-[44px]`} data-receipt-read>Read these words</button>
        </details>
      </div>
      {read && (
        <section className="space-y-2 rounded-xl bg-life-50/70 p-3 dark:bg-life-700/60" data-receipt-check aria-label="Check what was read">
          <h3 className="font-semibold text-life-800 dark:text-life-50">Check what was read</h3>
          <p className="text-xs text-gray-600 dark:text-life-100" data-receipt-says>
            {[read.receipt.store && `From ${read.receipt.store}`, read.receipt.total_cents !== null && `total ${money(read.receipt.total_cents, sign)}`, read.receipt.tax_cents && `tax ${money(read.receipt.tax_cents, sign)}`,
              read.receipt.said_saved_cents !== null && `it says you saved ${money(read.receipt.said_saved_cents, sign)}`].filter(Boolean).join(', ') || 'No total was found'}.
            {read.receipt.adds_up === true && ' The lines add up to its subtotal.'}{read.receipt.adds_up === false && ' The lines do not add up to its subtotal, so look closely.'}
          </p>
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            {read.receipt.items.map((it, i) => (
              <li key={i} className="space-y-1 py-2 text-sm" data-receipt-line={it.text}>
                <span className="block text-gray-800 dark:text-life-50">{it.text}{it.saving_notes.length > 0 && <span className="block text-xs text-life-700 dark:text-life-200">{it.saving_notes.join(', ')}</span>}</span>
                <span className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-2">
                  <select value={read.fix[i].id} onChange={(e) => mend(i, { id: e.target.value })} aria-label={`Which item on the list is ${it.text}`} className={`${inputClass} min-h-[44px]`}>
                    <option value="">Not on the list</option>
                    {read.lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                  </select>
                  <input inputMode="decimal" value={read.fix[i].full} onChange={(e) => mend(i, { full: e.target.value })} aria-label={`Full price of ${it.text}`} className={`${inputClass} min-h-[44px] text-right`} />
                  <input inputMode="decimal" value={read.fix[i].saved} onChange={(e) => mend(i, { saved: e.target.value })} placeholder="off" aria-label={`Saving on ${it.text}`} className={`${inputClass} min-h-[44px] text-right`} />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 dark:text-life-300">The first price is the full price, the second is what came off. A line that is not on the list is left out.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setRead(null)} className={`${quietButtonClass} min-h-[44px]`}>Not now</button>
            <button type="button" onClick={useRead} className={`${buttonClass} min-h-[44px]`} data-receipt-use>Use these</button>
          </div>
        </section>
      )}
      {seen.note && <p className="text-xs text-life-700 dark:text-life-200" data-receipt-note>{seen.note}</p>}
      {photo && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} className="h-5 w-5 accent-life-600" data-keep-photo /> Keep the photo with the spending
        </label>
      )}
      {plan.lines.length > 0 && (
        <section className="space-y-2 rounded-xl bg-life-50/70 p-3 dark:bg-life-700/60" data-checkout aria-label="Checkout">
          <h3 className="font-semibold text-life-800 dark:text-life-50">Checkout</h3>
          <p className="text-xs text-gray-600 dark:text-life-100">Check what came home. Take out anything that did not, and fix an amount. Then it all goes in the pantry.</p>
          <ul className="divide-y divide-life-100 dark:divide-life-700" aria-label="In the buggy">
            {plan.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1 text-sm" data-checkout-line={l.label} data-pantry={l.pantry}>
                <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{l.label}
                  <span className="block text-xs text-gray-500 dark:text-life-300">
                    {l.pantry === 'in' ? 'Already in the pantry' : l.pantry === 'will' ? 'Goes in the pantry' : l.pantry === 'never_buy' ? 'A food you never buy, so it stays out of the pantry' : 'Not food, so it stays out of the pantry'}
                  </span>
                </span>
                {l.pantry === 'will' && <input value={away[l.id] ?? l.adds} onChange={(e) => setAway({ ...away, [l.id]: e.target.value })} aria-label={`Amount of ${l.label} that came home`} className={`${inputClass} min-h-[44px] !w-24 text-right`} data-checkout-amount />}
                {l.pantry !== 'in' && <button type="button" onClick={() => takeOut(l)} className={`${quietButtonClass} min-h-[44px] px-2 text-xs`} aria-label={`Take ${l.label} out of the buggy`} data-checkout-out>Take out</button>}
              </li>
            ))}
          </ul>
          <p className="text-sm text-gray-700 dark:text-life-100" data-checkout-count>
            {will.length > 0 ? `${will.length} ${will.length === 1 ? 'food goes' : 'foods go'} in the pantry.` : 'Nothing more goes in the pantry.'}
            {skipped.length > 0 && ` Left out: ${skipped.map((l) => l.label).join(', ')}.`}
          </p>
        </section>
      )}
      <ul className="divide-y divide-life-50 dark:divide-life-700" aria-label="What was got">
        {plan.lines.length === 0 && <li className="py-2 text-sm text-gray-500 dark:text-life-300">Nothing from the list is in the buggy for this store. You can still write down what the receipt came to.</li>}
        {plan.lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2 py-1 text-sm">
            <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{l.label}{plan.snap && <SnapTag snap={l.snap} />}{l.assumed && <span className="ml-1 text-xs text-gray-500 dark:text-life-300">(last time's price)</span>}
              {l.saved_cents > 0 && <span className="block text-xs text-life-700 dark:text-life-200" data-saved-note>{money(l.cents + l.saved_cents, sign)}, {money(l.saved_cents, sign)} off, paid {money(l.cents, sign)}</span>}</span>
            <input inputMode="decimal" aria-label={`Price of ${l.label}`} value={prices[l.id] ?? (l.cents === null ? '' : (l.cents / 100).toFixed(2))} placeholder="paid"
              onChange={(e) => setPrices({ ...prices, [l.id]: e.target.value })} onBlur={(e) => { if (prices[l.id] !== undefined) setPrice(l, e.target.value); }} className={`${inputClass} min-h-[44px] !w-20 text-right`} />
            <input inputMode="decimal" aria-label={`Saved on ${l.label}`} value={saves[l.id] ?? (l.saved_cents > 0 ? (l.saved_cents / 100).toFixed(2) : '')} placeholder="off"
              onChange={(e) => setSaves({ ...saves, [l.id]: e.target.value })} onBlur={(e) => { if (saves[l.id] !== undefined) setPrice(l, prices[l.id], e.target.value); }} className={`${inputClass} min-h-[44px] !w-16 text-right`} />
          </li>
        ))}
      </ul>
      <Field label={`What the receipt came to (${sign}) *`}>
        <input required inputMode="decimal" autoFocus value={total} onChange={(e) => { setTotal(e.target.value); setTouched(true); }} aria-label="Receipt total" data-trip-total className={inputClass} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300" data-trip-estimate>
        The prices paid come to {money(plan.estimate_cents, sign)}{plan.saved_cents > 0 ? ` (${money(plan.saved_cents, sign)} saved)` : ''}{plan.unpriced > 0 ? `, and ${plan.unpriced} ${plan.unpriced === 1 ? 'item has' : 'items have'} no price` : ''}. Tax and anything not on the list are in the receipt, not here.
      </p>
      {plan.snap && <p className="text-xs text-gray-500 dark:text-life-300" data-trip-snap>SNAP {money(plan.snap.snap_cents, sign)}, other {money(plan.snap.other_cents, sign)}. {SNAP_NOTE}</p>}
      {plan.parts.length > 0 && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} data-split-toggle className="h-5 w-5 accent-life-600" /> Split this receipt{plan.parts.length > 1 ? ` (${plan.parts.map((p) => p.label.toLowerCase()).join(', ')})` : ''}
        </label>
      )}
      {split && (
        <div className="space-y-2" data-split>
          <p className="text-xs text-gray-500 dark:text-life-300">Worked out from what each item is for. Change an amount if the receipt says different.</p>
          {plan.parts.map((p, i) => (
            <div key={p.key} className="flex flex-wrap items-center gap-2 text-sm" data-part={p.key}>
              <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">{p.label}<span className="block text-xs text-gray-500 dark:text-life-300">{p.lines} {p.lines === 1 ? 'item' : 'items'}</span></span>
              {p.project_id === null && (
                <select aria-label={`Category for ${p.label}`} value={places[p.key] ?? (p.category_id ?? '')} onChange={(e) => setPlaces({ ...places, [p.key]: e.target.value })} className={`${inputClass} !w-32`}>
                  <option value="">No category</option>
                  {plan.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input inputMode="decimal" aria-label={`Amount for ${p.label}`} value={amounts[p.key] ?? (guess[i] === undefined ? '' : (guess[i] / 100).toFixed(2))} onChange={(e) => setAmounts({ ...amounts, [p.key]: e.target.value })} className={`${inputClass} !w-24 text-right`} />
            </div>
          ))}
          <p className={`text-sm ${off === 0 ? 'text-gray-600 dark:text-life-100' : 'text-red-600'}`} data-split-left>{off === 0 ? 'The parts add up to the receipt.' : `${money(Math.abs(off), sign)} ${off > 0 ? 'still to place' : 'too much'}.`}</p>
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={totalCents === null || !name.trim() || (split && off !== 0)} className={buttonClass} data-trip-save>{will.length > 0 ? 'Put away and write it down' : 'Write it down'}</button></div>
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
        <Field label={`What it cost (${sign})`}><input autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /></Field>
        {fixedSize ? <Field label="For"><input value={fixedSize} disabled className={inputClass} /></Field>
          : <Field label="The size you bought"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz, 2 lb, 6" className={inputClass} /></Field>}
      </div>
      {!fixedSize && <p className="text-xs text-gray-500 dark:text-life-300">With a size, stores and package sizes can be compared for one ounce, pound or each.</p>}
      {line.assumed && <p className="text-xs text-gray-500 dark:text-life-300">This is last time's price, standing in. Saving it here records it as what you paid today.</p>}
      <button type="button" onClick={onTag} className={`${quietButtonClass} min-h-[44px]`} data-price-tag-from-price>Read a price tag photo</button>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onSave(null)} className="text-sm text-red-600 hover:underline">No price</button>
        <button type="submit" disabled={text.trim() !== '' && cents === null} className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

function History({ line, sign }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { axios.get(`/api/shopping/prices/${line.id}/history`).then(({ data }) => setRows(data)).catch(() => setRows([])); }, [line.id]);
  if (!rows) return null;
  if (rows.length === 0) return <p className="text-sm text-gray-600 dark:text-life-100">No prices yet.</p>;
  const lowest = Math.min(...rows.map((r) => r.cents));
  return (
    <ul className="divide-y divide-life-50 dark:divide-life-700">
      {rows.map((r, i) => (
        <li key={`${r.day}-${i}`} className="flex items-baseline gap-2 py-1.5 text-sm">
          <span className="w-20 font-medium text-gray-800 dark:text-life-50">{money(r.cents, sign)}</span>
          <span className="flex-1 text-gray-600 dark:text-life-200">{[r.saved_cents > 0 && `${money(r.saved_cents, sign)} off, paid ${money(r.cents - r.saved_cents, sign)}`, r.amount && `for ${r.amount}`, r.store].filter(Boolean).join(' · ')}</span>
          {rows.length > 1 && r.cents === lowest && <span className="rounded bg-life-100 px-1.5 text-[11px] text-life-700">lowest</span>}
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
      onDone(data.summary, `Put ${data.added} ${data.added === 1 ? 'item' : 'items'} in the savings book${data.skipped.length ? `. Couldn't read: ${data.skipped.join('; ')}` : ''}.`);
    } catch (err) { setError(errorMessage(err, "Couldn't save that")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-book-form>
      <Field label="Which store *"><input required list="my-shops" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store for the book" className={`${inputClass} min-h-[44px]`} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Book starts" className={`${inputClass} min-h-[44px]`} /></Field>
        <Field label="Ends"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Book ends" className={`${inputClass} min-h-[44px]`} /></Field>
      </div>
      <Field label="One item to a line, with what comes off *">
        <textarea required rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label="The book's savings" placeholder={'Coffee 4.00\nEggs 1.00\nCereal 20%'} className={inputClass} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300">Dollars off (4.00) or a percent (20%). The list then says which items on it have a saving now. Nothing is used by itself.</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={!store.trim() || !text.trim()} className={`${buttonClass} min-h-[44px]`} data-book-save>Put them in the book</button></div>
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
    try { onDone((coupon.id ? await axios.put(`/api/shopping/coupons/${coupon.id}`, body) : await axios.post('/api/shopping/coupons', body)).data); } catch (err) { setError(errorMessage(err, "Couldn't save")); }
  };
  const remove = async () => onDone((await axios.delete(`/api/shopping/coupons/${coupon.id}`)).data);
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="What it says *"><input required autoFocus={!coupon.id} value={form.label} onChange={set('label')} placeholder="e.g. $2 off any coffee" className={inputClass} /></Field>
      {!coupon.id ? (
        <Field label="What it's for">
          <select value={form.grocery_id} onChange={set('grocery_id')} className={inputClass}>
            <option value="">The whole trip</option>
            {lines.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </Field>
      ) : <p className="text-xs text-gray-500 dark:text-life-300">{coupon.ingredient ? `For ${coupon.ingredient}.` : 'For the whole trip.'}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="It takes off">
          <select value={form.kind} onChange={set('kind')} className={inputClass}><option value="money">An amount ({sign})</option><option value="percent">A percentage (%)</option></select>
        </Field>
        <Field label={form.kind === 'money' ? `How much (${sign}) *` : 'How much (%) *'}><input required inputMode="decimal" value={form.value} onChange={set('value')} placeholder={form.kind === 'money' ? '2.00' : '10'} className={inputClass} /></Field>
        <Field label="Only at"><input list="my-shops" value={form.store} onChange={set('store')} placeholder="any store" className={inputClass} /></Field>
        <Field label="Good until"><input type="date" value={form.expires_on} onChange={set('expires_on')} className={inputClass} /></Field>
        <Field label="Code, if it has one"><input value={form.code} onChange={set('code')} className={inputClass} /></Field>
        <Field label="A note"><input value={form.note} onChange={set('note')} placeholder="in the app, in the drawer…" className={inputClass} /></Field>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-between">
        {coupon.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Remove</button> : <span />}
        <button type="submit" className={buttonClass}>Save</button>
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
    } catch (err) { setError(errorMessage(err, "Couldn't look that up")); setSeen({ failed: true }); }
  }, []);
  if (!seen) return <div className="space-y-2">{done && <p className="rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800">{done}</p>}<Scanner key={round} onCode={look} label="Point the camera at the barcode on the package" /></div>;
  const another = <button type="button" onClick={again} className={quietButtonClass}>Scan another</button>;
  if (seen.failed) return <div className="space-y-3"><p className="text-sm text-red-600">{error}</p>{another}</div>;

  const inTrolley = async (line, barcode) => {
    try {
      await axios.post(`/api/kitchen/grocery/${line.id}/tick`, { done: true, put_away: putAway });
      const cents = centsOf(text);
      const bought = line.amount ? null : size.trim() || null;   // the list's own amount stands when it has one
      if (cents !== null) await axios.put(`/api/shopping/prices/${line.id}`, { cents, barcode, size: bought });
      else if (seen.last) await axios.put(`/api/shopping/prices/${line.id}`, { cents: seen.last.cents, assumed: true, barcode, size: bought });
      onChanged();
      setDone(`${line.label} is in the buggy${cents !== null ? ` at ${money(cents, sign)}` : seen.last ? ` (≈ ${money(seen.last.cents, sign)}, last time's price)` : ''}.`);
      again();
    } catch (err) { setError(errorMessage(err, "Couldn't do that")); }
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
    } catch (err) { setError(errorMessage(err, "Couldn't save that")); }
  };

  if (!seen.ingredient) {
    return (
      <form onSubmit={teach} className="space-y-3">
        <p className="text-sm text-gray-800 dark:text-life-50">Life Is hasn't seen this one before (<span className="font-mono">{seen.barcode}</span>). Say what it is once, and it's known from then on.</p>
        {product && <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50"><span className="block text-xs text-gray-500 dark:text-life-300">Open Food Facts says it's</span>{[product.name, product.brand, product.size].filter(Boolean).join(' · ')}</p>}
        <Field label="It's this, on the list">
          <select value={which} onChange={(e) => setWhich(e.target.value)} className={inputClass}>
            <option value="">Something not on the list yet</option>
            {open.filter((g) => g.ingredient_id).map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </Field>
        {which === '' && <Field label="What to call it on the list *"><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. coffee" className={inputClass} /></Field>}
        <Field label="The size on the package"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz, 400 g, 6" className={inputClass} /></Field>
        {which === '' && <p className="text-xs text-gray-500 dark:text-life-300">Use the everyday name ("coffee", not the brand), so recipes and the pantry know it as the same thing. It's added to the list.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">{another}<button type="submit" className={buttonClass}>That's what it is</button></div>
      </form>
    );
  }
  const what = <p className="text-sm text-gray-800 dark:text-life-50"><span className="font-medium">{seen.ingredient.name}</span>{(seen.ingredient.product || seen.ingredient.size) && <span className="block text-xs text-gray-500 dark:text-life-300">{[seen.ingredient.product, seen.ingredient.size].filter(Boolean).join(' · ')}</span>}</p>;
  const lastLine = seen.last && <p className="text-xs text-gray-500 dark:text-life-300">Last time {money(seen.last.cents, sign)}{seen.last.amount ? ` for ${seen.last.amount}` : ''}{seen.last.store ? ` at ${seen.last.store}` : ''}, {shortDay(seen.last.day)}.</p>;
  if (seen.line?.done) return <div className="space-y-3">{what}<p className="text-sm text-gray-600 dark:text-life-100">That's already in the buggy.</p>{lastLine}{another}</div>;
  if (!seen.line) {
    return (
      <div className="space-y-3">
        {what}{lastLine}
        <p className="text-sm text-gray-600 dark:text-life-100">It isn't on the list.</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">{another}
          <button type="button" onClick={async () => { const line = await addToList(seen.ingredient.name); setSeen({ ...seen, line: { id: line.id, label: line.label, amount: line.amount, done: false } }); }} className={buttonClass}>Add it to the list</button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); inTrolley(seen.line, seen.barcode); }} className="space-y-3">
      {what}
      <p className="text-sm text-gray-600 dark:text-life-100">On the list{seen.line.amount ? `: ${seen.line.amount}` : ''}.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`What it costs (${sign})`}><input autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={seen.last ? (seen.last.cents / 100).toFixed(2) : 'price'} className={inputClass} /></Field>
        {!seen.line.amount && <Field label="Size"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz" className={inputClass} /></Field>}
      </div>
      {lastLine}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-end gap-2">{another}<button type="submit" className={buttonClass}>In the buggy</button></div>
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
    } catch (err) { setError(errorMessage(err, "Couldn't look that up")); setStep('failed'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line.id, line.ingredient_id, putAway]);
  const guard = (fn) => async () => { setError(''); try { await fn(); } catch (err) { setError(errorMessage(err, "Couldn't do that")); } };
  const inPlace = guard(() => take(seen));
  const fromNow = guard(async () => take((await axios.put('/api/shopping/scan', { code: seen.barcode, grocery_id: line.id })).data));
  const finish = async (e) => {
    e.preventDefault();
    const cents = centsOf(text);
    try {
      if (touched && cents !== null) await axios.put(`/api/shopping/prices/${line.id}`, { cents, barcode: seen.barcode });
      onChanged(); onClose();
    } catch (err) { setError(errorMessage(err, "Couldn't save that price")); }
  };

  if (step === 'scan') return <Scanner key={round} onCode={look} label={`Point the camera at the barcode on the ${line.label.toLowerCase()}`} />;
  if (step === 'failed') return <div className="space-y-3"><p className="text-sm text-red-600">{error}</p><button type="button" onClick={again} className={quietButtonClass}>Scan again</button></div>;
  if (step === 'ask') {
    return (
      <div className="space-y-3" data-in-place>
        <p className="text-sm font-medium text-gray-800 dark:text-life-50">This is {seen.ingredient.name.toLowerCase()}. Get it in place of {line.label.toLowerCase()} this time?</p>
        {seen.ingredient.product && <p className="text-xs text-gray-500 dark:text-life-300">{seen.ingredient.product}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-col gap-2">
          <button type="button" onClick={inPlace} className={buttonClass}>Yes, get it this time</button>
          <button type="button" onClick={fromNow} className={quietButtonClass}>It's {line.label.toLowerCase()} from now on</button>
          <button type="button" onClick={again} className={quietButtonClass}>Scan again</button>
        </div>
      </div>
    );
  }
  const last = seen.last;
  return (
    <form onSubmit={finish} className="space-y-3" data-line-scan-price>
      <p className="rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800">{line.label} is in the buggy.</p>
      <Field label={`What it costs (${sign})`}>
        <input autoFocus inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); setTouched(true); }} placeholder="price" className={inputClass} />
      </Field>
      {last
        ? <p className="text-xs text-gray-500 dark:text-life-300">Last time {money(last.cents, sign)}{last.amount ? ` for ${last.amount}` : ''}{last.store ? ` at ${last.store}` : ''}, {shortDay(last.day)}. Leave it as it is and that price is used, marked as a guess.</p>
        : <p className="text-xs text-gray-500 dark:text-life-300">No price yet. Type one, or leave it empty.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>Done</button></div>
    </form>
  );
}

/**
 * A photo of a shelf price tag, read on this device (nothing is sent anywhere). The price it finds is put in a box to check or fix,
 * and saving it is the same as typing a price: the line goes in the buggy at that price. With no line chosen (line is null), the
 * tag is for a line on the list the person names, or for a new item, which is added to the list and put in the buggy. Sold by the
 * pound: the price per pound is kept and the person types the weight.
 */
function PriceTag({ line, lines, shop, sign, putAway, people = [], onSaved }) {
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
  const [where, setWhere] = useState('buggy');          // where the tag goes: 'buggy' (today), 'next' (next-trip list) or 'wish' (a person's wishlist)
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
    if (read.price === null) { setError("Couldn't find a price in that. Try again with the tag straight on and in good light, or type the price below."); return; }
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
    setProgress('Getting the reader ready…');
    try {
      const { readPhotos } = await import('../components/readPhoto');
      const words = await readPhotos([file], setProgress);
      if (!words.trim()) { setError("Couldn't read any words from that photo. Try again with the tag straight on and in good light, or type the price below."); return; }
      useWords(words);
    } catch { setError("The photo couldn't be read on this device. You can type the price below."); } finally { setProgress(null); }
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
          onSaved(`${name} is on the next-trip list${saleDay ? `, with the sale ending ${shortDay(saleDay)}` : ''}.`, null, name);
        } else {
          const who = people.find((p) => p.key === person);
          if (!who) return;
          await axios.post('/api/wishlist', { for_user: who.user_id, for_member: who.member_id, label: name, cents, store: storeText.trim() || null, sale_until: saleDay || null });
          onSaved(`${name} is on the wishlist for ${who.name}.`, null, name);
        }
      } catch (err) { setError(errorMessage(err, "Couldn't save that")); }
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
      onSaved(`${target.label} is ${isNew ? 'on the list and ' : ''}in the buggy at ${money(cents, sign)}${byPound ? ` (${weight} lb at ${money(perLb, sign)} a pound)` : ''}.`, data, target.label);
    } catch (err) { setError(errorMessage(err, "Couldn't save that price")); }
  };
  const chosen = people.find((p) => p.key === person) || people[0] || null;
  const unitText = found?.unit ? `${found.unit.value < 1 ? `${Math.round(found.unit.value * 100)}¢` : money(Math.round(found.unit.value * 100), sign)} per ${found.unit.per}` : '';
  return (
    <form onSubmit={save} className="space-y-3" data-price-tag>
      <div className="space-y-1">
        <label className={`${quietButtonClass} inline-flex min-h-[44px] cursor-pointer items-center gap-2`}>
          <Icon of="receipt" size={18} /> {progress || (found ? 'Read another photo' : 'Take or choose a photo')}
          <input type="file" accept="image/*" onChange={choose} disabled={progress !== null} className="sr-only" aria-label="Choose or take a photo of the price tag" data-tag-file />
        </label>
        <p className="text-xs text-gray-500 dark:text-life-300">The words are read <span className="font-medium">here on this device</span>. Nothing is sent to anyone.</p>
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-life-700 dark:text-life-200">Or type the tag's words</summary>
          <textarea rows={3} value={pasting} onChange={(e) => setPasting(e.target.value)} aria-label="The tag's words" className={inputClass} data-tag-words />
          <button type="button" disabled={!pasting.trim()} onClick={() => useWords(pasting)} className={`${quietButtonClass} mt-1 min-h-[44px]`} data-tag-read>Read these words</button>
        </details>
      </div>
      {error && <p className="text-sm text-red-600" role="alert" data-tag-error>{error}</p>}
      {found && (found.price !== null || found.by_the_pound) && (
        <p className="text-xs text-gray-600 dark:text-life-100" data-tag-says>
          {found.by_the_pound ? `The tag says ${money(found.per_lb_cents, sign)} a pound. Type the weight.`
            : `The tag says ${money(found.price, sign)}${found.size ? `, ${found.size}` : ''}${unitText ? `, ${unitText}` : ''}. Check it before you save.`}
        </p>
      )}
      {found && !byPound && found.prices.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-life-100">
          <span>Other prices on it:</span>
          {found.prices.filter((p) => p !== cents).map((p) => (
            <button key={p} type="button" onClick={() => setText((p / 100).toFixed(2))} className={`${quietButtonClass} min-h-[44px]`} data-tag-other>{money(p, sign)}</button>
          ))}
        </div>
      )}
      {!line && (
        <Field label="What is it">
          <input value={item} onChange={(e) => setItem(e.target.value)} list="tag-items" placeholder="on the list, or a new item" className={inputClass} data-tag-item />
          <datalist id="tag-items">{lines.map((g) => <option key={g.id} value={g.label} />)}</datalist>
        </Field>
      )}
      <div role="radiogroup" aria-label="Put it" className="space-y-1" data-tag-where>
        <p className="text-sm font-medium text-gray-800 dark:text-life-50">Put it</p>
        {[['buggy', 'In the buggy'], ['next', 'On the next trip'], ...(chosen ? [['wish', `On the wishlist for ${chosen.name}`]] : [])].map(([key, words]) => (
          <button key={key} type="button" role="radio" aria-checked={where === key} onClick={() => setWhere(key)}
            className={`flex min-h-[44px] w-full items-center rounded-xl border px-3 text-left text-sm ${where === key ? 'border-life-700 bg-life-100 font-medium text-life-800 dark:bg-life-700 dark:text-life-50' : 'border-life-200 text-gray-800 dark:border-life-600 dark:text-life-50'}`} data-tag-where-option={key}>{words}</button>
        ))}
        {where === 'wish' && people.length > 1 && (
          <Field label="Wishlist for"><select value={chosen?.key || ''} onChange={(e) => setPerson(e.target.value)} className={`${inputClass} min-h-[44px]`} data-tag-person>{people.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></Field>
        )}
        {where === 'wish' && chosen?.user_id !== null && chosen && <p className="text-xs text-gray-500 dark:text-life-300">{chosen.name} will not see this.</p>}
      </div>
      {where !== 'buggy' && (
        <div className="grid grid-cols-1 gap-3">
          {where === 'wish' && <Field label="Store"><input value={storeText} onChange={(e) => setStoreText(e.target.value)} list="my-shops" placeholder="which store" className={inputClass} data-tag-store /></Field>}
          <Field label="Sale ends (optional)"><input type="date" value={saleDay} onChange={(e) => setSaleDay(e.target.value)} className={inputClass} data-tag-sale /></Field>
          <p className="text-xs text-gray-500 dark:text-life-300">{where === 'next' ? 'Life Is reminds you before the sale ends.' : 'Life Is reminds you before the sale ends. The price is optional.'}</p>
        </div>
      )}
      {where === 'buggy' && <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={byPound} onChange={(e) => { setByPound(e.target.checked); if (e.target.checked && !perLbText && lastPerLb !== null) setPerLbText((lastPerLb / 100).toFixed(2)); }} className="h-5 w-5 accent-life-600" data-tag-by-pound /> Sold by the pound
      </label>}
      {pound ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Per pound (${sign})`}><input inputMode="decimal" value={perLbText} onChange={(e) => setPerLbText(e.target.value)} placeholder="price" className={inputClass} data-tag-per-lb /></Field>
            <Field label="Weight (lb)"><input inputMode="decimal" value={weightText} onChange={(e) => setWeightText(e.target.value)} placeholder="1.5" className={inputClass} data-tag-weight /></Field>
          </div>
          <p className="text-sm text-gray-800 dark:text-life-50" data-tag-total>{cents === null ? 'Type the weight to get the price.' : `${weight} lb comes to ${money(cents, sign)}.`}</p>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Price (${sign})`}><input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={shopLine.last ? (shopLine.last.cents / 100).toFixed(2) : 'price'} className={inputClass} data-tag-price /></Field>
          {line?.amount ? <Field label="For"><input value={line.amount} disabled className={inputClass} /></Field>
            : <Field label="Size"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder={shopLine.usual_size || shopLine.last?.amount || '30 oz, 2 lb, 6'} className={inputClass} /></Field>}
        </div>
      )}
      {have && haveShut !== name && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-lg bg-life-50 px-3 text-sm text-life-800 dark:bg-life-800 dark:text-life-100" role="status" data-tag-have>
          {have.note}.
          <button type="button" onClick={() => setHaveShut(name)} className="inline-flex min-h-[44px] items-center underline" data-tag-have-ok>Dismiss</button>
        </p>
      )}
      {where === 'buggy' && budgetAfter !== null && (
        <p className={`rounded-lg px-3 py-2 text-sm ${budgetAfter < 0 ? 'bg-honey-100 text-honey-700' : 'bg-life-50 text-life-800 dark:bg-life-800 dark:text-life-100'}`} role="status" data-tag-budget>
          {budgetAfter >= 0 ? `${money(budgetAfter, sign)} left of the trip budget after this.` : `That puts the buggy ${money(-budgetAfter, sign)} over the trip budget. It can still go in.`}
        </p>
      )}
      <div className="text-right"><button type="submit" disabled={!name || (where === 'buggy' && cents === null)} className={`${buttonClass} min-h-[44px]`} data-tag-save>{where === 'next' ? 'Keep for next trip' : where === 'wish' ? 'Put on the wishlist' : line?.done ? 'Save the price' : 'Put it in the buggy'}</button></div>
    </form>
  );
}

/** The budget for this trip, treat money (part of it), and the tax rate. Tax is added only to items marked taxable. */
function TripMoneyForm({ trip, food, sign, onSaved }) {
  const [budget, setBudget] = useState(trip.budget_cents === null ? '' : (trip.budget_cents / 100).toFixed(2));
  const [treat, setTreat] = useState(trip.treat_cents === null ? '' : (trip.treat_cents / 100).toFixed(2));
  const [tax, setTax] = useState(trip.tax_bp ? String(trip.tax_bp / 100) : '');
  const [error, setError] = useState('');
  const budgetCents = budget.trim() === '' ? null : centsOf(budget);
  const treatCents = treat.trim() === '' ? null : centsOf(treat);
  const taxBp = tax.trim() === '' ? null : Math.round(Number.parseFloat(tax.replace(',', '.')) * 100);
  const taxOk = taxBp === null || (Number.isFinite(taxBp) && taxBp >= 0 && taxBp <= 3000);
  const valid = (budget.trim() === '' || budgetCents !== null) && (treat.trim() === '' || treatCents !== null) && taxOk;
  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.put('/api/shopping/settings', { tax_bp: taxBp });
      const { data } = await axios.put('/api/shopping/budget', { budget_cents: budgetCents, treat_cents: treatCents });
      onSaved(data);
    } catch (err) { setError(errorMessage(err, "Couldn't save that")); }
  };
  return (
    <form onSubmit={save} className="space-y-3" data-trip-money-form>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Trip budget (${sign})`}><input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="none" className={inputClass} data-budget-input /></Field>
        <Field label={`Treat money (${sign})`}><input inputMode="decimal" value={treat} onChange={(e) => setTreat(e.target.value)} placeholder="none" className={inputClass} data-treat-input /></Field>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">Treat money comes out of the budget. It is not extra. Lines you mark as a treat count against it.</p>
      {food && <p className="text-xs text-gray-500 dark:text-life-300" data-month-hint>Food budget this month: {money(Math.max(0, food.left_cents), sign)} left of {money(food.planned_cents, sign)}.</p>}
      <Field label="Sales tax (%)"><input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="no tax" className={inputClass} data-tax-input /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">Kept until you change it. Tax is added only to items you mark taxable. Nothing is taxed by default.</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="text-right"><button type="submit" disabled={!valid} className={`${buttonClass} min-h-[44px]`} data-trip-money-save>Save</button></div>
    </form>
  );
}

/** Where a thing is usually bought, and in what size. Kept for the thing, so it holds every time it's on the list. */
function UsualForm({ line, hasAmount, snapOn, extra, onSave, onMarks }) {
  const [form, setForm] = useState({ store: line.usual_store || '', size: line.usual_size || '' });
  const [marks, setMarks] = useState({ taxable: line.taxable, treat: line.treat, snap: line.snap_fix || '' });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await onSave({ store: form.store.trim() || null, size: form.size.trim() || null }, marks); } catch (err) { setError(errorMessage(err, "Couldn't save")); }
  };
  return (
    <div className="space-y-4">
    <form onSubmit={submit} className="space-y-3">
      <Field label="Usually bought at"><input list="my-shops" value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })} placeholder={line.likely_store ? `last time: ${line.likely_store}` : 'any store'} className={inputClass} /></Field>
      <Field label="Usual size"><input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="30 oz, 3 lb, 6" className={inputClass} /></Field>
      <div className="space-y-1">
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={marks.taxable} onChange={(e) => setMarks({ ...marks, taxable: e.target.checked })} className="h-5 w-5 accent-life-600" data-mark-taxable /> Taxable</label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={marks.treat} onChange={(e) => setMarks({ ...marks, treat: e.target.checked })} className="h-5 w-5 accent-life-600" data-mark-treat /> A treat (counts against treat money)</label>
      </div>
      {snapOn && line.snap_food && <SnapChoice value={marks.snap} now={line.snap} onChange={(v) => setMarks({ ...marks, snap: v })} />}
      <p className="text-xs text-gray-500 dark:text-life-300">
        This is remembered for the item itself, so it's here every time it's on the list. The store lets the list be laid out by store.
        The size shows on the list when a line gives no amount{hasAmount ? ' (this one does, so its own amount is used)' : ''}, and is the size a price is taken to be for unless you type another.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>Save</button></div>
    </form>
    {extra}
    </div>
  );
}
