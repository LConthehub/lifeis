import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Icon from './Icon';
import { rich } from './Rich';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { language, plural, said, t } from '../lang.js';

const SWITCH = '/settings/connections#manual-lookup';
const linkClass = 'inline-flex min-h-11 items-center break-words text-life-700 underline dark:text-life-100';

/** The Archive says a language as a name or as a short code ("eng"). A code is said as its name; one nobody can read is left out. */
const languageName = (given) => {
  if (!/^[a-z]{2,3}$/i.test(given ?? '')) return given;
  try {
    const name = new Intl.DisplayNames([language], { type: 'language', fallback: 'none' }).of(given.toLowerCase());
    return ['und', 'zxx'].includes(given.toLowerCase()) ? null : name;
  } catch { return null; }
};

/**
 * A thing's owner's manual, found at the Internet Archive from its make and model. Not the House Manual, and not one of
 * its papers: only a link is kept, to the one the person picked. Nothing is asked until the switch in Settings is on
 * and the person taps Search, and the words that go are the ones in the box. Shown only for a thing with a model.
 * In the phone app keeping things on the phone there is no search (`available` is false), only a link kept before.
 */
export default function ThingManual({ item }) {
  const [m, setM] = useState(null);
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => axios.get(`/api/things/items/${item.id}/manual`).then(({ data }) => { setM(data); setWords(data.words); }).catch(() => setM(null)), [item.id]);
  useEffect(() => { load(); }, [load, item.updated_at]);
  if (!m || !(m.kept || (m.offered && m.available))) return null;

  const start = () => { setOpen(true); setFound(null); setError(''); load(); };
  const stop = () => { setOpen(false); setFound(null); setError(''); };
  const act = async (work, fallback) => {
    setBusy(true); setError('');
    try { await work(); } catch (err) { setError(errorMessage(err, fallback)); }
    setBusy(false);
  };
  const search = (e) => {
    e.preventDefault();
    setFound(null);
    act(async () => setFound((await axios.get(`/api/things/items/${item.id}/manual/find`, { params: { q: words } })).data), t("Couldn't look just now. Try again in a little while."));
  };
  const keep = (one) => act(async () => { setM((await axios.put(`/api/things/items/${item.id}/manual`, { id: one.id, title: one.title })).data); setOpen(false); setFound(null); }, t("Couldn't save that. Try again."));
  const remove = () => {
    if (!window.confirm(t("Remove the link to this manual? The manual itself stays on the Archive's site."))) return;
    act(async () => setM((await axios.delete(`/api/things/items/${item.id}/manual`)).data), t("Couldn't save that. Try again."));
  };

  return (
    <div className="space-y-2 border-t border-life-50 pt-3 dark:border-life-700" data-owners-manual>
      <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t("Owner's manual")}</h3>
      {m.kept && (
        <div data-kept-manual>
          <a href={m.kept.url} target="_blank" rel="noopener noreferrer" className={`${linkClass} text-sm`}><span className="min-w-0 break-words"><Icon of="book" /> {m.kept.title}</span></a>
          <p className="text-xs text-gray-600 dark:text-life-200">{t('Opens archive.org. Check that it covers your model.')}</p>
        </div>
      )}
      {!open && (
        <div className="flex flex-wrap gap-2">
          {m.offered && m.available && <button type="button" onClick={start} className={quietButtonClass}>{m.kept ? t('Find another') : t('Find the manual')}</button>}
          {m.kept && <button type="button" onClick={remove} disabled={busy} className={quietButtonClass} aria-label={t("Remove the owner's manual")}>{t('Remove')}</button>}
        </div>
      )}
      {open && !m.on && (
        <div className="space-y-2 text-sm text-gray-700 dark:text-life-100" data-manual-off>
          <p>{rich(t("Life Is can look for manuals at the {service}. It's off, and nothing is sent until you turn it on."), { service: <a href={m.service.site} target="_blank" rel="noopener noreferrer" className="underline">{m.service.name}</a> })}</p>
          <p><span className="font-medium">{t("What it's sent:")}</span> {said(m.service.sends)}</p>
          <div className="flex flex-wrap gap-2">
            <Link to={SWITCH} className={quietButtonClass}>{t('Go to the switch')}</Link>
            <button type="button" onClick={stop} className={quietButtonClass}>{t('Close')}</button>
          </div>
        </div>
      )}
      {open && m.on && (
        <form onSubmit={search} className="space-y-2" data-manual-search>
          <Field label={t('Make and model')}><input value={words} onChange={(e) => setWords(e.target.value)} maxLength={120} className={inputClass} /></Field>
          <p className="text-xs text-gray-600 dark:text-life-200">{t('Search sends these words to the Internet Archive (archive.org), and nothing else about this thing.')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !words.trim()} className={buttonClass}>{busy ? t('Looking…') : t('Search')}</button>
            <button type="button" onClick={stop} className={quietButtonClass}>{t('Close')}</button>
          </div>
        </form>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {open && found && (
        <div role="status" className="space-y-2" data-manual-found>
          {found.matches.length === 0 ? (
            <p className="text-sm text-gray-700 dark:text-life-100">{t("Nothing found. Try only the model number, or fewer words. The maker's own website may have it too.")}</p>
          ) : (
            <>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('These may not be your exact model. Look before you keep one.')}</p>
              <ul className="space-y-2" aria-label={t('Manuals found')}>
                {found.matches.map((one) => (
                  <li key={one.id} className="space-y-1 rounded-xl p-3 text-sm ring-1 ring-life-100 dark:ring-life-700">
                    <p className="break-words font-medium text-gray-800 dark:text-life-50">{one.title}</p>
                    <p className="break-words text-xs text-gray-600 dark:text-life-200">{[one.creator, one.year, languageName(one.language), one.pages && plural(one.pages, '{n} scanned page', '{n} scanned pages')].filter(Boolean).join(' · ')}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <a href={one.url} target="_blank" rel="noopener noreferrer" className={linkClass}>{t('Look at it on archive.org')}<span className="sr-only">: {one.title}</span></a>
                      <button type="button" disabled={busy} onClick={() => keep(one)} className={quietButtonClass}>{t('Keep this one')}<span className="sr-only">: {one.title}</span></button>
                    </div>
                  </li>
                ))}
              </ul>
              {found.total > found.matches.length && <p className="text-xs text-gray-600 dark:text-life-200">{t('The first {n} of {total}. Add more of the model to narrow it down.', { n: found.matches.length, total: found.total })}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
