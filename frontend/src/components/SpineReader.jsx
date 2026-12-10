import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import AiBadge from './AiBadge';

const TYPES = [['book', 'Book'], ['film', 'Film'], ['show', 'Show'], ['music', 'Music'], ['game', 'Game'], ['other', 'Other']];
const quiet = 'text-xs text-gray-500 dark:text-life-300';

/** Lines of text read off a photo, as candidate titles: short enough to be a title, with letters in them. */
const candidates = (text) => text.split(/\n+/).map((l) => l.replace(/[|_\\]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => /\p{L}{3}/u.test(l) && l.length >= 3 && l.length <= 80).map((title) => ({ title }));

/**
 * Take a photo of a shelf and read the spines, left to right. Nothing is saved until Save. The photo goes only to the
 * model the person chose in Settings (the page says so first); the Collection is matched here, never sent. With no model,
 * the words can be read on this device instead. Adults only, like the rest of Shelves.
 */
export default function SpineReader({ spot, onSaved, onClose }) {
  const [helper, setHelper] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);   // { rows: [{ title, creator, format, pick, type, newFormat }], copies }
  useEffect(() => { axios.get('/api/assistant').then(({ data }) => setHelper(data)).catch(() => setHelper({})); }, []);

  const withModel = helper?.enabled && helper.source === 'address' && (helper.local || helper.cloud_ok);
  const host = (() => { try { return new URL(helper.url).hostname; } catch { return 'the address you set'; } })();

  const match = async (spines) => {
    const { data } = await axios.post(`/api/media/shelves/${spot.place_id}/spines/match`, { spines });
    setReview({
      copies: data.copies,
      rows: data.spines.map((s) => ({ title: s.title, creator: s.creator, format: s.format, pick: s.copy_id ? `copy:${s.copy_id}` : 'new', type: s.type, newFormat: s.guess_format })),
    });
  };
  const readWithModel = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setBusy(true); setProgress('The model is reading the photo… this can take a minute.');
    try {
      const { photoForModel } = await import('./readPhoto');
      const { data } = await axios.post('/api/assistant/read-spines', await photoForModel(file));
      await match(data.spines);
    } catch (err) {
      setError(err?.response ? errorMessage(err, "The model couldn't read that photo.") : "That file couldn't be opened as a photo. Try a JPEG or PNG.");
    }
    setBusy(false); setProgress('');
  };
  const readHere = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setBusy(true); setProgress('Getting ready…');
    try {
      const { readPhotos } = await import('./readPhoto');
      const found = candidates(await readPhotos([file], setProgress));
      if (found.length === 0) setError('No titles could be read on this device. Spines are hard to read this way: try a model in Settings, or add titles by hand.');
      else await match(found);
    } catch (err) {
      setError(err?.response ? errorMessage(err, "Couldn't match those titles. Try again.") : "The photo couldn't be read on this device.");
    }
    setBusy(false); setProgress('');
  };

  const setRow = (n, change) => setReview({ ...review, rows: review.rows.map((r, i) => (i === n ? { ...r, ...change } : r)) });
  const kept = review ? review.rows.filter((r) => r.pick !== 'skip') : [];
  const save = async () => {
    setBusy(true); setError('');
    try {
      const entries = kept.map((r) => (r.pick === 'new' ? { title: r.title, creator: r.creator || null, type: r.type, format: r.newFormat.trim() } : { copy_id: Number(r.pick.slice(5)) }));
      const { data } = await axios.post(`/api/media/shelves/${spot.place_id}/spines`, { entries });
      onSaved(data);
      onClose();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save the shelf. Try again."));
    }
    setBusy(false);
  };
  const missingFormat = kept.some((r) => r.pick === 'new' && !r.newFormat.trim());

  return (
    <Modal title={`Read the spines on ${spot.path}`} onClose={onClose}>
      <div className="space-y-3" data-spine-reader>
        {!helper && <p className={quiet}>One moment…</p>}

        {helper && !review && (
          <>
            {withModel ? (
              <div className="space-y-2 rounded-lg bg-life-50 p-3 dark:bg-life-700">
                <p className="text-sm text-gray-700 dark:text-life-100" data-spine-sends>
                  The photo alone goes to {helper.model || 'your model'} at {host}{helper.local ? ', on your own computer or network' : ', a cloud AI'}. None of your records go with it, and it is not kept. Nothing is saved until you tap Save.
                </p>
                <label className={`${quietButtonClass} cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                  Choose or take a photo <AiBadge className="ml-1" />
                  <input type="file" accept="image/*" capture="environment" onChange={readWithModel} disabled={busy} className="sr-only" aria-label="Choose or take a photo of the shelf" data-spine-photo />
                </label>
              </div>
            ) : (
              <p className="text-sm text-gray-700 dark:text-life-100" data-spine-setup>To read spines with a model, turn on the assistant in <Link to="/settings#assistant" className="underline">Settings</Link> with a model that can look at pictures.</p>
            )}
            <div className="space-y-1">
              <label className={`${quietButtonClass} cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                Read on this device
                <input type="file" accept="image/*" onChange={readHere} disabled={busy} className="sr-only" aria-label="Choose a photo of the shelf to read on this device" data-spine-device />
              </label>
              <p className={quiet}>The photo stays on this device. It works best on spines that face front and are easy to read.</p>
            </div>
          </>
        )}

        {progress && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

        {review && (
          <>
            <p className="text-sm text-gray-700 dark:text-life-100">{review.rows.length === 1 ? '1 spine' : `${review.rows.length} spines`}, left to right. Check each one, then Save. Nothing is saved yet.</p>
            <ol className="space-y-3" data-spine-rows>
              {review.rows.map((r, n) => (
                <li key={n} className="min-w-0 space-y-1 border-t border-life-100 pt-2 first:border-t-0 first:pt-0 dark:border-life-700" data-spine={n}>
                  <p className="break-words text-sm font-medium text-life-800 dark:text-life-50">{n + 1}. {r.title}{r.creator ? <span className="font-normal text-gray-500 dark:text-life-300"> by {r.creator}</span> : null}</p>
                  <select value={r.pick} onChange={(e) => setRow(n, { pick: e.target.value })} aria-label={`What spine ${n + 1}, ${r.title}, is`} className={`${inputClass} min-h-[44px]`}>
                    <option value="new">Add as new</option>
                    <option value="skip">Leave out</option>
                    {review.copies.map((c) => <option key={c.copy_id} value={`copy:${c.copy_id}`}>{c.title} ({c.format}){c.place ? ` · ${c.place}` : ' · no spot'}</option>)}
                  </select>
                  {r.pick === 'new' && (
                    <div className="flex flex-wrap gap-2">
                      <select value={r.type} onChange={(e) => setRow(n, { type: e.target.value })} aria-label={`Type of ${r.title}`} className={`${inputClass} min-h-[44px] w-auto flex-1`}>
                        {TYPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                      </select>
                      <input value={r.newFormat} onChange={(e) => setRow(n, { newFormat: e.target.value })} placeholder="Format" aria-label={`Format of ${r.title}`} className={`${inputClass} min-h-[44px] w-auto min-w-0 flex-1`} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {missingFormat && <p className={quiet}>Each new title needs a format, such as Paperback or DVD.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={save} disabled={busy || kept.length === 0 || missingFormat} className={buttonClass} data-spine-save>Save on this shelf</button>
              <button type="button" onClick={onClose} className={quietButtonClass}>Cancel</button>
            </div>
          </>
        )}
        {!review && <button type="button" onClick={onClose} className={quietButtonClass}>Close</button>}
      </div>
    </Modal>
  );
}
