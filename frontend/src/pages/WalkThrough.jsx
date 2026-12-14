import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import Picture from '../components/Picture';
import { shrink } from '../components/shrink';
import { buttonClass, cardClass, errorMessage, quietButtonClass } from '../components/ui';
import { plural, t } from '../lang.js';

const FIELD = 'min-h-11 w-full rounded-lg border border-life-200 bg-card px-3 py-2 text-base text-gray-800 focus:border-life-500 focus:outline-none focus:ring-2 focus:ring-life-200 dark:border-life-700 dark:bg-life-800 dark:text-life-50';
const dollars = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));
/** Dollars as typed ("1,200", "$50.5") to whole cents; null when empty, NaN when it is not an amount. */
const centsOf = (text) => {
  const t = String(text).replace(/[$,\s]/g, '');
  if (t === '') return null;
  return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
};
const hasValue = (t) => t.records.value_cents !== null || t.records.price_cents !== null;
const isDone = (t) => t.photo && hasValue(t);

/**
 * Walking through one room with a phone in hand: what is kept there (and on its shelves), what each thing still
 * lacks (a photo, a value, a serial number), and a way to put each right on the spot. Everything is kept as soon
 * as it is typed or taken: there is no Save at the end.
 */
export default function WalkThrough() {
  const placeId = Number(useParams().id);
  const [places, setPlaces] = useState(null);
  const [things, setThings] = useState(null);
  const [rooms, setRooms] = useState([]);

  const loadRooms = useCallback(() => axios.get('/api/things/report').then(({ data }) => setRooms(data.choices)).catch(() => {}), []);
  useEffect(() => {
    setThings(null);
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => setPlaces([]));
    axios.get('/api/things/items', { params: { place_id: placeId } }).then(({ data }) => setThings(data)).catch(() => setThings(false));
    loadRooms();
  }, [placeId, loadRooms]);

  const replace = (made) => setThings((list) => list.map((t) => (t.id === made.id ? made : t)));
  const total = things ? things.length : 0;
  const done = things ? things.filter(isDone).length : 0;
  const complete = total > 0 && done === total;
  useEffect(() => { if (complete) loadRooms(); }, [complete, loadRooms]);

  if (!places || things === null) return null;
  const place = places.find((p) => p.id === placeId);
  if (!place) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That place isn't here anymore. It may have been deleted.")} <Link to="/things/places" className="underline">{t('All places')}</Link></p>;
  if (things === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("The things here couldn't be listed just now.")}</p>;

  // The next room that still needs something: not this one (nor the room this shelf is in), the one lacking most first.
  let top = place;
  for (let steps = 0; top.parent_id !== null && steps < 12; steps += 1) top = places.find((p) => p.id === top.parent_id) ?? top;
  const next = rooms.filter((r) => r.id !== 0 && r.id !== top.id && r.id !== placeId && r.incomplete > 0).sort((a, b) => b.incomplete - a.incomplete || a.name.localeCompare(b.name))[0];

  return (
    <div className="space-y-4">
      <Link to={`/things/places/${placeId}`} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {place.name}</Link>
      <div>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Walk through {name}', { name: place.name })}</h1>
        {place.path !== place.name && <p className="text-xs text-gray-500 dark:text-life-300">{place.path}</p>}
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
          {t('Go thing by thing: take its photo, type what it is worth and its serial number. Each is kept the moment you are done with it. Nothing leaves this Life Is.')}
        </p>
      </div>

      <section className={`${cardClass} space-y-2`} aria-label={t('How far along this room is')}>
        <p className="text-sm font-medium text-gray-800 dark:text-life-50" role="status" data-progress>
          {total === 0 ? t('Nothing is kept in this room yet.') : plural(total, '{done} of {n} thing in this room has a photo and a value.', '{done} of {n} things in this room have a photo and a value.', { done })}
        </p>
        {total > 0 && <div className="h-2 overflow-hidden rounded-full bg-life-100 dark:bg-life-700" aria-hidden="true"><div className="h-full bg-life-600" style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>}
        {complete && (
          <div className="space-y-2" data-complete>
            <p className="text-sm font-medium text-life-700 dark:text-life-200">{t('This room is done: every thing has a photo and a value.')}</p>
            {next
              ? <Link to={`/things/places/${next.id}/walk`} className={`${buttonClass} inline-flex min-h-11 items-center`}>{t('Next: {name} ({n} to go)', { name: next.name, n: next.incomplete })}</Link>
              : <p className="text-sm text-gray-700 dark:text-life-100">{t('Every room is done.')} <Link to="/things/report" className="underline">{t('See the home inventory')}</Link></p>}
          </div>
        )}
        <Link to={`/things/places/${placeId}/fill`} className={`${quietButtonClass} inline-flex min-h-11 items-center`}><Icon of="scan" /> {t('Add something else in this room')}</Link>
      </section>

      {total > 0 && (
        <ul className="space-y-3" aria-label={t('Things to check')}>
          {things.map((t) => <Thing key={t.id} thing={t} place={place} onChange={replace} />)}
        </ul>
      )}
    </div>
  );
}

/** One thing: what it lacks, and the three ways to put that right. */
function Thing({ thing, place, onChange }) {
  const [worth, setWorth] = useState(dollars(thing.records.value_cents));
  const [serial, setSerial] = useState(thing.records.serial ?? '');
  const [note, setNote] = useState({ text: '', bad: false });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const picker = useRef(null);
  const latest = useRef(thing);
  latest.current = thing;

  const kept = (made, text) => { latest.current = made; onChange(made); setNote({ text, bad: false }); };
  const failed = (err, said) => setNote({ text: `${said} ${errorMessage(err, t('Try again in a moment.'))}`, bad: true });

  /** Keep one of its records, with everything else about it as it is. */
  const keepRecord = async (records, text) => {
    const cur = latest.current;
    const { data } = await axios.put(`/api/things/items/${cur.id}`, { name: cur.name, quantity: cur.quantity, unit: cur.unit, place_id: cur.place_id, low_at: cur.low_at, note: cur.note, values: cur.values, records });
    kept(data, text);
  };
  const saveWorth = async () => {
    const cents = centsOf(worth);
    if (Number.isNaN(cents)) { setNote({ text: t('An amount is a number, like 79.99.'), bad: true }); return; }
    if (cents === latest.current.records.value_cents) return;
    try { await keepRecord({ value_cents: cents }, t('Worth saved.')); setWorth(dollars(cents)); } catch (err) { failed(err, t("The worth didn't save.")); }
  };
  const saveSerial = async () => {
    const text = serial.trim() || null;
    if (text === latest.current.records.serial) return;
    try { await keepRecord({ serial: text }, t('Serial number saved.')); setSerial(text ?? ''); } catch (err) { failed(err, t("The serial number didn't save.")); }
  };
  const photo = async (file) => {
    if (!file) return;
    setBusy(true); setNote({ text: '', bad: false });
    try {
      const { data } = await axios.put(`/api/things/items/${thing.id}/photo`, { data: await shrink(file) });
      setVersion((v) => v + 1);
      kept(data, t('Photo saved.'));
    } catch (err) { failed(err, t("The photo didn't save.")); }
    setBusy(false);
    if (picker.current) picker.current.value = '';
  };

  const missing = [!thing.photo && t('No photo'), !hasValue(thing) && t('No value'), !thing.records.serial && t('No serial number')].filter(Boolean);
  const where = thing.place && thing.place !== place.path ? thing.place.slice(place.path.length + 3) : null;
  const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } };

  return (
    <li className={`${cardClass} space-y-2`} data-thing={thing.name} data-done={isDone(thing)}>
      <div className="flex items-start gap-3">
        {thing.photo && <Picture key={version} src={`/api/things/items/${thing.id}/photo?v=${version}`} alt={t('Photo of {name}', { name: thing.name })} className="h-14 w-14 shrink-0 rounded-lg object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium text-gray-800 dark:text-life-50"><Link to={`/things/${thing.id}`} className="hover:underline">{thing.name}</Link></p>
          {where && <p className="text-xs text-gray-500 dark:text-life-300">{where}</p>}
          <p className={`text-xs ${missing.length ? 'text-honey-700' : 'text-life-700 dark:text-life-200'}`} data-missing>{missing.length ? missing.join(' · ') : t('Nothing missing')}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <input ref={picker} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t('Photo file for {name}', { name: thing.name })} onChange={(e) => photo(e.target.files?.[0])} />
          <button type="button" disabled={busy} onClick={() => picker.current?.click()} aria-label={thing.photo ? t('Take a new photo of {name}', { name: thing.name }) : t('Take or choose a photo of {name}', { name: thing.name })} className={`${quietButtonClass} min-h-11 w-full`}>
            {busy ? t('Keeping it…') : <><Icon of="scan" /> {thing.photo ? t('New photo') : t('Take a photo')}</>}
          </button>
        </div>
        <label className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Worth now ($)')}
          <input inputMode="decimal" value={worth} onChange={(e) => setWorth(e.target.value)} onBlur={saveWorth} onKeyDown={enter} aria-label={t('What {name} is worth now, in dollars', { name: thing.name })}
            placeholder={thing.records.price_cents !== null ? t('cost {amount}', { amount: dollars(thing.records.price_cents) }) : '0.00'} className={FIELD} />
        </label>
        <label className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Serial number')}
          <input value={serial} onChange={(e) => setSerial(e.target.value)} onBlur={saveSerial} onKeyDown={enter} aria-label={t('The serial number of {name}', { name: thing.name })}
            autoCapitalize="characters" autoCorrect="off" spellCheck="false" className={`${FIELD} font-mono`} />
        </label>
      </div>
      {note.text && <p className={`text-sm ${note.bad ? 'text-red-600' : 'text-life-700 dark:text-life-200'}`} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </li>
  );
}
