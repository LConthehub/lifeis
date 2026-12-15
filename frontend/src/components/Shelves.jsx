import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import SpineReader from './SpineReader';
import Modal, { inputClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { plural, t } from '../lang.js';
import { saidFormat } from '../saidThings.js';

const KIND = { film: 'Film', show: 'Show', music: 'Music', book: 'Book', game: 'Game', other: 'Other' };
const quiet = 'text-xs text-gray-500 dark:text-life-300';
const NONE = 'No spot yet';

/** The words in a copy that a search looks in. */
const textOf = (i) => [i.title, i.creator, i.format, i.place, KIND[i.type]].filter(Boolean).join(' ').toLowerCase();

/** Where the room map page lights a spot, for a search or a tap from here. */
export const mapLink = (item) => (item.map ? `/things/places/${item.map.room}/map?spot=${item.map.spot}&find=${encodeURIComponent(item.title)}` : null);

/**
 * The Collection by where each copy is kept: one section for each shelf, bin or bag (in shelf order), the copies with no
 * place under "No spot yet", or one list from A to Z. A search shows which shelf each match is on. Adults only.
 */
export default function Shelves() {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('spots');     // 'spots' or 'az'
  const [q, setQ] = useState('');
  const [reading, setReading] = useState(null);   // the spot whose spines are being read from a photo
  const [adding, setAdding] = useState(null);    // the spot a batch is being put on: { place_id, path }
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => axios.get('/api/media/shelves').then(({ data: d }) => setData(d)).catch((err) => { setData({ items: [], spots: [], none: [] }); setProblem(errorMessage(err, t("Couldn't open the shelves. Try again."))); }), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return null;

  const word = q.trim().toLowerCase();
  const byCopy = new Map(data.items.map((i) => [i.copy_id, i]));
  const hit = (i) => !word || textOf(i).includes(word);
  const sections = data.spots.map((s) => ({ ...s, items: s.copies.map((c) => byCopy.get(c)).filter(Boolean).filter(hit) })).filter((s) => !word || s.items.length > 0);
  const loose = data.none.map((c) => byCopy.get(c)).filter(Boolean).filter(hit);
  const flat = data.items.filter(hit);

  const send = async (path, body) => {
    setBusy(true);
    setProblem('');
    try { const { data: d } = await axios.post(path, body); setData(d); return true; } catch (err) { setProblem(errorMessage(err, t("Couldn't change the shelf. Try again."))); return false; } finally { setBusy(false); }
  };
  const move = (item, way) => send(`/api/media/copies/${item.copy_id}/shelf-move`, { way });

  const row = (item, { first = false, last = false, showPlace = false, canMove = false }) => (
    <li key={item.copy_id} data-copy={item.copy_id} className="flex min-w-0 items-center gap-2 border-t border-life-100 py-1 first:border-t-0 dark:border-life-700">
      <Link to={`/media/${item.media_id}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
        <span className="break-words text-sm font-medium text-life-800 dark:text-life-50">{item.title}{item.year ? <span className="font-normal text-gray-500 dark:text-life-300"> ({item.year})</span> : null}</span>
        <span className={`${quiet} break-words`}>{[t(KIND[item.type] ?? 'Other'), saidFormat(item.format), item.lent_to && t('with {name}', { name: item.lent_to })].filter(Boolean).join(' · ')}</span>
        {showPlace && <span className={`${quiet} break-words`} data-where>{item.place ? t('On {place}', { place: item.place }) : t(NONE)}</span>}
      </Link>
      {showPlace && mapLink(item) && <Link to={mapLink(item)} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-life-700 underline dark:text-life-100">{t('Show on the room map')}</Link>}
      {canMove && (
        <span className="flex flex-none gap-1">
          <button type="button" disabled={busy || first} onClick={() => move(item, 'up')} aria-label={t('Move {title} up', { title: item.title })} className={`${quietButtonClass} min-w-11 !px-2`}>{t('Up')}</button>
          <button type="button" disabled={busy || last} onClick={() => move(item, 'down')} aria-label={t('Move {title} down', { title: item.title })} className={`${quietButtonClass} min-w-11 !px-2`}>{t('Down')}</button>
        </span>
      )}
    </li>
  );

  const toggle = (id, label) => (
    <button type="button" onClick={() => setMode(id)} aria-pressed={mode === id}
      className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-full px-3 text-sm ${mode === id ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
  );

  return (
    <div className="space-y-3" data-shelves>
      <div className="flex gap-2" role="group" aria-label={t('How to list the shelves')}>{toggle('spots', t('By shelf'))}{toggle('az', t('A to Z'))}</div>
      {data.items.length > 0 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find a title, a shelf or a format')} aria-label={t('Find on the shelves')} className={`${inputClass} min-h-[44px]`} />}
      {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      {data.items.length === 0 && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Nothing is on a shelf yet. Open a title, add a copy, and say where it is kept: a room, then a shelf or a bag in it.')}</div>}
      {data.items.length > 0 && word && (mode === 'spots' ? sections.length + (loose.length ? 1 : 0) : flat.length) === 0 && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Nothing matches.')}</div>}

      {mode === 'az' && flat.length > 0 && (
        <section className={cardClass} aria-label={t('All copies, A to Z')}>
          <ul>{flat.map((i) => row(i, { showPlace: true }))}</ul>
        </section>
      )}

      {mode === 'spots' && sections.map((s) => (
        <section key={s.place_id} className={cardClass} aria-label={s.path} data-spot={s.path}>
          <h2 className="break-words text-base font-semibold text-life-800 dark:text-life-50">{s.path}</h2>
          <p className={quiet}>{plural(s.copies.length, '{n} copy', '{n} copies')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setAdding({ place_id: s.place_id, path: s.path })} className={quietButtonClass} data-add-to-shelf>{t('Add to this shelf')}</button>
            <button type="button" onClick={() => setReading({ place_id: s.place_id, path: s.path })} className={quietButtonClass} data-read-spines>{t('Read the spines')}</button>
            {s.map && <Link to={`/things/places/${s.map.room}/map?spot=${s.map.spot}`} className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-life-700 underline dark:text-life-100">{t('Show on the room map')}</Link>}
          </div>
          {s.items.length > 0 && <ul className="mt-1">{s.items.map((i, n) => row(i, { first: n === 0, last: n === s.items.length - 1, canMove: !word && s.items.length > 1 }))}</ul>}
        </section>
      ))}

      {mode === 'spots' && loose.length > 0 && (
        <section className={cardClass} aria-label={t(NONE)} data-spot={NONE}>
          <h2 className="text-base font-semibold text-life-800 dark:text-life-50">{t(NONE)}</h2>
          <p className={quiet}>{t('Open one and choose a place, or use Add to this shelf on a shelf above.')}</p>
          <ul className="mt-1">{loose.map((i) => row(i, {}))}</ul>
        </section>
      )}

      {reading && <SpineReader spot={reading} onSaved={setData} onClose={() => setReading(null)} />}
      {adding && <AddToShelf spot={adding} data={data} busy={busy} onAdd={(copy) => send(`/api/media/shelves/${adding.place_id}/add`, { copy_ids: [copy] })} onClose={() => setAdding(null)} />}
    </div>
  );
}

/** Copies with no place yet, with a box to find them; one tap puts a copy on the shelf and it stays open for the next. */
function AddToShelf({ spot, data, busy, onAdd, onClose }) {
  const [find, setFind] = useState('');
  const byCopy = new Map(data.items.map((i) => [i.copy_id, i]));
  const word = find.trim().toLowerCase();
  const left = data.none.map((c) => byCopy.get(c)).filter(Boolean).filter((i) => !word || textOf(i).includes(word));
  const placed = data.spots.find((s) => s.place_id === spot.place_id)?.copies.length ?? 0;
  return (
    <Modal title={t('Add to {path}', { path: spot.path })} onClose={onClose}>
      <div className="space-y-3">
        <p className={quiet} role="status">{plural(placed, '{n} copy is here now.', '{n} copies are here now.')}</p>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Find a title that has no spot yet')} aria-label={t('Find a title to add')} className={`${inputClass} min-h-[44px]`} autoFocus />
        {left.length === 0 && <p className="text-sm text-gray-500 dark:text-life-200">{data.none.length === 0 ? t('Every copy has a spot.') : t('Nothing matches.')}</p>}
        <ul className="max-h-[55vh] overflow-y-auto">
          {left.slice(0, 60).map((i) => (
            <li key={i.copy_id} className="flex min-w-0 items-center gap-2 border-t border-life-100 py-1 first:border-t-0 dark:border-life-700">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium text-life-800 dark:text-life-50">{i.title}</span>
                <span className={`${quiet} block`}>{[t(KIND[i.type] ?? 'Other'), saidFormat(i.format)].join(' · ')}</span>
              </span>
              <button type="button" disabled={busy} onClick={() => onAdd(i.copy_id)} aria-label={t('Put {title} on this shelf', { title: i.title })} className={`${quietButtonClass} flex-none`}>{t('Put here')}</button>
            </li>
          ))}
        </ul>
        {left.length > 60 && <p className={quiet}>{t('Showing 60 of {n}. Type to narrow it down.', { n: left.length })}</p>}
        <button type="button" onClick={onClose} className={quietButtonClass}>{t('Done')}</button>
      </div>
    </Modal>
  );
}
