import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import Icon from '../components/Icon';
import Modal, { buttonClass, cardClass, errorMessage, HowThisWorks, inputClass, quietButtonClass, shortDay } from '../components/ui';
import ScanNote from '../components/ScanNote';
import { t } from '../lang.js';
import NoteText from '../components/NoteText';
import JotTies, { TiePicker } from '../components/JotTies';

/**
 * Jottings: a person's own scratch list for stray thoughts, newest first, each with the day it was jotted. A jotting
 * can be checked off, reworded or deleted; checked ones fold away. In the app only this person sees them: there is no
 * sharing switch.
 */

const control = `${inputClass} min-h-[44px]`;

function Line({ jotting, found, onChanged, onError }) {
  const [rewording, setRewording] = useState(false);
  const [text, setText] = useState(jotting.text);
  const [sure, setSure] = useState(false);
  const [tying, setTying] = useState(false);
  const change = async (body) => {
    onError('');
    try { onChanged((await axios.put(`/api/jottings/${jotting.id}`, body)).data); } catch (err) { onError(errorMessage(err, t("Couldn't change it. Try again."))); }
  };
  const save = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await change({ text });
    setRewording(false);
  };
  const remove = async () => {
    onError('');
    try { await axios.delete(`/api/jottings/${jotting.id}`); onChanged(null, jotting.id); } catch (err) { onError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <li className={`${cardClass} space-y-2 ${found ? 'ring-2 ring-life-500' : ''}`} data-jotting={jotting.id} data-found={found ? 'true' : undefined} data-done={jotting.done ? 'true' : undefined}>
      {rewording ? (
        <form onSubmit={save} className="space-y-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label={t('Reword this jotting')} className={control} autoFocus />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Save')}</button>
            <button type="button" onClick={() => { setText(jotting.text); setRewording(false); }} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <label className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center">
              <input type="checkbox" checked={jotting.done} onChange={(e) => change({ done: e.target.checked })} aria-label={t('Check off: {text}', { text: jotting.text })} className="h-5 w-5 accent-life-600" />
            </label>
            <div className="min-w-0 flex-1 py-2">
              <p className={`break-words text-sm ${jotting.done ? 'text-gray-500 line-through dark:text-life-300' : 'text-gray-800 dark:text-life-50'}`}><NoteText of={jotting.text} /></p>
              <p className="text-xs text-gray-500 dark:text-life-300">{shortDay(jotting.day)}</p>
            </div>
          </div>
          <JotTies jotting={jotting} onChanged={onChanged} onError={onError} />
          <div className="flex flex-wrap gap-x-2">
            <button type="button" onClick={() => setRewording(true)} className="min-h-[44px] px-2 text-sm text-life-600 underline dark:text-life-200">{t('Reword')}</button>
            <button type="button" onClick={() => setTying(true)} className="min-h-[44px] px-2 text-sm text-life-600 underline dark:text-life-200" data-tie-to>{t('Tie to…')}</button>
            {!sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-2 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete')}</button>}
            {sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-3 text-sm font-semibold text-white">{t('Yes, delete it')}</button>}
          </div>
          {tying && <TiePicker jotting={jotting} onChanged={onChanged} onClose={() => setTying(false)} />}
        </>
      )}
    </li>
  );
}

export default function JottingsPage() {
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [said, setSaid] = useState('');
  const load = useCallback(() => { axios.get('/api/jottings').then(({ data }) => setList(data)).catch(() => setList(false)); }, []);
  useEffect(() => { load(); }, [load]);
  // Search leads here with ?at=<id>: that jotting is brought into view, and Checked off opens when it is in there.
  const [params] = useSearchParams();
  const at = Number(params.get('at')) || null;
  const atDone = Boolean(at && Array.isArray(list) && list.find((j) => j.id === at)?.done);
  const loaded = Array.isArray(list);
  useEffect(() => {
    if (!at || !loaded) return;
    document.querySelector(`[data-jotting="${at}"]`)?.scrollIntoView({ block: 'center' });
  }, [at, loaded]);
  if (list === null) return null;
  if (list === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("Your jottings couldn't be loaded. Try again in a moment.")}</p>;

  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setError('');
    try { await axios.post('/api/jottings', { text }); setText(''); load(); } catch (err) { setError(errorMessage(err, t("Couldn't add it. Try again."))); }
  };
  // A changed jotting keeps its place by the newest first order the server gives, so ask again.
  const changed = (next, removedId) => { if (removedId !== undefined) setList((before) => before.filter((j) => j.id !== removedId)); else if (next) load(); };
  const open = list.filter((j) => !j.done);
  const checked = list.filter((j) => j.done);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Jottings')}</h1>
      <p className="text-sm text-gray-600 dark:text-life-100" data-jottings-private>{t('Only visible to you.')}</p>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        {/* Scan a note is the camera at the right end of the box. */}
        <div className="relative min-w-0 flex-1">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={t('A thought, then Enter')} aria-label={t('Jot it down')} className={`${control} pr-12`} />
          <button type="button" onClick={() => setScanning(true)} aria-label={t('Scan a note')} title={t('Scan a note')} data-scan-note
            className="absolute inset-y-0 right-0 flex min-h-[44px] w-11 items-center justify-center rounded-r-xl text-life-700 hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700"><Icon of="scan" size={20} /></button>
        </div>
        <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Add')}</button>
      </form>
      {said && <p className="text-sm text-life-700 dark:text-life-200" role="status" data-scan-said>{said}</p>}
      {scanning && (
        <Modal title={t('Scan a note')} onClose={() => setScanning(false)}>
          <ScanNote onDone={(words) => { setScanning(false); setSaid(words); load(); }} />
        </Modal>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {open.length === 0 && checked.length > 0 && <p className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>{t('Everything is checked off.')}</p>}
      {list.length === 0 && (
        <div className={`${cardClass} space-y-2 text-sm text-gray-600 dark:text-life-100`}>
          <p>{t("Jot down a thought, so you don't have to remember it.")}</p>
          <HowThisWorks>
            <p>{t("The newest is first. Check one off when you're done with it, and it moves to Checked off.")}</p>
            <p>{t('When a jotting names a project, a thing, a recipe, a plan or a pet, Life Is asks if you want to tie them. A tied jotting shows on that one\'s story, only for you.')}</p>
            <p>{t('Your jottings are in your own full download. Bring that download back in to get them back.')}</p>
          </HowThisWorks>
        </div>
      )}
      <ul className="space-y-3">
        {open.map((j) => <Line key={j.id} jotting={j} found={j.id === at} onChanged={changed} onError={setError} />)}
      </ul>
      {checked.length > 0 && (
        <details className="space-y-3" data-checked-jottings open={atDone || undefined}>
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm text-life-600 underline dark:text-life-200">{t('Checked off ({n})', { n: checked.length })}</summary>
          <ul className="mt-3 space-y-3">
            {checked.map((j) => <Line key={j.id} jotting={j} found={j.id === at} onChanged={changed} onError={setError} />)}
          </ul>
        </details>
      )}
    </div>
  );
}
