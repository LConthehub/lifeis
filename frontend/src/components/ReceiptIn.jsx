import { useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Modal, { buttonClass, quietButtonClass, cardClass, inputClass, errorMessage } from './ui';
import PlacePicker, { lately, remember } from './PlacePicker';
import { plural, t } from '../lang.js';

const labelOf = (places, id) => places.find((p) => p.id === id)?.path ?? '';

/**
 * Putting in from a store receipt. The receipt is read on this device (the same reader Groceries uses) and its lines come up
 * to check. Each line goes to a place, to no place, or is skipped. Food goes in the pantry and things that are not food (soap,
 * batteries) are kept as household supplies, so they can be counted and run out too. A line starts where that food or thing was
 * kept last time; food already put away from the grocery list or a recent trip starts skipped; a line that can't be read is
 * shown to be fixed or skipped. Tap lines, then send them all to one place together. Nothing is saved until "Put these in".
 */
export default function ReceiptIn({ here, hereName, herePath, spots, places, onPlaces, onClose, onDone, reload }) {
  const [step, setStep] = useState('start');          // start, reading, review, saving
  const [words, setWords] = useState('');
  const [pasting, setPasting] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState(null);
  const file = useRef(null);

  const look = async (text) => {
    setError('');
    const { data } = await axios.post('/api/shopping/receipt', { text, from: null });
    const items = data.receipt.items;
    if (items.length === 0) { setError(t("Couldn't find any lines on that. A sharper photo, straight on and in good light, reads best. You can also paste the words.")); setStep('start'); return; }
    const { data: seen } = await axios.post('/api/kitchen/pantry/receipt-look', { lines: items.map((it) => ({ text: it.text, quantity: it.quantity ?? null })) });
    setRows(seen.lines.map((l) => ({
      ...l, selected: false,
      dest: l.already || l.kind === 'unreadable' ? { type: 'skip', why: l.already ? t('Already put away') : t("Couldn't read this line") }
        : l.place_id !== null && places.some((p) => p.id === l.place_id) ? { type: 'place', id: l.place_id }
          // Not kept anywhere yet: cold food scanned from a fridge or freezer starts there.
          : l.cold === 'fridge' && /fridge|refrigerator/i.test(herePath) || l.cold === 'freezer' && /freezer/i.test(herePath) ? { type: 'place', id: here } : { type: 'none' },
    })));
    setStep('review');
  };
  const fromPhoto = async (e) => {
    const picture = e.target.files?.[0];
    e.target.value = '';
    if (!picture) return;
    setStep('reading'); setError('');
    try {
      setProgress(t('Getting the reader ready…'));
      const { readPhotos } = await import('./readPhoto');
      const text = await readPhotos([picture], setProgress);
      if (!text.trim()) { setError(t('No words could be read from that. A sharper photo, straight on and in good light, reads best.')); setStep('start'); return; }
      await look(text);
    } catch (err) { setError(err?.response ? errorMessage(err, t("Couldn't use that receipt")) : t("The photo couldn't be read on this device.")); setStep('start'); }
  };
  const fromWords = async (e) => {
    e.preventDefault();
    if (!words.trim()) return;
    setStep('reading'); setProgress('');
    try { await look(words); } catch (err) { setError(errorMessage(err, t("Couldn't use that receipt"))); setStep('start'); }
  };

  const change = (index, patch) => setRows((all) => all.map((r) => (r.index === index ? { ...r, ...patch } : r)));
  const send = (dest) => { if (dest.type === 'place') remember(dest.id); setRows((all) => all.map((r) => (r.selected ? { ...r, dest, selected: false } : r))); setChoosing(false); setPicked(null); };
  const selected = rows.filter((r) => r.selected);
  // This place's shelves, then the places used lately (read fresh each time, so one just used shows).
  const shelves = useMemo(() => {
    const seen = new Set([here, ...spots.map((s) => s.id)]);
    const own = spots.filter((s) => s.id !== here);
    const recent = lately().filter((id) => !seen.has(id) && places.some((p) => p.id === id)).map((id) => ({ id, label: labelOf(places, id) }));
    return [...own, ...recent];
  }, [spots, places, here, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const going = rows.filter((r) => r.dest.type !== 'skip');
  const destWords = (r) => (r.dest.type === 'place' ? labelOf(places, r.dest.id) : r.dest.type === 'none' ? (r.kind === 'not_food' ? t('Supplies') : t('Pantry')) : t('Skipped: {why}', { why: r.dest.why || t('left out') }));

  const save = async () => {
    setStep('saving'); setError('');
    const made = []; const failed = [];
    for (const r of going) {
      const place = r.dest.type === 'place' ? r.dest.id : null;
      try {
        if (r.kind === 'not_food') {
          const { data } = await axios.post('/api/things/items/stock', { name: r.name, quantity: r.quantity, place_id: place });
          made.push({ thing: data.added, name: r.name, place, quantity: data.item.quantity });
        } else {
          const { data } = await axios.post('/api/kitchen/pantry/put-in', { name: r.name, quantity: r.quantity, place_id: place, said: r.said });
          made.push({ food: data.added, name: r.name, place });
        }
      } catch (err) { failed.push(`${r.name}: ${errorMessage(err, t("couldn't go in"))}`); }
    }
    reload();
    onDone({ made, failed, skipped: rows.length - going.length, places });
  };

  if (step === 'start' || step === 'reading') {
    return (
      <div className={`${cardClass} space-y-3`} data-receipt-start>
        <p className="text-sm text-gray-700 dark:text-life-100">{t('Take a photo of the receipt. It is read on this device, and the photo goes nowhere.')}</p>
        <input ref={file} type="file" accept="image/*" capture="environment" onChange={fromPhoto} className="hidden" aria-label={t('Receipt photo')} />
        <button type="button" disabled={step === 'reading'} onClick={() => file.current?.click()} className={`${buttonClass} min-h-[52px] w-full`}>{step === 'reading' ? (progress || t('Reading…')) : t('Take or choose a photo')}</button>
        {!pasting ? <button type="button" onClick={() => setPasting(true)} className="min-h-[44px] text-sm font-semibold text-life-700 dark:text-life-100">{t('Paste the receipt words instead')}</button> : (
          <form onSubmit={fromWords} className="space-y-2">
            <textarea value={words} onChange={(e) => setWords(e.target.value)} rows={6} aria-label={t('The receipt words')} className={`${inputClass} min-h-[44px]`} />
            <button type="submit" disabled={!words.trim() || step === 'reading'} className={`${quietButtonClass} min-h-[44px]`}>{t('Read it')}</button>
          </form>
        )}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button type="button" onClick={onClose} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
      </div>
    );
  }

  return (
    <section className="space-y-3" data-receipt-review>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Check each line. Tap lines, then choose where they go. A line with no place still goes in your pantry or supplies.')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setRows((all) => all.map((r) => (r.dest.type === 'skip' ? r : { ...r, dest: { type: 'place', id: here } })))} className={`${quietButtonClass} min-h-[44px]`}>{t('Everything goes in {place}', { place: hereName })}</button>
        <button type="button" onClick={() => setRows((all) => { const every = all.every((r) => r.selected); return all.map((r) => ({ ...r, selected: !every })); })} className={`${quietButtonClass} min-h-[44px]`}>{t('Select all')}</button>
      </div>
      <ul className="divide-y divide-life-100 dark:divide-life-700">
        {rows.map((r) => (
          <li key={r.index} className="flex items-start gap-1" data-receipt-line>
            <label className="flex h-[56px] w-11 shrink-0 cursor-pointer items-center justify-center">
              <input type="checkbox" checked={r.selected} onChange={(e) => change(r.index, { selected: e.target.checked })} className="h-5 w-5 accent-life-600" aria-label={t('Choose {name}', { name: r.name })} />
            </label>
            <div className="min-w-0 flex-1 py-2">
              {editing === r.index || r.kind === 'unreadable' && r.dest.type === 'skip' ? (
                <input value={r.name} onChange={(e) => change(r.index, { name: e.target.value })} onBlur={() => { setEditing(null); if (r.kind === 'unreadable' && r.name.replace(/[^A-Za-z]/g, '').length >= 3) change(r.index, { kind: 'food', dest: { type: 'none' } }); }}
                  aria-label={t('Name of line {n}', { n: r.index + 1 })} className={`${inputClass} min-h-[44px]`} />
              ) : (
                <button type="button" onClick={() => setEditing(r.index)} className="block min-h-[28px] w-full text-left text-life-800 dark:text-life-50">
                  {r.name}{r.quantity ? ` × ${r.quantity}` : ''}
                </button>
              )}
              <span className="block text-xs text-gray-500 dark:text-life-300">{r.kind === 'not_food' ? `${t('Supply')} · ` : ''}{destWords(r)}</span>
            </div>
          </li>
        ))}
      </ul>
      {selected.length > 0 && (
        <div className="sticky bottom-16 space-y-2 rounded-xl bg-life-100 p-3 dark:bg-life-700" role="group" aria-label={t('Where the chosen lines go')}>
          <p className="text-sm font-semibold text-life-800 dark:text-life-50">{plural(selected.length, '{n} line chosen', '{n} lines chosen')}</p>
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Shelves')}>
            <button type="button" onClick={() => send({ type: 'place', id: here })} className={`${buttonClass} min-h-[44px] shrink-0 whitespace-nowrap`}>{t('In {place}', { place: hereName })}</button>
            {shelves.map((s) => <button key={s.id} type="button" onClick={() => send({ type: 'place', id: s.id })} className={`${quietButtonClass} min-h-[44px] shrink-0 whitespace-nowrap`}>{s.label}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setChoosing(true)} className={`${quietButtonClass} min-h-[44px]`}>{t('Another place…')}</button>
            <button type="button" onClick={() => send({ type: 'none' })} className={`${quietButtonClass} min-h-[44px]`}>{t('Pantry or supplies')}</button>
            <button type="button" onClick={() => send({ type: 'skip', why: t('left out') })} className={`${quietButtonClass} min-h-[44px]`}>{t('Skip')}</button>
          </div>
        </div>
      )}
      {choosing && (
        <Modal title={t('Where do these go?')} onClose={() => setChoosing(false)}>
          <div className="space-y-3">
            <PlacePicker value={picked} places={places} onPlaces={onPlaces} onChange={(id) => setPicked(typeof id === 'number' ? id : null)} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setChoosing(false)} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
              <button type="button" disabled={picked === null} onClick={() => send({ type: 'place', id: picked })} className={`${buttonClass} min-h-[44px]`}>{t('Send them here')}</button>
            </div>
          </div>
        </Modal>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
        <button type="button" disabled={step === 'saving' || going.length === 0} onClick={save} className={`${buttonClass} min-h-[52px]`}>{step === 'saving' ? t('Putting them in…') : plural(going.length, 'Put {n} line in', 'Put {n} lines in')}</button>
      </div>
    </section>
  );
}

/** Take a receipt back: food comes off by what went in, supplies made new are removed (to the trash), supplies added to are set back. */
export async function undoReceipt(made) {
  const trouble = [];
  for (const m of [...made].reverse()) {
    try {
      if (m.food) await axios.post('/api/kitchen/pantry/scan/undo', m.food);
      else if (m.thing.was_new) await axios.delete(`/api/things/items/${m.thing.item_id}`);
      else if (m.thing.quantity !== null) await axios.post(`/api/things/items/${m.thing.item_id}/amount`, { quantity: Math.max(0, (m.quantity ?? 0) - m.thing.quantity) });
    } catch { trouble.push(m.name); }
  }
  return trouble;
}
