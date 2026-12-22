import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import AiBadge from './AiBadge';
import { quietButtonClass } from './ui';
import { onDevice } from '../where';
import { photoHandoff } from '../photoHandoff';
import { t } from '../lang.js';

/** Where each reader lives. A photo is handed over in memory (photoHandoff.js) and read there, on this device. */
export const READERS = { receipt: '/groceries', recipe: '/recipes', note: '/groceries' };
/** Whether this browser or phone can read words off a photo (the reader built into Life Is needs both). */
export const canReadHere = () => typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

/** In the app keeping things on the phone: whether the free trial is over (a receipt and the AI can't be used then). */
export function useTrialEnded() {
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!onDevice()) return;
    axios.get('/api/access').then(({ data }) => setEnded(data.state === 'ended')).catch(() => {});
  }, []);
  return ended;
}

/** What is this a photo of? One button for each choice, and Cancel. Nothing is read or sent until one is chosen. */
export function PhotoChoice({ choices, onChoose, onCancel, hint, note }) {
  return (
    <div role="group" aria-label={t('What is this a photo of?')} className="mt-2 rounded-xl bg-life-50 p-3 dark:bg-life-800" data-photo-choice>
      <p className="text-sm font-medium text-gray-800 dark:text-life-50">{t('What is this a photo of?')}</p>
      {hint && <p className="text-xs text-gray-600 dark:text-life-200" role="status">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {choices.map(([kind, label], n) => (
          <button key={kind} type="button" onClick={() => onChoose(kind)} autoFocus={n === 0} className={`${quietButtonClass} min-h-[44px]`} data-photo-is={kind}>{label}</button>
        ))}
        <button type="button" onClick={onCancel} className={`${quietButtonClass} min-h-[44px]`} data-photo-cancel>{t('Cancel')}</button>
      </div>
      {note && <p className="mt-2 text-xs text-gray-600 dark:text-life-200" data-photo-goes>{note}</p>}
    </div>
  );
}

/**
 * In a reader that opened from the Ask box: one short line on how the photo was read, and "Not a receipt?", which asks
 * again with the same photo and the words already read. `source` is { file, words, by, chosen } from the hand-over; with
 * no `by` (the reader was opened by hand, or the person chose) there is nothing to say and nothing is shown.
 */
export function PhotoKindLine({ kind, source }) {
  const navigate = useNavigate();
  const ended = useTrialEnded();
  const [asking, setAsking] = useState(false);
  if (!source?.by || !source.file) return null;
  const noun = { receipt: t('a receipt'), recipe: t('a recipe'), note: t('a note') }[kind];
  const others = [['receipt', t('Receipt')], ['recipe', t('Recipe')], ['note', t('Note or list')]].filter(([k]) => k !== kind && !(k === 'receipt' && ended));
  const choose = (k) => { photoHandoff.give(k, source.file, { words: source.words, by: source.by, sent: source.sent, chosen: true }); navigate(READERS[k]); };
  const said = source.chosen
    ? (source.by === 'ai' ? t('Your AI read this.') : t('Read on this device.'))
    : (source.by === 'ai' ? t('Your AI read this as {kind}.', { kind: noun }) : t('Read on this device as {kind}.', { kind: noun }));
  return (
    <div data-photo-how={source.by}>
      <p className="text-xs text-gray-600 dark:text-life-200">
        {source.by === 'ai' && <AiBadge className="mr-1" />}{said}{' '}
        <button type="button" onClick={() => setAsking(true)} className="inline-flex min-h-[44px] items-center text-life-700 underline dark:text-life-200" data-photo-not>{t('Not {kind}?', { kind: noun })}</button>
      </p>
      {asking && <PhotoChoice choices={others} onChoose={choose} onCancel={() => setAsking(false)} />}
    </div>
  );
}
