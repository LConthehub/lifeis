import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import AiBadge from './AiBadge';
import { visibleAi } from './useAi';
import Icon from './Icon';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { onDevice } from '../where';
import { plural, t } from '../lang.js';
import { rich } from './Rich';
import { photoHandoff } from '../photoHandoff';
import { PhotoKindLine } from './PhotoChoice';

/**
 * "Scan a note": a photo of a handwritten shopping or to-do list, or the words typed in, turned into lines to check
 * before anything is added.
 *
 * Reading, two ways. The reader built into Life Is runs on this device (the same one that reads a receipt), and the photo
 * goes nowhere. For messy handwriting, the AI model the person chose in Settings can copy the note out, only when
 * they turned the assistant on, and only the photo is sent. The photo is never kept.
 *
 * Nothing is added until the person taps Add. Groceries go through the grocery list's own add (so amounts and "You
 * have this" work as usual); to-dos go onto Jottings, the person's own private list.
 */

const LISTS = [['groceries', 'Groceries'], ['todo', 'To-do']];
const readerHere = () => typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

export default function ScanNote({ onDone }) {
  const [helper, setHelper] = useState(null);       // the assistant's status, or false when it can't be asked
  const [ended, setEnded] = useState(false);        // in the app keeping things on the phone: the free trial is over
  const [typed, setTyped] = useState('');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [unlockNote, setUnlockNote] = useState(false);
  const [review, setReview] = useState(null);       // { kind, lines: [{ id, text, on }] }
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState(null);      // how a photo from the Ask box was read: { file, words, by, chosen }
  useEffect(() => { axios.get('/api/assistant').then(({ data }) => setHelper(visibleAi(data))).catch(() => setHelper(false)); }, []);
  useEffect(() => {
    if (!onDevice()) return;
    axios.get('/api/access').then(({ data }) => setEnded(data.state === 'ended')).catch(() => {});
  }, []);

  const aiReady = Boolean(helper?.enabled && helper.source === 'address') && !ended;
  const canRead = readerHere();

  const look = async (words) => {
    setError('');
    try {
      const { data } = await axios.post('/api/kitchen/grocery/note/read', { text: words });
      if (data.lines.length === 0) throw Object.assign(new Error('empty'), { empty: true });
      setReview({ kind: data.kind, lines: data.lines.map((text, id) => ({ id, text, on: true })) });
      setUnlockNote(false);
      return true;
    } catch (err) {
      setError(err?.empty ? t('No lines could be found in that. A sharper photo, straight on and in good light, reads best. You can also type the note below.') : errorMessage(err, t("Couldn't read that note")));
      return false;
    }
  };
  // After the trial the model is locked: when the free reader can't make out a note, say once what would help.
  const unreadable = () => { if (ended) setUnlockNote(true); };

  const readFree = async (file, already) => {
    setError(''); setUnlockNote(false); setProgress(t('Getting the reader ready…'));
    try {
      // `already` is the words read off this photo by the Ask box (on this device or by the person's AI): nothing is read twice.
      const words = already && already.trim() ? already : await (await import('./readPhoto')).readPhotos([file], setProgress);
      if (!words.trim()) { setError(t('No words could be read from that. A sharper photo, straight on and in good light, reads best.')); unreadable(); }
      else if (!(await look(words))) unreadable();
    } catch (problem) {
      console.error(problem);
      setError(t("The photo couldn't be read on this device. You can type the note below."));
      unreadable();
    }
    setProgress(null);
  };
  const free = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) { setSource(null); readFree(file); }
  };
  // A note photo handed over from the Ask box (in memory only) is read on this device as soon as this opens.
  const handed = useRef(false);
  useEffect(() => {
    if (handed.current) return;
    handed.current = true;
    const got = photoHandoff.take('note');
    if (got && (got.words || canRead)) { setSource(got); readFree(got.file, got.words); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const withAi = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSource(null); setError(''); setUnlockNote(false); setProgress(t('The model is reading the note… this can take a minute.'));
    try {
      const { photoForModel } = await import('./readPhoto');
      const { data } = await axios.post('/api/assistant/read-note', await photoForModel(file));
      await look(data.text);
    } catch (err) {
      // No answer from Life Is at all means the photo never left: it couldn't be opened here.
      setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
    }
    setProgress(null);
  };

  const change = (id, patch) => setReview((r) => ({ ...r, lines: r.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const chosen = review ? review.lines.filter((l) => l.on && l.text.trim()) : [];
  const add = async () => {
    setError(''); setBusy(true);
    const saved = [];
    try {
      const words = chosen.map((l) => l.text.trim());
      if (review.kind === 'groceries') {
        const { data } = await axios.post('/api/kitchen/grocery/paste', { lines: words });
        onDone(data.already ? plural(data.already, 'Added {added} to Groceries, and {already} was already on the list.', 'Added {added} to Groceries, and {already} were already on the list.', { added: data.added, already: data.already }) : t('Added {n} to Groceries.', { n: data.added }));
      } else {
        // There is no way to add several to-dos at once, so they go one at a time. Each one that went in leaves the list below, so a retry cannot add it twice.
        for (const [at, text] of words.entries()) {
          await axios.post('/api/jottings', { text: text.slice(0, 500) });
          saved.push(chosen[at].id);
        }
        onDone(t('Added {n} to your to-do list.', { n: words.length }));
      }
    } catch (err) {
      if (saved.length > 0) {
        setReview((r) => ({ ...r, lines: r.lines.filter((l) => !saved.includes(l.id)) }));
        setError(`${errorMessage(err, t("Couldn't add the rest."))} ${plural(saved.length, '{n} was added and left off this list. Tap Add to try the rest.', '{n} were added and left off this list. Tap Add to try the rest.')}`);
      } else setError(errorMessage(err, t("Couldn't add them. Nothing was added.")));
      setBusy(false);
    }
  };

  if (review) {
    return (
      <div className="space-y-3" data-scan-review={review.kind}>
        <PhotoKindLine kind="note" source={source} />
        <p className="text-sm text-gray-600 dark:text-life-100">{t('Check what was read. Fix a line, uncheck it or remove it. Nothing is added until you tap Add.')}</p>
        <div role="group" aria-label={t('Which list')} className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-life-300">{t('Goes to')}</span>
          {LISTS.map(([key, label]) => (
            <button key={key} type="button" onClick={() => setReview({ ...review, kind: key })} aria-pressed={review.kind === key} data-scan-list={key}
              className={`inline-flex min-h-[44px] items-center rounded-full px-4 py-1 text-sm ${review.kind === key ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{t(label)}</button>
          ))}
        </div>
        {review.kind === 'todo' && <p className="text-xs text-gray-500 dark:text-life-300">{t('To-dos go on Jottings.')} {t('Only visible to you.')}</p>}
        <ul className="divide-y divide-life-50 rounded-lg bg-life-50/60 px-2 dark:divide-life-700 dark:bg-life-800" aria-label={t('What was read')}>
          {review.lines.map((l, i) => (
            <li key={l.id} className="flex items-center gap-1" data-scan-line>
              <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                <input type="checkbox" checked={l.on} onChange={(e) => change(l.id, { on: e.target.checked })} aria-label={t('Add line {n}', { n: i + 1 })} className="h-5 w-5 accent-life-600" />
              </label>
              <input value={l.text} onChange={(e) => change(l.id, { text: e.target.value })} maxLength={200} aria-label={t('Line {n}', { n: i + 1 })} className={`${inputClass} min-w-0 flex-1 ${l.on ? '' : 'opacity-50'}`} />
              <button type="button" onClick={() => setReview({ ...review, lines: review.lines.filter((x) => x.id !== l.id) })} aria-label={t('Remove line {n}', { n: i + 1 })}
                className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500 hover:text-red-600 dark:text-life-300">✕</button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setReview({ ...review, lines: [...review.lines, { id: Math.max(-1, ...review.lines.map((x) => x.id)) + 1, text: '', on: true }] })} className={quietButtonClass}>{t('Add a line')}</button>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => { setReview(null); setError(''); }} className="min-h-[44px] px-2 text-sm text-life-700 underline dark:text-life-200">{t('Back')}</button>
          <button type="button" onClick={add} disabled={busy || chosen.length === 0} className={buttonClass} data-scan-add>{busy ? t('Adding…') : review.kind === 'groceries' ? t('Add {n} to Groceries', { n: chosen.length }) : t('Add {n} to To-do', { n: chosen.length })}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <PhotoKindLine kind="note" source={source} />
      {source?.sent ? null : canRead ? (
        <p className="text-sm text-gray-600 dark:text-life-100">
          {rich(t('Take a photo of a handwritten shopping list or to-do list. The words are read {here}: the photo is not sent anywhere and is not kept.'), { here: <span className="font-medium">{t('here on this device')}</span> })}
        </p>
      ) : (
        <p className="text-sm text-gray-600 dark:text-life-100" data-scan-no-reader>
          {aiReady
            ? (onDevice() ? t("This phone can't read words off a photo, so use the AI button below.") : t("This browser can't read words off a photo, so use the AI button below."))
            : (onDevice() ? t("This phone can't read words off a photo. Type the note below instead.") : t("This browser can't read words off a photo. Type the note below instead."))}
        </p>
      )}
      {canRead && (
        <label className={`${quietButtonClass} cursor-pointer`}>
          <Icon of="scan" /> {t('Choose or take a photo')}
          <input type="file" accept="image/*" capture="environment" onChange={free} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of a note')} />
        </label>
      )}
      {aiReady ? (
        <div className="space-y-1 rounded-lg bg-life-50 p-3 dark:bg-life-700" data-scan-ai>
          <label className={`${quietButtonClass} cursor-pointer`}>
            <Icon of="handwritten" /> {t('Messy handwriting')} <AiBadge className="ml-1" />
            <input type="file" accept="image/*" capture="environment" onChange={withAi} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of a handwritten note for the AI to read')} />
          </label>
          <p className="text-xs text-gray-600 dark:text-life-200">
            {rich(helper.photo_model || helper.model ? t('Read by the AI model you chose in {settings} ({model}).', { model: helper.photo_model || helper.model }) : t('Read by the AI model you chose in {settings}.'), { settings: <Link to="/settings#assistant" className="underline">{t('Settings')}</Link> })}
            {helper.local ? ` ${t("It is on your own computer or network, so the photo doesn't leave home.")}` : ` ${t('It is a cloud AI: the photo is sent to it, and nothing else is.')}`}
            {' '}{t('Check what it copies before you add.')}
          </p>
        </div>
      ) : !ended && !helper?.hidden && (
        <p className="text-xs text-gray-500 dark:text-life-300">
          {rich(t('For messy handwriting, turn on the assistant in {settings} with a model that can look at pictures.'), { settings: <Link to="/settings#assistant" className="underline">{t('Settings')}</Link> })}
        </p>
      )}
      {progress !== null && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) look(typed); }} className="space-y-2">
        <Field label={t('Or type or paste the note')}>
          <textarea rows={5} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('milk, 2 lb chicken thighs, eggs\ncall the vet')} className={inputClass} />
        </Field>
        <div className="flex justify-end"><button type="submit" disabled={!typed.trim() || progress !== null} className={buttonClass}>{t('Look it over')}</button></div>
      </form>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {unlockNote && <p className="text-sm text-gray-700 dark:text-life-100" data-scan-unlock>{t('Better reading of handwriting comes with the unlock. Typing always works.')}</p>}
    </div>
  );
}
