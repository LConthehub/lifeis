import { useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import MediaList from './MediaList';
import { plural, t } from '../lang.js';

const ON = [['', 'What the list says of each'], ['eBook', 'eBooks'], ['Kindle', 'Kindle'], ['Apple Books', 'Apple Books'], ['Google Play Books', 'Google Play Books'], ['Kobo', 'Kobo'], ['Audiobook', 'Audiobooks'], ['Audible', 'Audible'], ['Paperback', 'Paperbacks'], ['Hardcover', 'Hardcovers']];

/**
 * Bring in a list of books: a file from Goodreads or a spreadsheet, or lines typed in. It is looked over
 * first, so what will happen is said before anything is added. Nothing is looked up or sent anywhere else.
 */
function Books({ format = '', onDone }) {
  const [text, setText] = useState('');
  const [seen, setSeen] = useState(null);
  const [form, setForm] = useState({ format: format === 'eBook' ? 'eBook' : format === 'Audiobook' ? 'Audiobook' : '', to_read_as_wanted: true, log_read: true });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const choose = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5_000_000) { setError(t('That file is too large')); return; }
    setText(await file.text());
    setSeen(null);
  };
  const look = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try { setSeen((await axios.post('/api/media/list/read', { text })).data); } catch (err) { setError(errorMessage(err, t("Couldn't read that"))); } finally { setBusy(false); }
  };
  const bring = async () => {
    setError('');
    setBusy(true);
    try {
      setDone((await axios.post('/api/media/list', { text, format: form.format || null, otherwise: format || 'eBook', to_read_as_wanted: form.to_read_as_wanted, log_read: form.log_read })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't import it"))); } finally { setBusy(false); }
  };
  if (done) {
    const parts = [plural(done.added, '{n} new book', '{n} new books'), done.copies > done.added - done.wanted && plural(done.copies, '{n} copy added', '{n} copies added'), done.wanted > 0 && t('{n} wanted', { n: done.wanted }), done.logged > 0 && t('{n} read on their day', { n: done.logged }), done.already > 0 && t('{n} you already had', { n: done.already })].filter(Boolean);
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50">{t('Imported: {parts}.', { parts: parts.join(', ') })}</p>
        <div className="text-right"><button type="button" onClick={() => onDone(done)} className={buttonClass}>{t('Done')}</button></div>
      </div>
    );
  }
  return (
    <form onSubmit={look} className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-200">
        {t("For the libraries nothing can read for you: Kindle, Apple Books, Google Play Books. Choose a list saved from Goodreads (My Books, then Import and export), StoryGraph or a spreadsheet with a Title column, or type one book to a line. Nothing is looked up or sent anywhere, and a book you already have isn't added twice.")}
      </p>
      <Field label={t('A file (.csv)')}><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={choose} className="block w-full text-sm text-gray-700 dark:text-life-100" /></Field>
      <Field label={t('Or the list itself')}>
        <textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setSeen(null); }} placeholder={t('Dune by Frank Herbert\nKindred by Octavia E. Butler')} className={inputClass} />
      </Field>
      {seen && (
        <div className="space-y-3 rounded-lg bg-life-50 p-3 text-sm dark:bg-life-700">
          <p className="font-medium text-life-800 dark:text-life-50">{plural(seen.count, '{n} book found', '{n} books found')}{seen.skipped ? `, ${t('{n} lines with no title left out', { n: seen.skipped })}` : ''}.</p>
          <ul className="text-xs text-gray-600 dark:text-life-200">
            {seen.first.map((b, i) => <li key={i} className="truncate">{b.title}{b.creator ? `, ${b.creator}` : ''}{b.format ? ` · ${b.format}` : ''}</li>)}
            {seen.count > seen.first.length && <li>{t('and {n} more', { n: seen.count - seen.first.length })}</li>}
          </ul>
          <Field label={t('They are on')}>
            <select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })} className={inputClass}>
              {ON.filter(([value]) => value || seen.says_format > 0).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </Field>
          {seen.to_read > 0 && (
            <label className="min-h-11 flex items-start gap-2 text-gray-700 dark:text-life-100">
              <input type="checkbox" checked={form.to_read_as_wanted} onChange={(e) => setForm({ ...form, to_read_as_wanted: e.target.checked })} className="mt-1 accent-life-600" />
              <span>{t('The {n} on the to-read shelf are books I want, not ones I have', { n: seen.to_read })}</span>
            </label>
          )}
          {seen.dated > 0 && (
            <label className="min-h-11 flex items-start gap-2 text-gray-700 dark:text-life-100">
              <input type="checkbox" checked={form.log_read} onChange={(e) => setForm({ ...form, log_read: e.target.checked })} className="mt-1 accent-life-600" />
              <span>{t('Note the day each was read ({n} have one)', { n: seen.dated })}</span>
            </label>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        {seen ? <button type="button" disabled={busy} onClick={bring} className={buttonClass}>{busy ? t('Importing…') : t('Import {n}', { n: seen.count })}</button>
          : <button type="submit" disabled={busy || !text.trim()} className={seen ? quietButtonClass : buttonClass}>{busy ? t('Reading…') : t('Look it over')}</button>}
      </div>
    </form>
  );
}

/** Books (a list from Goodreads and the like), or, with `mixed`, a list of anything: films, music, games and books. */
export default function BookList({ mixed = false, type = 'film', ...rest }) {
  return mixed ? <MediaList type={type} onDone={rest.onDone} /> : <Books {...rest} />;
}
