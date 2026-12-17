import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import AiBadge from './AiBadge';
import { visibleAi } from './useAi';
import { rich } from './Rich';
import { plural, t } from '../lang.js';

const TYPES = [['book', 'Book'], ['film', 'Film'], ['show', 'Show'], ['music', 'Music'], ['game', 'Game'], ['other', 'Other']];
const quiet = 'text-xs text-gray-500 dark:text-life-300';
const FORMATS = { film: ['VHS', 'DVD', 'Blu-ray', '4K UHD', 'LaserDisc', 'Betamax', 'Digital'], show: ['VHS', 'DVD', 'Blu-ray', '4K UHD', 'Digital'], music: ['Vinyl', 'CD', 'Cassette', '8-track', 'MiniDisc', 'Digital'], book: ['Hardcover', 'Paperback', 'eBook', 'Audiobook', 'Book on CD', 'Book on tape'], game: ['Cartridge', 'Disc', 'Digital', 'Board game'], other: [] };
const commonest = (list) => { const n = new Map(); for (const x of list) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };

/** Lines of text read off a photo, as candidate titles: short enough to be a title, with letters in them. */
const candidates = (text) => text.split(/\n+/).map((l) => l.replace(/[|_\\]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => /\p{L}{3}/u.test(l) && l.length >= 3 && l.length <= 80).map((title) => ({ title }));

/**
 * Take a photo of a shelf and read the spines, in the order a person reads the shelf (columns top to bottom). Nothing is saved until Save. The photo goes only to the
 * model the person chose in Settings (the page says so first); the Collection is matched here, never sent. With no model,
 * the words can be read on this device instead. Adults only, like the rest of Shelves.
 */
export default function SpineReader({ spot, onSaved, onClose }) {
  const [helper, setHelper] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);   // { rows: [{ n, title, creator, format, column, status, pick, type, newFormat }], copies, note }
  const [showMatched, setShowMatched] = useState(false);
  useEffect(() => { axios.get('/api/assistant').then(({ data }) => setHelper(visibleAi(data))).catch(() => setHelper({})); }, []);

  const withModel = helper?.enabled && helper.source === 'address' && (helper.local || helper.cloud_ok);
  const host = (() => { try { return new URL(helper.url).hostname; } catch { return t('the address you set'); } })();

  const match = async (spines, note = null) => {
    const { data } = await axios.post(`/api/media/shelves/${spot.place_id}/spines/match`, { spines });
    setShowMatched(false);
    setReview({
      copies: data.copies, note,
      rows: data.spines.map((s, n) => ({ n: n + 1, title: s.title, creator: s.creator, format: s.format, column: s.column, status: s.status, blank: !s.title, lying: s.lying, pick: s.status === 'check' ? '' : s.copy_id ? `copy:${s.copy_id}` : 'new', type: s.type, newFormat: s.guess_format })),
    });
  };
  const readWithModel = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setBusy(true); setProgress(t('The model is reading the photo… this can take a minute.'));
    try {
      const { photoForModel } = await import('./readPhoto');
      const { data } = await axios.post('/api/assistant/read-spines', await photoForModel(file));
      await match(data.spines, data.note);
    } catch (err) {
      setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
    }
    setBusy(false); setProgress('');
  };
  const readHere = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setBusy(true); setProgress(t('Getting ready…'));
    try {
      const { readPhotos } = await import('./readPhoto');
      const found = candidates(await readPhotos([file], setProgress));
      if (found.length === 0) setError(t('No titles could be read on this device. Spines are hard to read this way: try a model in Settings, or add titles by hand.'));
      else await match(found);
    } catch (err) {
      setError(err?.response ? errorMessage(err, t("Couldn't match those titles. Try again.")) : t("The photo couldn't be read on this device."));
    }
    setBusy(false); setProgress('');
  };

  const setRow = (n, change) => setReview((r) => ({ ...r, rows: r.rows.map((x) => (x.n === n ? { ...x, ...change } : x)) }));
  // Things lying across the top or flat in front go after the row.
  const kept = review ? [...review.rows.filter((r) => r.pick !== 'skip' && !r.lying), ...review.rows.filter((r) => r.pick !== 'skip' && r.lying)] : [];
  const newRows = review ? review.rows.filter((r) => r.pick === 'new') : [];
  const bulkType = commonest(newRows.map((r) => r.type)) || 'book';
  const bulkFormat = commonest(newRows.map((r) => r.newFormat.trim()));
  const setAllNew = (change) => setReview((r) => ({ ...r, rows: r.rows.map((x) => (x.pick === 'new' ? { ...x, ...change } : x)) }));
  const save = async () => {
    setError('');
    const needChoice = kept.filter((r) => r.pick === '').map((r) => r.n);
    if (needChoice.length) {
      setShowMatched(false);
      setError(t('Choose what spine {list} is, or choose Leave out.', { list: needChoice.join(', ') }));
      return;
    }
    const needTitle = kept.filter((r) => r.pick === 'new' && !r.title.trim()).map((r) => r.n);
    const needFormat = kept.filter((r) => r.pick === 'new' && r.title.trim() && !r.newFormat.trim()).map((r) => r.n);
    if (needTitle.length || needFormat.length) {
      setError([needTitle.length ? t('Add a title to spine {list}, or choose Leave out.', { list: needTitle.join(', ') }) : '', needFormat.length ? t('Add a format to spine {list}.', { list: needFormat.join(', ') }) : ''].filter(Boolean).join(' '));
      if (needTitle.length || needFormat.length) setShowMatched(false);
      return;
    }
    setBusy(true);
    try {
      const entries = kept.map((r) => (r.pick === 'new' ? { title: r.title.trim(), creator: r.creator || null, type: r.type, format: r.newFormat.trim() } : { copy_id: Number(r.pick.slice(5)) }));
      const { data } = await axios.post(`/api/media/shelves/${spot.place_id}/spines`, { entries });
      onSaved(data);
      onClose();
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save the shelf. Try again.")));
    }
    setBusy(false);
  };
  const columns = review ? new Set(review.rows.map((r) => r.column).filter(Boolean)).size : 0;
  const inRow = review ? review.rows.filter((r) => !r.lying) : [];
  const lying = review ? review.rows.filter((r) => r.lying) : [];
  const check = inRow.filter((r) => r.status === 'check');
  const matched = inRow.filter((r) => r.status === 'match');
  const fresh = inRow.filter((r) => r.status === 'new');

  const rowView = (r, last) => { const open = r.status === 'check' || r.edit; return (
    <li key={r.n} className="min-w-0 space-y-1 border-t border-life-100 pt-2 first:border-t-0 first:pt-0 dark:border-life-700" data-spine={r.n - 1}>
      {columns > 1 && r.column && !r.lying && (!last || last.column !== r.column) && <p className="text-xs font-semibold text-life-700 dark:text-life-200" data-spine-column>{t('Column {n}', { n: r.column })}</p>}
      <p className="break-words text-sm font-medium text-life-800 dark:text-life-50">
        {r.n}. {r.title
          ? <>{r.title}{r.creator ? <span className="font-normal text-gray-500 dark:text-life-300"> {t('by {creator}', { creator: r.creator })}</span> : null}</>
          : r.creator
            ? <>{r.creator} <span className="font-normal text-gray-500 dark:text-life-300">{t('(no title on the spine)')}</span></>
            : <span className="font-normal text-gray-500 dark:text-life-300">{t('No title read')}</span>}
      </p>
      {!open && (
        <div className="flex items-center gap-2">
          <p className={`${quiet} min-w-0 flex-1 break-words`}>{r.pick === 'skip' ? t('Left out') : r.pick === 'new' ? (r.newFormat ? t('New: {type}, {format}', { type: t(TYPES.find(([k]) => k === r.type)?.[1] || r.type), format: r.newFormat }) : t('New: {type}', { type: t(TYPES.find(([k]) => k === r.type)?.[1] || r.type) })) : t('Matches {title}', { title: review.copies.find((c) => `copy:${c.copy_id}` === r.pick)?.title || t('a copy') })}</p>
          <button type="button" onClick={() => setRow(r.n, { edit: true })} className={quietButtonClass} aria-label={t('Change spine {n}', { n: r.n })}>{t('Change')}</button>
        </div>
      )}
      {open && <select value={r.pick} onChange={(e) => setRow(r.n, { pick: e.target.value })} aria-label={t('What spine {n}, {name}, is', { n: r.n, name: r.title || r.creator })} className={`${inputClass} min-h-[44px]`}>
        {r.pick === '' && <option value="" disabled>{t('Choose one')}</option>}
        <option value="new">{t('Add as new')}</option>
        <option value="skip">{t('Leave out')}</option>
        {review.copies.map((c) => <option key={c.copy_id} value={`copy:${c.copy_id}`}>{c.title} ({c.format}){c.place ? ` · ${c.place}` : ` · ${t('no spot')}`}</option>)}
      </select>}
      {(open || r.blank) && r.pick === 'new' && (
        <div className="space-y-2">
          {r.blank && <input value={r.title} onChange={(e) => setRow(r.n, { title: e.target.value })} placeholder={t('Add a title')} aria-label={t('Title for spine {n}, {creator}', { n: r.n, creator: r.creator || '' })} className={`${inputClass} min-h-[44px]`} data-spine-title />}
          <div className="flex flex-wrap gap-2">
            <select value={r.type} onChange={(e) => setRow(r.n, { type: e.target.value })} aria-label={t('Type of spine {n}', { n: r.n })} className={`${inputClass} min-h-[44px] w-auto flex-1`}>
              {TYPES.map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
            </select>
            <input value={r.newFormat} onChange={(e) => setRow(r.n, { newFormat: e.target.value })} placeholder={t('Format')} aria-label={t('Format of spine {n}', { n: r.n })} list={`spine-formats-${r.type}`} className={`${inputClass} min-h-[44px] w-auto min-w-0 flex-1`} />
          </div>
        </div>
      )}
    </li>
  ); };
  const group = (rows) => <ol className="space-y-3" data-spine-rows>{rows.map((r, i) => rowView(r, rows[i - 1]))}</ol>;

  return (
    <Modal title={t('Read the spines on {path}', { path: spot.path })} onClose={onClose}>
      <div className="space-y-3" data-spine-reader>
        {!helper && <p className={quiet}>{t('One moment…')}</p>}

        {helper && !review && (
          <>
            {withModel ? (
              <div className="space-y-2 rounded-lg bg-life-50 p-3 dark:bg-life-700">
                <p className="text-sm text-gray-700 dark:text-life-100" data-spine-sends>
                  {helper.local
                    ? t('The photo alone goes to {model} at {host}, on your own computer or network. None of your records go with it, and it is not kept. Nothing is saved until you tap Save.', { model: helper.photo_model || helper.model || t('your model'), host })
                    : t('The photo alone goes to {model} at {host}, a cloud AI. None of your records go with it, and it is not kept. Nothing is saved until you tap Save.', { model: helper.photo_model || helper.model || t('your model'), host })}
                </p>
                <label className={`${quietButtonClass} cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                  {t('Choose or take a photo')} <AiBadge className="ml-1" />
                  <input type="file" accept="image/*" capture="environment" onChange={readWithModel} disabled={busy} className="sr-only" aria-label={t('Choose or take a photo of the shelf')} data-spine-photo />
                </label>
              </div>
            ) : helper.hidden ? null : (
              <p className="text-sm text-gray-700 dark:text-life-100" data-spine-setup>{rich(t('To read spines with a model, turn on the assistant in {settings} with a model that can look at pictures.'), { settings: <Link to="/settings#assistant" className="underline">{t('Settings')}</Link> })}</p>
            )}
            <div className="space-y-1">
              <label className={`${quietButtonClass} cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                {t('Read on this device')}
                <input type="file" accept="image/*" onChange={readHere} disabled={busy} className="sr-only" aria-label={t('Choose a photo of the shelf to read on this device')} data-spine-device />
              </label>
              <p className={quiet}>{t('The photo stays on this device. It works best on spines that face front and are easy to read.')}</p>
            </div>
          </>
        )}

        {progress && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
        {error && !review && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

        {review && (
          <>
            <p className="text-sm text-gray-700 dark:text-life-100">{plural(review.rows.length, '{n} spine', '{n} spines')}, {t('in the order read')}{columns > 1 ? `, ${t('in {n} columns', { n: columns })}` : ''}. {t('Nothing is saved yet.')}</p>
            {review.note && <p className="text-sm text-gray-700 dark:text-life-100" role="status" data-spine-note>{review.note}</p>}
            {Object.entries(FORMATS).map(([k, list]) => <datalist key={k} id={`spine-formats-${k}`}>{list.map((f) => <option key={f} value={f} />)}</datalist>)}

            {newRows.length > 0 && (
              <div className="space-y-1 rounded-lg bg-life-50 p-3 dark:bg-life-700" data-spine-bulk>
                <p className="text-sm font-medium text-life-800 dark:text-life-50">{t('New ones are:')}</p>
                <div className="flex flex-wrap gap-2">
                  <select value={bulkType} onChange={(e) => setAllNew({ type: e.target.value })} aria-label={t('Type of all the new ones')} className={`${inputClass} min-h-[44px] w-auto flex-1`}>
                    {TYPES.map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
                  </select>
                  <input value={bulkFormat} onChange={(e) => setAllNew({ newFormat: e.target.value })} placeholder={t('Format')} aria-label={t('Format of all the new ones')} list={`spine-formats-${bulkType}`} className={`${inputClass} min-h-[44px] w-auto min-w-0 flex-1`} />
                </div>
                <p className={quiet}>{t('This fills every new row. You can still change one.')}</p>
              </div>
            )}

            {check.length > 0 && (
              <section className="space-y-2" data-spine-group="check">
                <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Check these ({n})', { n: check.length })}</h3>
                <p className={quiet}>{t('No match, a weak match, or no title.')}</p>
                {group(check)}
              </section>
            )}
            {matched.length > 0 && (
              <section className="space-y-2" data-spine-group="matched">
                <button type="button" onClick={() => setShowMatched(!showMatched)} aria-expanded={showMatched} className={`${quietButtonClass} w-full justify-between text-left`} data-spine-matched-toggle>
                  {t('Matched ({n})', { n: matched.length })} <span aria-hidden="true">{showMatched ? '−' : '+'}</span>
                </button>
                {showMatched && group(matched)}
              </section>
            )}
            {fresh.length > 0 && (
              <section className="space-y-2" data-spine-group="new">
                <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('New ({n})', { n: fresh.length })}</h3>
                {group(fresh)}
              </section>
            )}
            {lying.length > 0 && (
              <section className="space-y-2" data-spine-group="lying">
                <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Lying flat ({n})', { n: lying.length })}</h3>
                <p className={quiet}>{t('Across the top or in front. They go after the row on the shelf.')}</p>
                {group(lying)}
              </section>
            )}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={save} disabled={busy || kept.length === 0} className={buttonClass} data-spine-save>{t('Save on this shelf')}</button>
              <button type="button" onClick={onClose} className={quietButtonClass}>{t('Cancel')}</button>
            </div>
          </>
        )}
        {!review && <button type="button" onClick={onClose} className={quietButtonClass}>{t('Close')}</button>}
      </div>
    </Modal>
  );
}
