import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput } from './ui';
import Icon, { Dots } from './Icon';
import { dateLocale, plural, t } from '../lang.js';
import NoteText from './NoteText';

const NEW = 'new';
const dayText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

/** True for a thing marked to donate that has not been dropped off. */
export const waitingToDonate = (item) => Boolean(item.donate && !item.donate.dropped_on && !item.gone);

/** "To donate: Classy Seconds", the small tag shown on a thing in its place. */
export function DonateTag({ item }) {
  if (!waitingToDonate(item)) return null;
  return <span data-donate-tag className="rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100">{t('To donate: {place}', { place: item.donate.place })}</span>;
}

/** Pick a place typed before, or type a new one with a note ("drop-off at back door, closed Sundays"). Marking a thing again changes where it goes. */
export function DonateForm({ item, onDone }) {
  const [places, setPlaces] = useState(null);
  const [pick, setPick] = useState(item.donate && !item.donate.dropped_on ? String(item.donate.place_id) : '');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get('/api/things/donate/places').then(({ data }) => {
      setPlaces(data);
      setPick((now) => now || (data.length ? String(data[0].id) : NEW));
    }).catch(() => { setPlaces([]); setPick(NEW); });
  }, []);
  if (places === null) return null;
  const typing = pick === NEW;
  const chosen = places.find((p) => String(p.id) === pick);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const body = typing ? { place: name, note: note || null } : { place_id: Number(pick) };
      onDone((await axios.put(`/api/things/items/${item.id}/donate`, body)).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't keep that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-donate-form>
      <p className="text-sm text-gray-600 dark:text-life-200">{t('It stays where it is in Things until you drop it off.')}</p>
      {places.length > 0 && (
        <Field label={t('Where it is going')}>
          <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${inputClass} min-h-[44px]`} aria-label={t('Where it is going')}>
            {places.map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
            <option value={NEW}>{t('A new place…')}</option>
          </select>
        </Field>
      )}
      {!typing && chosen?.note && <p className="text-sm text-gray-700 dark:text-life-100" data-place-note><NoteText of={chosen.note} /></p>}
      {typing && (
        <>
          <Field label={t('Name of the place')}><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder={t('Classy Seconds')} className={`${inputClass} min-h-[44px]`} /></Field>
          <Field label={t('A note (if you want one)')}><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t('Drop-off at the back door, closed Sundays')} className={`${inputClass} min-h-[44px]`} /></Field>
        </>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{waitingToDonate(item) ? t('Change place') : t('Mark to donate')}</button></div>
    </form>
  );
}

/** "Dropped off": today, or a day picked. It leaves Things and goes on the Donated list. */
export function DropOff({ item, onDone, onError }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(toDateInput(new Date()));
  const go = async () => {
    try { onDone((await axios.post(`/api/things/items/${item.id}/dropped-off`, { day })).data); setOpen(false); } catch (err) { onError(errorMessage(err, t("Couldn't keep that"))); }
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={quietButtonClass} data-dropped-off>{t('Dropped off')}</button>;
  return (
    <span className="flex flex-wrap items-center gap-2" data-drop-day>
      <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t('Day dropped off')} className={`${inputClass} !w-auto`} />
      <button type="button" onClick={go} disabled={!day} className={buttonClass}>{t('Done')}</button>
      <button type="button" onClick={() => setOpen(false)} className={quietButtonClass}>{t('Cancel')}</button>
    </span>
  );
}

/** A place's name and note, to change. A place nothing was marked for or dropped at can be removed. */
function PlaceEditor({ place, onDone, onClose }) {
  const [name, setName] = useState(place.name);
  const [note, setNote] = useState(place.note ?? '');
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    try { await axios.put(`/api/things/donate/places/${place.id}`, { name, note: note || null }); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't keep that"))); }
  };
  const remove = async () => {
    try { await axios.delete(`/api/things/donate/places/${place.id}`); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't take that off"))); }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <Field label={t('Name of the place')}><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={`${inputClass} min-h-[44px]`} /></Field>
      <Field label={t('A note (if you want one)')}><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t('Drop-off at the back door, closed Sundays')} className={`${inputClass} min-h-[44px]`} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {place.waiting === 0 && place.donated === 0 && <button type="button" onClick={remove} className={quietButtonClass}>{t('Take this place off')}</button>}
        <button type="button" onClick={onClose} className={quietButtonClass}>{t('Cancel')}</button>
        <button type="submit" className={buttonClass}>{t('Keep it')}</button>
      </div>
    </form>
  );
}

/** Everything marked to donate, by place, so you can bring a place's things when you are near it. */
export function DonatePile({ onChanged }) {
  const [pile, setPile] = useState(null);
  const [error, setError] = useState('');
  const [changing, setChanging] = useState(null);   // a thing whose place is being changed
  const [editing, setEditing] = useState(null);     // a place being edited
  const load = useCallback(() => { axios.get('/api/things/donate').then(({ data }) => setPile(data)).catch(() => setPile({ places: [], groups: [] })); }, []);
  useEffect(() => { load(); }, [load]);
  if (!pile) return null;
  const changed = () => { setChanging(null); setEditing(null); setError(''); load(); onChanged?.(); };
  const waitingIds = new Set(pile.groups.map((g) => g.place.id));
  const quiet = pile.places.filter((p) => !waitingIds.has(p.id));
  const placeHead = (place) => (
    <div className="mb-1 flex items-start gap-2">
      <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50"><Icon of="gift" /> {place.name} <span className="whitespace-nowrap text-sm font-normal text-gray-500 dark:text-life-300">{plural(place.waiting, '{n} thing', '{n} things')}</span></h2>
      <button type="button" onClick={() => setEditing(place)} className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">{t('Edit place')}</button>
    </div>
  );
  return (
    <div className="space-y-3" data-donate-pile>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Things you plan to give away, by place. They stay in Things until you drop them off.')}</p>
      <HowThisWorks>
        <p>{t('Open a thing and choose Donate. Pick a place or type a new one, with a note if you want one.')}</p>
        <p>{t('"Dropped off" takes it out of Things and puts it on your Donated list, with the place and the day. Nothing is looked up or sent anywhere.')}</p>
      </HowThisWorks>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {pile.groups.length === 0 && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Nothing is marked to donate. Open a thing and choose Donate.')}</div>}
      {pile.groups.map(({ place, items }) => (
        <section key={place.id} className={cardClass} aria-label={t('To donate: {place}', { place: place.name })} data-donate-place>
          {placeHead(place)}
          {place.note && <p className="mb-1 text-sm text-gray-700 dark:text-life-100" data-place-note><NoteText of={place.note} /></p>}
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {items.map((item) => (
              <li key={item.id} className="space-y-1 py-2">
                <Link to={`/things/${item.id}`} className="block min-h-[44px] text-sm text-gray-800 hover:underline dark:text-life-50">
                  <span className="block">{item.name}</span>
                  {item.place && <span className="block text-xs text-gray-500 dark:text-life-300"><Dots parts={[<><Icon of="place" /> {item.place}</>]} /></span>}
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <DropOff item={item} onDone={changed} onError={setError} />
                  <button type="button" onClick={() => setChanging(item)} className={quietButtonClass}>{t('Change place')}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {quiet.length > 0 && (
        <section className={cardClass} aria-label={t('Other places')}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Other places')}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {quiet.map((p) => (
              <li key={p.id} className="flex items-start gap-2 py-1">
                <span className="mr-auto text-sm text-gray-800 dark:text-life-50">{p.name}{p.note && <span className="block text-xs text-gray-500 dark:text-life-300"><NoteText of={p.note} /></span>}</span>
                <button type="button" onClick={() => setEditing(p)} className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">{t('Edit place')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {changing && (
        <Modal title={t('Where is {name} going?', { name: changing.name })} onClose={() => setChanging(null)}>
          <DonateForm item={changing} onDone={changed} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing.name} onClose={() => setEditing(null)}>
          <PlaceEditor place={editing} onDone={changed} onClose={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
}

/** What has been dropped off: name, place and day, kept for tax receipts. Undo puts a thing back in Things. */
export function DonatedList({ onChanged }) {
  const [lines, setLines] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get('/api/things/donated').then(({ data }) => setLines(data)).catch(() => setLines([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (!lines) return null;
  const undo = async (line) => {
    setError('');
    try { await axios.delete(`/api/things/items/${line.item_id}/dropped-off`); load(); onChanged?.(); } catch (err) { setError(errorMessage(err, t("Couldn't undo that"))); }
  };
  return (
    <section className={cardClass} aria-label={t('Donated')} data-donated-list>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Donated')} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{lines.length}</span></h2>
      <p className="mb-1 text-xs text-gray-500 dark:text-life-300">{t('Kept with the place and the day, for a tax receipt. Undo puts a thing back in Things.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {lines.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-200">{t('Nothing dropped off yet. When you do, it is listed here.')}</p> : (
        <ul className="divide-y divide-life-50 dark:divide-life-700">
          {lines.map((l) => (
            <li key={l.item_id} className="flex items-start gap-2 py-2">
              <span className="mr-auto text-sm text-gray-800 dark:text-life-50">{l.name}<span className="block text-xs text-gray-500 dark:text-life-300">{l.place} · {dayText(l.on)}</span></span>
              <button type="button" onClick={() => undo(l)} className={quietButtonClass}>{t('Undo')}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
