import { useState } from 'react';
import axios from 'axios';
import { Mark } from './Icon';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { plural, t } from '../lang.js';

const touch = 'min-h-[44px]';

/**
 * Bring in the CSV that HomeBox exports. It is read on this Life Is, looked over (how many things, which kinds,
 * how many places and tags are new), and nothing is kept until the person says so. Nothing is sent anywhere else.
 */
function HomeboxForm({ onDone }) {
  const [text, setText] = useState('');
  const [seen, setSeen] = useState(null);
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const choose = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5_000_000) { setError(t('That file is larger than 5 MB. Export fewer things from HomeBox and try again.')); return; }
    setError('');
    setText(await file.text());
    setSeen(null);
  };
  const look = async () => {
    setError('');
    setBusy(true);
    try { setSeen((await axios.post('/api/things/homebox/read', { text })).data); } catch (err) { setError(errorMessage(err, t("Couldn't read that"))); } finally { setBusy(false); }
  };
  const bring = async () => {
    setError('');
    setBusy(true);
    try { setDone((await axios.post('/api/things/homebox', { text })).data); } catch (err) { setError(errorMessage(err, t("Couldn't bring it in"))); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="space-y-3">
        <p role="status" data-homebox-done className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50">
          {[
            done.added === 0 ? t('Nothing new was added.') : plural(done.added, 'Brought in {n} thing.', 'Brought in {n} things.'),
            done.already > 0 && plural(done.already, '{n} was already in Life Is.', '{n} were already in Life Is.'),
            done.skipped > 0 && plural(done.skipped, '{n} row with no name left out.', '{n} rows with no name left out.'),
          ].filter(Boolean).join(' ')}
        </p>
        <div className="flex justify-end"><button type="button" onClick={() => onDone(done)} className={`${buttonClass} ${touch}`}>{t('Done')}</button></div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); look(); }} className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-200">
        {t('In HomeBox, export your inventory as a CSV file, then choose it here or paste it. It is read here, on your own Life Is, and sent nowhere. You see what is in it before anything is kept.')}
      </p>
      <Field label={t('A file (.csv)')}><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={choose} className={`${touch} block w-full py-2 text-sm text-gray-700 dark:text-life-100`} /></Field>
      <Field label={t('Or paste it here')}>
        <textarea rows={4} value={text} onChange={(e) => { setText(e.target.value); setSeen(null); }} placeholder={'HB.location,HB.labels,HB.name\nGarage,Tools,Drill'} className={inputClass} />
      </Field>
      {!seen && <div className="flex justify-end"><button type="submit" disabled={busy || !text.trim()} className={`${buttonClass} ${touch}`}>{busy ? t('Reading…') : t('Look it over')}</button></div>}

      {seen && (
        <div className="space-y-3" data-homebox-review>
          <div className="rounded-lg bg-life-50 p-3 text-sm text-life-800 dark:bg-life-700 dark:text-life-50">
            <p className="font-medium">{plural(seen.found, '{n} thing in the file.', '{n} things in the file.')} {seen.fresh === 0 ? t('None of them are new.') : t('{n} would be added.', { n: seen.fresh })}</p>
            {seen.already > 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('{n} already in Life Is.', { n: seen.already })}</p>}
            {seen.skipped > 0 && <p className="text-xs text-gray-600 dark:text-life-200">{plural(seen.skipped, '{n} row with no name will be left out.', '{n} rows with no name will be left out.')}</p>}
          </div>
          {seen.fresh > 0 && (
            <>
              <section>
                <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Kinds')}</h3>
                <ul className="divide-y divide-life-100 text-sm text-gray-800 dark:divide-life-700 dark:text-life-50" data-homebox-kinds>
                  {seen.kinds.map((k) => (
                    <li key={k.name} className="flex justify-between gap-2 py-1.5">
                      <span className="min-w-0 break-words">{k.icon && <><Mark of={k.icon} />{' '}</>}{k.name}{k.is_new && <span className="text-xs text-gray-500 dark:text-life-300"> {t('(new kind)')}</span>}</span>
                      <span className="shrink-0 tabular-nums">{k.things}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <ul className="space-y-1 text-sm text-gray-800 dark:text-life-50" data-homebox-counts>
                <li>{t('Places: {total}, {fresh} new. A place inside a place stays inside it.', { total: seen.places.total, fresh: seen.places.fresh })}</li>
                <li>{t('Tags: {total}, {fresh} new. Each HomeBox label becomes a tag.', { total: seen.tags.total, fresh: seen.tags.fresh })}</li>
                {seen.gone > 0 && <li>{plural(seen.gone, '{n} thing that HomeBox says was sold will go under "No longer have".', '{n} things that HomeBox says were sold will go under "No longer have".')}</li>}
                {seen.with_own_fields > 0 && <li>{plural(seen.with_own_fields, '{n} thing with fields of its own (custom fields, warranty details).', '{n} things with fields of their own (custom fields, warranty details).')}</li>}
              </ul>
              {seen.asset_changed > 0 && (
                <div className="rounded-lg border border-life-200 p-3 text-sm text-gray-700 dark:border-life-700 dark:text-life-100" data-homebox-assets>
                  <p>{plural(seen.asset_changed, '{n} asset number was already taken here, so that thing takes the next free number:', '{n} asset numbers were already taken here, so those things take the next free number:')}</p>
                  <ul className="mt-1 text-xs">
                    {seen.asset_changes.map((c) => <li key={c.name + c.wanted} className="break-words">{t('{name}: {wanted} becomes {given}', { name: c.name, wanted: c.wanted, given: c.given })}</li>)}
                  </ul>
                  {seen.asset_changed > seen.asset_changes.length && <p className="mt-1 text-xs">{t('And {n} more.', { n: seen.asset_changed - seen.asset_changes.length })}</p>}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {seen && (
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setSeen(null)} className={`${quietButtonClass} ${touch}`}>{t('Back')}</button>
          <button type="button" disabled={busy || seen.fresh === 0} onClick={bring} className={`${buttonClass} ${touch}`}>{busy ? t('Bringing in…') : t('Bring in {n}', { n: seen.fresh })}</button>
        </div>
      )}
    </form>
  );
}

/** The button and the window it opens. `onDone` runs when the person is finished, so the page can load what came in. */
export default function HomeboxIn({ onDone, className = quietButtonClass }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${className} ${touch}`}>{t('Bring in from HomeBox')}</button>
      {open && <Modal title={t('Bring in from HomeBox')} wide onClose={() => { setOpen(false); onDone(); }}><HomeboxForm onDone={() => { setOpen(false); onDone(); }} /></Modal>}
    </>
  );
}
