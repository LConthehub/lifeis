import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import Icon from '../components/Icon';
import Scanner from '../components/Scanner';
import { HowThisWorks, buttonClass, quietButtonClass, cardClass, inputClass, errorMessage } from '../components/ui';
import { withInside } from '../placeCounts';
import { leftOver, spotName } from '../inOut';
import ReceiptIn, { undoReceipt } from '../components/ReceiptIn';
import { plural, t } from '../lang.js';

const SAME_SCAN_MS = 2500;
const kept = (id) => { try { return Number(window.sessionStorage.getItem(`lifeis.in-out-spot.${id}`)) || null; } catch { return null; } };
const keep = (id, spot) => { try { window.sessionStorage.setItem(`lifeis.in-out-spot.${id}`, spot ? String(spot) : ''); } catch { /* the pick just isn't kept */ } };

/**
 * A fridge, freezer or cupboard's sticker lands here: two big choices, Putting in and Taking out. A spot inside the place
 * (a shelf, a drawer) can be picked once and stays picked; it is optional. Putting in goes to the pantry and is kept at the
 * spot. Taking out lists what is kept there, with its spot, and takes one, some or all.
 */
export default function InOut() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') === 'in' ? 'in' : params.get('mode') === 'out' ? 'out' : '';
  const [places, setPlaces] = useState(null);
  const [food, setFood] = useState([]);
  const [supplies, setSupplies] = useState([]);
  const [spot, setSpot] = useState(() => kept(id));
  const [making, setMaking] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [log, setLog] = useState([]);
  const [problem, setProblem] = useState('');
  const counter = useRef(0);
  const note = (entry) => { counter.current += 1; setLog((list) => [{ key: counter.current, ...entry }, ...list].slice(0, 50)); };

  const load = useCallback(() => {
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => setPlaces([]));
    axios.get('/api/kitchen/pantry', { params: { look: 1 } }).then(({ data }) => setFood(data.items)).catch(() => setFood([]));
    axios.get('/api/things/items', { params: { place_id: id } }).then(({ data }) => setSupplies(data)).catch(() => setSupplies([]));
  }, [id]);
  useEffect(() => { setSpot(kept(id)); setLog([]); setMaking(null); load(); }, [id, load]);

  if (!places) return null;
  const place = places.find((p) => p.id === id);
  if (!place) return <p className="text-sm text-gray-700 dark:text-life-100">{t("That place isn't here anymore. It may have been deleted.")} <Link to="/things/places" className="underline">{t('All places')}</Link></p>;
  const under = withInside(places, id);
  const spots = places.filter((p) => under.has(p.id) && p.id !== id).sort((a, b) => a.path.localeCompare(b.path));
  const chosen = spot !== null && under.has(spot) ? spot : null;
  const target = chosen ?? id;
  const targetPlace = places.find((p) => p.id === target);
  const targetName = spotName(place, targetPlace);
  const choose = (next) => { setSpot(next); keep(id, next); };
  const setMode = (next) => { setProblem(''); setParams(next ? { mode: next } : {}, { replace: true }); };
  const fail = (err, fallback) => setProblem(err ? errorMessage(err, fallback) : fallback);

  const makeSpot = async (e) => {
    e.preventDefault();
    const name = making.trim();
    if (!name) return;
    setProblem('');
    try {
      const { data } = await axios.post('/api/things/places', { name, parent_id: target });
      const made = Array.isArray(data) ? data.find((p) => p.parent_id === target && p.name === name) : null;
      setMaking(null); if (made) choose(made.id); load();
    } catch (err) { fail(err, t("Couldn't make that spot. Try again.")); }
  };

  const putIn = async (name, quantity, unit, supply = false) => {
    setProblem('');
    try {
      const { data } = await axios.post(supply ? '/api/things/items/stock' : '/api/kitchen/pantry/put-in', { name, quantity, unit, place_id: target });
      note({ text: t('{name} is in {place}', { name: data.item.name, place: targetName }) });
      load();
      return true;
    } catch (err) { fail(err, t("Couldn't put that in. Try again.")); return false; }
  };

  const batches = food.flatMap((item) => (item.batches || []).filter((b) => b.place_id !== null && under.has(b.place_id) && b.quantity !== 0).map((b) => ({ item, batch: b })))
    .sort((a, b) => a.item.name.localeCompare(b.item.name));

  // Things kept here that are counted down: household supplies, or anything with an amount of more than one (or a unit).
  const counted = supplies.filter((one) => one.place_id !== null && under.has(one.place_id) && one.quantity !== 0 && (one.kind === 'Household supplies' || (one.quantity ?? 0) > 1 || one.unit))
    .map((thing) => ({ thing })).sort((a, b) => a.thing.name.localeCompare(b.thing.name));

  const takeThing = async ({ thing }, amount) => {
    setProblem('');
    const all = amount === null || thing.quantity === null || amount >= thing.quantity - 1e-9;
    const next = all ? 0 : Math.round((thing.quantity - amount) * 10000) / 10000;
    try {
      await axios.post(`/api/things/items/${thing.id}/amount`, { quantity: next });
      note({
        text: all ? t('{name} is out of {place}', { name: thing.name, place: spotName(place, places.find((p) => p.id === thing.place_id) || place) }) : t('Took {amount} of {name}', { amount: `${amount}${thing.unit ? ` ${thing.unit}` : ''}`, name: thing.name }),
        ran_out: next === 0 ? thing.name : null,
        undo: { thing: thing.id, quantity: thing.quantity, name: thing.name },
      });
      load();
    } catch (err) { fail(err, t("Couldn't take that out. Try again.")); }
  };

  const takeOut = async ({ item, batch }, amount) => {
    setProblem('');
    const all = amount === null || batch.quantity === null || amount >= batch.quantity - 1e-9;
    const taken = all ? batch.quantity : amount;
    try {
      await axios.post(`/api/kitchen/pantry/${item.id}/batch`, { batch_id: batch.id, quantity: all ? 0 : Math.round((batch.quantity - amount) * 10000) / 10000 });
      const left = leftOver(item, taken ?? 0);
      const out = item.quantity === null ? all : left === 0;
      note({
        text: all ? t('{name} is out of {place}', { name: item.name, place: spotName(place, places.find((p) => p.id === batch.place_id) || place) }) : t('Took {amount} of {name}', { amount: `${amount}${item.unit ? ` ${item.unit}` : ''}`, name: item.name }),
        ran_out: out ? item.name : null,
        undo: taken ? { name: item.name, quantity: taken, unit: item.unit, place_id: batch.place_id } : null,
      });
      load();
    } catch (err) { fail(err, t("Couldn't take that out. Try again.")); }
  };

  return (
    <div className="space-y-4" data-in-out>
      <nav aria-label={t('Where this is')} className="text-sm text-life-700 dark:text-life-100">
        <Link to={`/things/places/${id}`} className="inline-flex min-h-[44px] items-center underline">{t('See everything in {place}', { place: place.name })}</Link>
      </nav>
      <h1 className="text-xl font-semibold text-life-800 dark:text-life-50"><Icon of="place" /> {place.name}</h1>

      <div className="grid grid-cols-2 gap-3" role="group" aria-label={t('What are you doing?')}>
        {[['in', 'Putting in'], ['out', 'Taking out']].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(mode === key ? '' : key)}
            className={`min-h-[64px] rounded-xl px-3 text-lg font-semibold ${mode === key ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`}>{t(label)}</button>
        ))}
      </div>

      {mode && !(mode === 'in' && receiptOpen) && (
        <section className="space-y-2" aria-label={t('Which spot')}>
          <p className="text-sm text-gray-600 dark:text-life-100">{mode === 'in' ? t('Where in {place}? You can skip this.', { place: place.name }) : t('Only from one spot? You can skip this.')}</p>
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Spots in {place}', { place: place.name })}>
            {[[null, t('Anywhere in {place}', { place: place.name })], ...spots.map((s) => [s.id, spotName(place, s)])].map(([key, label]) => (
              <button key={key ?? 'all'} type="button" aria-pressed={chosen === key} onClick={() => choose(key)}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm ${chosen === key ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`}>{label}</button>
            ))}
          </div>
          {making === null ? (
            <button type="button" onClick={() => setMaking('')} className="min-h-[44px] text-sm font-semibold text-life-700 dark:text-life-100">{t('+ Add a spot inside {place}', { place: targetName })}</button>
          ) : (
            <form onSubmit={makeSpot} className="flex gap-1.5">
              <input autoFocus value={making} onChange={(e) => setMaking(e.target.value)} aria-label={t('The new spot')} placeholder={t('Top shelf')} className={`${inputClass} min-h-[44px]`} />
              <button type="submit" disabled={!making.trim()} className={`${quietButtonClass} min-h-[44px]`}>{t('Add')}</button>
              <button type="button" onClick={() => setMaking(null)} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
            </form>
          )}
        </section>
      )}

      {problem && <p className="text-sm text-red-600" role="alert">{problem}</p>}
      {mode === 'in' && <PutIn target={targetName} herePath={targetPlace?.path || ''} spots={spots.map((p) => ({ id: p.id, label: spotName(place, p) }))} onReceiptOpen={setReceiptOpen} onPut={putIn} fail={fail} place={target} reload={load} places={places} onPlaces={setPlaces} onReceipt={(r) => note({ receipt: r })} />}
      {mode === 'out' && <TakeOut rows={batches} things={counted} food={food} place={place} places={places} onTake={takeOut} onTakeThing={takeThing} fail={fail} />}

      {log.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" aria-live="polite" data-in-out-log>
          {log.map((line) => <LogLine key={line.key} line={line} onPut={putBack(line, note, load, fail)} />)}
        </ul>
      )}
      {!mode && (
        <HowThisWorks>
          <p>{t('Putting in adds food to the pantry and keeps it in this spot.')}</p>
          <p>{t('Taking out lists what is kept here. Take one, some or all of it.')}</p>
          <p>{t('Picking a spot is optional. Without one, food goes under the whole place.')}</p>
        </HowThisWorks>
      )}
    </div>
  );
}

/** "Put it back" for a line about something taken out, and "On the grocery list" for something that ran out. */
const putBack = (line, note, load, fail) => async (what) => {
  if (what === 'receipt') {
    const trouble = await undoReceipt(line.receipt.made);
    note({ text: trouble.length ? t('The receipt is taken back, except {foods}. Change those by hand.', { foods: trouble.join(', ') }) : t('The receipt is taken back.') });
    load();
  } else if (what === 'undo' && line.undo.thing) {
    try { await axios.post(`/api/things/items/${line.undo.thing}/amount`, { quantity: line.undo.quantity ?? 1 }); note({ text: t('{name} is back', { name: line.undo.name }) }); load(); } catch (err) { fail(err, t("Couldn't put that back. Try again.")); }
  } else if (what === 'undo') {
    try {
      await axios.post('/api/kitchen/pantry/put-in', { name: line.undo.name, quantity: line.undo.quantity, unit: line.undo.unit, place_id: line.undo.place_id });
      note({ text: t('{name} is back', { name: line.undo.name }) });
      load();
    } catch (err) { fail(err, t("Couldn't put that back. Try again.")); }
  } else {
    try { await axios.post('/api/kitchen/grocery', { label: line.ran_out }); note({ text: t('{name} is on the grocery list.', { name: line.ran_out }) }); } catch (err) { fail(err, t("Couldn't add it. Try again.")); }
  }
};

/** "5 lines went in: 3 in Fridge, 2 with no place. 1 skipped." */
function receiptWords({ made, failed, skipped, places }) {
  const where = new Map();
  // No place is said as where it went: the pantry for food, supplies for the rest.
  for (const m of made) { const key = m.place === null ? (m.food ? '\u0000pantry' : '\u0000supplies') : (places.find((p) => p.id === m.place)?.name ?? ''); where.set(key, (where.get(key) || 0) + 1); }
  const parts = [...where.entries()].map(([key, n]) => (key === '\u0000pantry' ? t('{n} in the pantry', { n }) : key === '\u0000supplies' ? t('{n} in supplies', { n }) : t('{n} in {place}', { n, place: key })));
  return [plural(made.length, '{n} line went in', '{n} lines went in') + (parts.length ? `: ${parts.join(', ')}.` : '.'),
    skipped > 0 ? plural(skipped, '{n} skipped.', '{n} skipped.') : '', failed.length ? t("Couldn't put in: {lines}.", { lines: failed.join('; ') }) : ''].filter(Boolean).join(' ');
}

function LogLine({ line, onPut }) {
  const [done, setDone] = useState({});
  const act = async (what) => { setDone((d) => ({ ...d, [what]: true })); await onPut(what); };
  return (
    <li>
      <span className="block">{line.receipt ? receiptWords(line.receipt) : line.text}</span>
      <span className="flex flex-wrap gap-x-4">
      {line.receipt && line.receipt.made.length > 0 && !done.receipt && <button type="button" onClick={() => act('receipt')} className="min-h-[44px] font-semibold underline">{t('Undo the receipt')}</button>}
      {line.undo && !done.undo && <button type="button" onClick={() => act('undo')} className="min-h-[44px] font-semibold underline">{t('Put it back')}</button>}
      {line.ran_out && !done.groceries && <button type="button" onClick={() => act('groceries')} className="min-h-[44px] font-semibold underline">{t('Add {name} to the grocery list', { name: line.ran_out })}</button>}
      </span>
    </li>
  );
}

/** Type a food and how much, or scan its barcode. */
function PutIn({ target, herePath, spots, onPut, fail, place, reload, places, onPlaces, onReceipt, onReceiptOpen }) {
  const [receipt, setReceiptNow] = useState(false);
  const setReceipt = (open) => { setReceiptNow(open); onReceiptOpen(open); };
  const [supply, setSupply] = useState(false);     // typed in as something that is not food
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [scanning, setScanning] = useState(false);
  const [unknown, setUnknown] = useState(null);      // a barcode Life Is has not seen: asks what it is
  const [scanName, setScanName] = useState('');
  const [round, setRound] = useState(0);
  const last = useRef({ code: '', at: 0 });
  const [say, setSay] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (await onPut(name.trim(), amount === '' ? null : Number(amount), unit.trim() || null, supply)) { setName(''); setAmount(''); setUnit(''); }
  };

  const scanned = async (raw, given) => {
    const code = String(raw).trim();
    const now = Date.now();
    if (!given && code === last.current.code && now - last.current.at < SAME_SCAN_MS) return;
    last.current = { code, at: now };
    setSay('');
    try {
      const { data: seen } = await axios.get('/api/kitchen/pantry/scan', { params: { code } });
      if (!seen.ingredient && !given) { setUnknown(seen.barcode); setScanName(''); setScanning(false); return; }
      const { data } = await axios.post('/api/kitchen/pantry/scan', { code: seen.barcode, place_id: place, ...(given ? { name: given } : {}) });
      setSay(t('{name} is in {place}', { name: data.item.name, place: target }));
      setUnknown(null); reload();
    } catch (err) { fail(err, t("That scan didn't work. Try again.")); setRound((r) => r + 1); }
  };

  return (
    <section className="space-y-3" data-put-in>
      {!receipt && <form onSubmit={submit} className={`${cardClass} space-y-2`}>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('Food or supply')}>
          {[[false, 'Food'], [true, 'Supply']].map(([is, label]) => (
            <button key={label} type="button" aria-pressed={supply === is} onClick={() => setSupply(is)}
              className={`min-h-[44px] rounded-lg text-sm font-semibold ${supply === is ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`}>{t(label)}</button>
          ))}
        </div>
        <label className="block text-sm font-semibold text-life-800 dark:text-life-50" htmlFor="put-name">{t('What are you putting in?')}</label>
        <input id="put-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={supply ? t('e.g. paper towels') : t('e.g. milk')} className={`${inputClass} min-h-[44px]`} />
        <div className="grid grid-cols-2 gap-2">
          <input type="number" min="0" step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={t('How much')} placeholder={t('How much (optional)')} className={`${inputClass} min-h-[44px]`} />
          <input value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={t('Unit')} placeholder={t('oz, can, bag…')} className={`${inputClass} min-h-[44px]`} />
        </div>
        <button type="submit" disabled={!name.trim()} className={`${buttonClass} min-h-[52px] w-full`}>{t('Put it in {place}', { place: target })}</button>
      </form>}
      {receipt && <ReceiptIn here={place} hereName={target} herePath={herePath} spots={spots} places={places} onPlaces={onPlaces} reload={reload} onClose={() => setReceipt(false)} onDone={(r) => { setReceipt(false); onReceipt(r); }} />}
      {receipt ? null : unknown ? (
        <form onSubmit={(e) => { e.preventDefault(); scanned(unknown, scanName.trim()); }} className={`${cardClass} space-y-2`} data-name-scanned>
          <p className="text-sm text-gray-800 dark:text-life-50">{t('New barcode {code}. Say what it is, and Life Is will remember it.', { code: unknown })}</p>
          <input autoFocus value={scanName} onChange={(e) => setScanName(e.target.value)} aria-label={t('What to call it')} placeholder={t('e.g. coffee')} className={`${inputClass} min-h-[44px]`} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUnknown(null)} className={`${quietButtonClass} min-h-[44px]`}>{t('Skip')}</button>
            <button type="submit" disabled={!scanName.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Put it in {place}', { place: target })}</button>
          </div>
        </form>
      ) : scanning ? (
        <div className="space-y-2 [&_button]:min-h-[44px] [&_input]:min-h-[44px]">
          <Scanner key={round} continuous onCode={(c) => scanned(c)} label={t('Point the camera at the barcode on the package')} />
          <button type="button" onClick={() => setScanning(false)} className={`${quietButtonClass} min-h-[44px]`}>{t('Done')}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <button type="button" onClick={() => setScanning(true)} className={`${quietButtonClass} min-h-[52px] w-full`}><Icon of="scan" /> {t('Scan a barcode instead')}</button>
          <button type="button" onClick={() => setReceipt(true)} className={`${quietButtonClass} min-h-[52px] w-full`}><Icon of="receipt" /> {t('Scan a receipt')}</button>
        </div>
      )}
      {say && <p className="text-sm text-life-800 dark:text-life-50" aria-live="polite">{say}</p>}
    </section>
  );
}

/** Everything kept here with its spot; tap one to take all of it or some. Scanning a barcode takes one. */
function TakeOut({ rows, things, food, place, places, onTake, onTakeThing, fail }) {
  const [otherThings, setOtherThings] = useState([]);
  const [open, setOpen] = useState(null);
  const [some, setSome] = useState('');
  const [scanning, setScanning] = useState(false);
  const [find, setFind] = useState('');
  const last = useRef({ code: '', at: 0 });
  const word = find.trim().toLowerCase();
  const everything = [...rows, ...things];
  const shown = everything.filter((row) => !word || (row.item || row.thing).name.toLowerCase().includes(word));
  // Found by name, wherever it is kept, including food and supplies with no place.
  const hereKeys = new Set(rows.map(({ item, batch }) => `${item.id}-${batch.id}`));
  const hereThings = new Set(things.map(({ thing }) => thing.id));
  const typed = word.length >= 2;
  useEffect(() => {
    if (!typed) { setOtherThings([]); return undefined; }
    const later = setTimeout(() => axios.get('/api/things/items', { params: { q: word } }).then(({ data }) => setOtherThings(data)).catch(() => setOtherThings([])), 250);
    return () => clearTimeout(later);
  }, [typed, word]);
  const elsewhere = typed ? [
    ...food.flatMap((item) => (item.batches || []).filter((b) => b.quantity !== 0 && !hereKeys.has(`${item.id}-${b.id}`)).map((batch) => ({ item, batch }))).filter(({ item }) => item.name.toLowerCase().includes(word)),
    ...otherThings.filter((one) => one.quantity !== 0 && !hereThings.has(one.id)).map((thing) => ({ thing })),
  ] : [];

  const scanned = async (raw) => {
    const code = String(raw).trim();
    const now = Date.now();
    if (code === last.current.code && now - last.current.at < SAME_SCAN_MS) return;
    last.current = { code, at: now };
    try {
      const { data } = await axios.get('/api/kitchen/pantry/scan', { params: { code } });
      const there = (list) => list.find(({ item }) => item.ingredient_id === data.ingredient?.id && item.id !== undefined);
      const anywhere = food.flatMap((item) => (item.batches || []).filter((b) => b.quantity !== 0).map((batch) => ({ item, batch })));
      const hit = data.ingredient && (there(rows) || there(anywhere));
      if (!hit) { fail(null, data.ingredient ? t("That isn't kept anywhere.") : t("That barcode isn't one Life Is knows yet.")); return; }
      await onTake(hit, hit.batch.quantity !== null && hit.batch.quantity > 1 ? 1 : null);
    } catch (err) { fail(err, t("That scan didn't work. Try again.")); }
  };
  const eachPlace = (p, isThing = false) => (p === null ? (isThing ? t('Supplies') : t('Pantry')) : spotName(place, places.find((x) => x.id === p) || place));

  const line = (row) => {
    const { item, batch, thing } = row;
    const name = (item || thing).name;
    const key = thing ? `t${thing.id}` : `${item.id}-${batch.id}`;
    const isOpen = open === key;
    const have = thing ? thing.quantity : batch.quantity;
    const many = have !== null && have > 1;
    const take = thing ? onTakeThing : onTake;
    return (
      <li key={key}>
        <button type="button" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : key); setSome(''); }} className="flex min-h-[56px] w-full items-center gap-2 py-1 text-left text-life-800 dark:text-life-50">
          <span className="flex-1">{name}<span className="block text-xs text-gray-500 dark:text-life-300">{thing ? `${t('Supply')} · ` : ''}{eachPlace(thing ? thing.place_id : batch.place_id, Boolean(thing))}</span></span>
          <span className="text-sm text-gray-600 dark:text-life-100">{thing ? thing.amount : batch.amount}</span>
        </button>
        {isOpen && (
          <div className="flex flex-wrap items-center gap-2 pb-3">
            <button type="button" onClick={() => { setOpen(null); take(row, null); }} className={`${buttonClass} min-h-[48px]`}>{many ? t('Take all') : t('Take it out')}</button>
            {many && (
              <form onSubmit={(e) => { e.preventDefault(); const n = Number(some); if (n > 0) { setOpen(null); take(row, n); } }} className="flex items-center gap-1.5">
                <input type="number" min="0" step="any" inputMode="decimal" value={some} onChange={(e) => setSome(e.target.value)} aria-label={t('How much to take')} placeholder={t('How much')} className={`${inputClass} min-h-[48px] w-28`} />
                <button type="submit" disabled={!(Number(some) > 0)} className={`${quietButtonClass} min-h-[48px]`}>{t('Take some')}</button>
              </form>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="space-y-3" data-take-out>
      <input value={find} onChange={(e) => setFind(e.target.value)} aria-label={t('Find by name')} placeholder={t('Find by name, here or anywhere')} className={`${inputClass} min-h-[44px]`} />
      {everything.length === 0 && word.length < 2 && <p className="text-sm text-gray-600 dark:text-life-100">{t('Nothing is kept here yet. Put something in first, or find it by name above.')}</p>}
      {shown.length > 0 && <ul className="divide-y divide-life-100 dark:divide-life-700">{shown.map(line)}</ul>}
      {word.length >= 2 && shown.length === 0 && elsewhere.length === 0 && <p className="text-sm text-gray-600 dark:text-life-100">{t('Nothing matches that.')}</p>}
      {elsewhere.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Kept somewhere else')}</h2>
          <ul className="divide-y divide-life-100 dark:divide-life-700" data-elsewhere>{elsewhere.map(line)}</ul>
        </>
      )}
      {scanning ? (
        <div className="space-y-2 [&_button]:min-h-[44px] [&_input]:min-h-[44px]">
          <Scanner continuous onCode={scanned} label={t('Point the camera at the barcode on what you took')} />
          <button type="button" onClick={() => setScanning(false)} className={`${quietButtonClass} min-h-[44px]`}>{t('Done')}</button>
        </div>
      ) : <button type="button" onClick={() => setScanning(true)} className={`${quietButtonClass} min-h-[52px] w-full`}><Icon of="scan" /> {t('Scan what you took')}</button>}
    </section>
  );
}
