import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import Scanner from './Scanner';
import { lookUpProduct, sizeParts } from './productLookup';
import NameNowChoice from './NameNowChoice';
import { isVagueName } from './vagueName';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';

// A scanner can report one can again and again while it is in view: the same number within this long is one can.
const SAME_CAN_MS = 2000;

const PLURAL = { clove: 'cloves', can: 'cans', tin: 'tins', jar: 'jars', pinch: 'pinches', dash: 'dashes', slice: 'slices', stick: 'sticks', sprig: 'sprigs', bunch: 'bunches', head: 'heads', package: 'packages', packet: 'packets', bag: 'bags', box: 'boxes', handful: 'handfuls', piece: 'pieces', stalk: 'stalks', leaf: 'leaves', cup: 'cups' };
/** What one scan put in: "1 can", "15 oz", or "some" when no amount was known. */
const howMuch = (added) => {
  if (!added || added.quantity === null || added.quantity === undefined) return 'some';
  const q = Number(added.quantity);
  const n = String(Math.round(q * 100) / 100);
  const unit = added.unit ? (q > 1.02 ? PLURAL[added.unit] ?? added.unit : added.unit) : '';
  return unit ? `${n} ${unit}` : n;
};
/** The pantry's amount in words: an amount of zero is "none left". */
const nowWords = (amount) => (/^0(\s|$)/.test(String(amount ?? '')) ? 'none left' : amount);
/** The scans of one thing together, in the order each thing first came in. */
const byItem = (lines) => {
  const groups = new Map();
  for (const line of lines) {
    const id = line.name.toLowerCase();
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(line);
  }
  return [...groups.values()];
};

/**
 * Scan things as they come home, can after can. The camera stays on. A barcode Life Is knows goes in the pantry at
 * once, one of it, and a short line says what it is now. A barcode it does not know is set aside. "Done" closes the
 * camera, shows what went in (each with Undo), and then names the new barcodes one at a time. Asking Open Food Facts
 * what a new barcode is happens only when the person has turned grocery look-ups on, exactly as on the grocery page,
 * and only at Done.
 */
export default function ScanToPantry({ onChanged, onClose, closeAsks = 0 }) {
  const [phase, setPhase] = useState('scanning');    // scanning, then done
  const [feed, setFeed] = useState([]);              // the lines under the camera, newest first
  const [added, setAdded] = useState([]);            // what went in: { key, name, now, added, state }
  const [aside, setAside] = useState([]);            // new barcodes waiting to be named
  const recent = useRef(new Map());                  // barcode -> when it was last taken in
  const asideNow = useRef(new Set());
  const counter = useRef(0);
  const key = () => { counter.current += 1; return counter.current; };
  const say = (text, bad = false) => setFeed((list) => [{ key: key(), text, bad }, ...list]);

  const take = async (raw) => {
    const code = String(raw).trim();
    const at = Date.now();
    const last = recent.current.get(code);
    if (!code || (last !== undefined && at - last < SAME_CAN_MS)) return;
    recent.current.set(code, at);
    if (asideNow.current.has(code)) return;
    try {
      const { data: seen } = await axios.get('/api/kitchen/pantry/scan', { params: { code } });
      if (!seen.ingredient) {
        asideNow.current.add(seen.barcode);
        setAside((list) => [...list, seen.barcode]);
        say(`New barcode ${seen.barcode}, name it at Done`);
        return;
      }
      const { data } = await axios.post('/api/kitchen/pantry/scan', { code: seen.barcode });
      setAdded((list) => [...list, { key: key(), at: key(), name: data.item.name, now: data.item.amount, added: data.added, state: 'in' }]);
      say(`${data.item.name}, now ${data.item.amount}`);
      onChanged();
    } catch (err) {
      recent.current.delete(code);
      say(errorMessage(err, `Couldn't add ${code}. Scan it again.`), true);
    }
  };
  // The camera is started once; it always reaches the newest version of this.
  const latest = useRef(take);
  latest.current = take;
  const onCode = useCallback((code) => latest.current(code), []);

  const undo = async (line) => {
    setAdded((list) => list.map((l) => (l.key === line.key ? { ...l, state: 'undoing', problem: '' } : l)));
    try {
      const { data } = await axios.post('/api/kitchen/pantry/scan/undo', line.added);
      setAdded((list) => list.map((l) => (l.key === line.key ? { ...l, state: data.undone ? 'out' : 'in', at: key(), now: data.item ? data.item.amount : l.now, problem: data.undone ? '' : "Couldn't take it back. Change the amount on the Pantry page." } : l)));
      onChanged();
    } catch (err) {
      setAdded((list) => list.map((l) => (l.key === line.key ? { ...l, state: 'in', problem: errorMessage(err, "Couldn't take it back. Try again.") } : l)));
    }
  };

  const named = (code, line) => {
    asideNow.current.delete(code);
    setAside((list) => list.filter((c) => c !== code));
    if (line) { setAdded((list) => [...list, { key: key(), at: key(), ...line, state: 'in' }]); onChanged(); }
  };
  const scanMore = () => { setFeed([]); setPhase('scanning'); };

  // The sheet's own X asks to close. New barcodes still waiting are not dropped without asking.
  const [leaving, setLeaving] = useState(false);
  const waiting = useRef(0);
  waiting.current = aside.length;
  useEffect(() => { if (closeAsks > 0) { if (waiting.current > 0) setLeaving(true); else if (onClose) onClose(); } }, [closeAsks]); // eslint-disable-line react-hooks/exhaustive-deps

  if (leaving && aside.length > 0) {
    return (
      <div className="space-y-4" data-leave-question>
        <p className="text-sm text-gray-800 dark:text-life-50">
          {aside.length === 1 ? '1 new barcode is not named yet.' : `${aside.length} new barcodes are not named yet.`} Nothing was added for {aside.length === 1 ? 'it' : 'them'}.
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => onClose && onClose()} className={`${quietButtonClass} min-h-[44px]`}>Close and leave them out</button>
          <button type="button" onClick={() => { setLeaving(false); setPhase('done'); }} className={`${buttonClass} min-h-[44px]`}>Name them now</button>
        </div>
      </div>
    );
  }

  if (phase === 'scanning') {
    return (
      <div className="space-y-3">
        <div className="space-y-2 [&_button]:min-h-[44px] [&_input]:min-h-[44px]">
          <Scanner continuous onCode={onCode} label="Point the camera at the barcode on the package" />
        </div>
        <div className="flex justify-end"><button type="button" onClick={() => setPhase('done')} className={`${buttonClass} min-h-[44px]`}>Done</button></div>
        {feed.length === 0
          ? <p className="text-sm text-gray-600 dark:text-life-100">Scan one can after another. Each one goes in the pantry as you scan.</p>
          : (
            <ul className="space-y-1 rounded-lg bg-life-100 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" aria-live="polite" data-scan-feed>
              {feed.map((line) => <li key={line.key} className={line.bad ? 'text-red-700 dark:text-red-300' : ''}>{line.text}</li>)}
            </ul>
          )}
      </div>
    );
  }

  const nothing = added.length === 0 && aside.length === 0;
  return (
    <div className="space-y-4" data-scan-done>
      {nothing && <p className="text-sm text-gray-600 dark:text-life-100">Nothing was scanned.</p>}
      {added.length > 0 && (
        <section className="space-y-1" data-scanned-in>
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">In the pantry</h3>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {byItem(added).map((scans) => {
              const latest = scans.reduce((a, b) => (b.at > a.at ? b : a));
              return (
                <li key={scans[0].key} className="py-1" data-scanned-item>
                  <ul>
                    {scans.map((line) => (
                      <li key={line.key}>
                        <div className="flex items-center gap-2">
                          <span className="flex-1 text-sm text-gray-800 dark:text-life-50">
                            {line.state === 'out' ? `${line.name}, ${howMuch(line.added)}, taken back` : `${line.name}, ${howMuch(line.added)}`}
                          </span>
                          {line.state !== 'out' && (
                            <button type="button" disabled={line.state === 'undoing'} onClick={() => undo(line)} aria-label={`Undo ${line.name}`} className={`${quietButtonClass} min-h-[44px]`}>Undo</button>
                          )}
                        </div>
                        {line.problem && <p className="text-sm text-red-600" role="alert">{line.problem}</p>}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-gray-600 dark:text-life-200" data-pantry-now>In the pantry now: {nowWords(latest.now)}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {aside.length > 0 && <NameOne key={aside[0]} code={aside[0]} left={aside.length} onNamed={named} />}
      {aside.length === 0 && (
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={scanMore} className={`${quietButtonClass} min-h-[44px]`}>Scan more</button>
          {onClose && <button type="button" onClick={onClose} className={`${buttonClass} min-h-[44px]`}>Close</button>}
        </div>
      )}
    </div>
  );
}

/** A barcode Life Is has not seen: say what it is (an ingredient you have, or a new one), its size and how much came home. */
function NameOne({ code, left, onNamed }) {
  const [product, setProduct] = useState(null);      // its name from the look-up, when that is on
  const [ingredients, setIngredients] = useState([]);
  const [which, setWhich] = useState('');
  const [name, setName] = useState('');
  const [size, setSize] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);     // a vague name: name it now, or save and rename later
  const nameBox = useRef(null);

  useEffect(() => {
    let gone = false;
    axios.get('/api/kitchen/ingredients').then(({ data }) => { if (!gone) setIngredients(data); }).catch(() => {});
    lookUpProduct(code).then((found) => {
      if (gone || !found) return;
      setProduct(found); setName(found.name); setSize(found.size || '');
      const parts = sizeParts(found.size); setAmount(parts.quantity); setUnit(parts.unit);
    });
    return () => { gone = true; };
  }, [code]);

  const submit = async (e, later = false) => {
    e.preventDefault();
    if (which === '' && !later && isVagueName(name)) { setAsking(true); return; }
    setError(''); setBusy(true); setAsking(false);
    const label = product ? [product.name, product.brand, product.size].filter(Boolean).join(', ') : null;
    const body = { code, unit: unit.trim() || null, product: label, size: size.trim() || null };
    if (amount !== '') body.quantity = Number(amount);
    if (which === '') { body.name = name; if (later && isVagueName(name)) body.needs_name = true; } else body.ingredient_id = Number(which);
    try {
      const { data } = await axios.post('/api/kitchen/pantry/scan', body);
      onNamed(code, { name: data.item.name, now: data.item.amount, added: data.added });
    } catch (err) { setError(errorMessage(err, "Couldn't add it. Try again.")); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-3" data-name-one>
      <p className="text-sm text-gray-800 dark:text-life-50">
        New barcode <span className="font-mono">{code}</span>{left > 1 ? ` (${left} to name)` : ''}. Say what it is, and Life Is will remember it.
      </p>
      {product && <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50"><span className="block text-xs text-gray-500 dark:text-life-300">Open Food Facts says it's</span>{[product.name, product.brand, product.size].filter(Boolean).join(' · ')}</p>}
      <Field label="It's this ingredient">
        <select value={which} onChange={(e) => setWhich(e.target.value)} className={`${inputClass} min-h-[44px]`}>
          <option value="">Something new</option>
          {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </Field>
      {which === '' && <Field label="What to call it *"><input ref={nameBox} required value={name} onChange={(e) => { setName(e.target.value); setAsking(false); }} placeholder="e.g. coffee" className={`${inputClass} min-h-[44px]`} /></Field>}
      <Field label="The size on the package"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="30 oz, 400 g, 6" className={`${inputClass} min-h-[44px]`} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="How much"><input type="number" min="0" step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="usual size" className={`${inputClass} min-h-[44px]`} /></Field>
        <Field label="Unit"><input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="oz, can, bag…" className={`${inputClass} min-h-[44px]`} /></Field>
      </div>
      {which === '' && <p className="text-xs text-gray-500 dark:text-life-300">Use the everyday name, like coffee, so it matches your recipes and grocery list.</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {asking && <NameNowChoice name={name.trim()} busy={busy} onNameNow={() => { setAsking(false); nameBox.current?.focus(); nameBox.current?.select(); }} onLater={(e) => submit(e, true)} />}
      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={() => onNamed(code, null)} className={`${quietButtonClass} min-h-[44px]`}>Skip</button>
        <button type="submit" disabled={busy} className={`${buttonClass} min-h-[44px]`}>Add to the pantry</button>
      </div>
    </form>
  );
}
