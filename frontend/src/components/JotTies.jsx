import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { buttonClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { Mark } from './Icon';
import { t } from '../lang.js';

/**
 * A jotting and what it is about. When a jotting names a project, a thing, a recipe, a plan or a pet, Life Is asks
 * "Tie this to ...?" and the person taps Yes or No. A tied jotting shows what it is tied to, with a way to untie it,
 * and shows on that thing's story. Nothing is typed in a special way, and nothing is tied without a Yes.
 */

/** The word for each kind of thing a jotting can be tied to. */
export const TIE_WORD = { project: 'Project', thing: 'Thing', recipe: 'Recipe', plan: 'Plan', pet: 'Pet' };
const TIE_KINDS = Object.keys(TIE_WORD);

/** Sends one answer for a jotting: true ties it, false means don't ask again, null unties it. Gives back the jotting. */
export async function answerTie(jotting, ref, tied) {
  return (await axios.put(`/api/jottings/${jotting.id}/ties`, { kind: ref.kind, target_id: ref.id, tied })).data;
}

export default function JotTies({ jotting, onChanged, onError }) {
  const answer = async (ref, tied) => {
    onError?.('');
    try { onChanged(await answerTie(jotting, ref, tied)); } catch (err) { onError?.(errorMessage(err, t("Couldn't change it. Try again."))); }
  };
  const ties = jotting.ties ?? [];
  const asks = jotting.done ? [] : (jotting.asks ?? []);
  if (ties.length === 0 && asks.length === 0) return null;
  return (
    <div className="space-y-2" data-jot-ties>
      {ties.map((tie) => (
        <p key={`${tie.kind}-${tie.id}`} className="flex flex-wrap items-center gap-x-2 text-sm text-gray-700 dark:text-life-100" data-tied={tie.kind}>
          <span>{t('Tied to')}</span>
          <Link to={tie.link} className="inline-flex min-h-[44px] items-center break-words font-medium text-life-700 underline dark:text-life-100">{tie.title}</Link>
          <span className="text-xs text-gray-500 dark:text-life-300">{t(TIE_WORD[tie.kind])}</span>
          <button type="button" onClick={() => answer(tie, null)} aria-label={t('Untie from {name}', { name: tie.title })} className="min-h-[44px] px-2 text-sm text-life-600 underline dark:text-life-200">{t('Untie')}</button>
        </p>
      ))}
      {asks.map((ask) => (
        <div key={`${ask.kind}-${ask.id}`} role="group" aria-label={t('Tie this to {name}?', { name: ask.title })} className="rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-tie-ask={ask.kind}>
          <p className="break-words text-sm text-gray-800 dark:text-life-50">
            {t('Tie this to {name}?', { name: ask.title })} <span className="text-xs text-gray-600 dark:text-life-200">{t(TIE_WORD[ask.kind])}</span>
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" onClick={() => answer(ask, true)} className={`${buttonClass} min-h-[44px]`}>{t('Yes')}</button>
            <button type="button" onClick={() => answer(ask, false)} className={`${quietButtonClass} min-h-[44px]`}>{t('No')}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Pick what a jotting is about by looking it up: for when Life Is did not ask, or asked about the wrong thing. */
export function TiePicker({ jotting, onChanged, onClose }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const q = query.trim();
    if (!q) { setFound(null); return undefined; }
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get('/api/search', { params: { q } });
        if (!stale) setFound(data.filter((r) => TIE_KINDS.includes(r.kind)));
      } catch { if (!stale) setFound([]); }
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query]);
  const pick = async (r) => {
    setError('');
    try { onChanged(await answerTie(jotting, { kind: r.kind, id: r.id }, true)); onClose(); } catch (err) { setError(errorMessage(err, t("Couldn't change it. Try again."))); }
  };
  return (
    <Modal title={t('Tie this jotting')} onClose={onClose}>
      <div className="space-y-3" data-tie-picker>
        <p className="break-words text-sm text-gray-700 dark:text-life-100">{jotting.text}</p>
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('What is it about?')} placeholder={t('A project, a thing, a recipe, a plan or a pet')} className={`${inputClass} min-h-[44px]`} />
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        {found && found.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{t('Nothing found')}</p>}
        {found && found.length > 0 && (
          <ul className="space-y-1" aria-label={t('What was found')}>
            {found.map((r) => (
              <li key={`${r.kind}-${r.id}`}>
                <button type="button" onClick={() => pick(r)} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-life-50 dark:hover:bg-life-700">
                  <Mark of={r.icon} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium text-gray-800 dark:text-life-50">{r.title}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">{t(TIE_WORD[r.kind])}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
