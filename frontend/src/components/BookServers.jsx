import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import AddToHomeLab, { useHomeLab } from './AddToHomeLab';
import { CopyLine } from './Copy';
import { rich } from './Rich';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { dateLocale, plural, said, t } from '../lang.js';

// What each book server asks for. The same words are in core/'s libraries.ts.
export const BOOK_SERVERS = {
  audiobookshelf: { name: 'Audiobookshelf', address: 'http://192.168.1.20:13378', key: 'API token', hint: 'In Audiobookshelf: Settings, then Users, then your user. Copy the API token.' },
  calibre: { name: 'Calibre', address: 'http://192.168.1.20:8080', login: true, optional: true, hint: 'In Calibre: Connect/share, then Start Content server. A username and password only if you have set it to ask for them.' },
  'calibre-web': { name: 'Calibre-Web', address: 'http://192.168.1.20:8083', login: true, hint: 'Your Calibre-Web username and password. Life Is reads its catalog at /opds, which that user must be allowed to see.' },
  kavita: { name: 'Kavita', address: 'http://192.168.1.20:5000', key: 'API key', hint: 'In Kavita: your user settings, then 3rd Party Clients (or API key / OPDS). Copy the API key.' },
  opds: { name: 'Another catalog (OPDS)', address: 'http://192.168.1.20:8080/opds/books', login: true, optional: true, hint: 'For Calibre, Komga, COPS and others: the address of a list of books, not of a menu. A username and password only if it asks for them.' },
};
const EVERY = [[0, 'Only when I ask'], [1, 'Every hour'], [6, 'Every 6 hours'], [24, 'Once a day'], [168, 'Once a week']];
const when = (stamp) => (stamp ? new Date(stamp).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : null);
export const bookServerName = (kind) => BOOK_SERVERS[kind]?.name ?? kind;

/** Book servers of your own, whose libraries are brought into Books, eBooks and Audiobooks and kept in step. */
export default function BookServers() {
  const [servers, setServers] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const lab = useHomeLab();
  const load =useCallback(() => { axios.get('/api/libraries').then(({ data }) => setServers(data)).catch(() => setServers([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (!servers) return null;
  const sync = async (s) => {
    setBusy(s.id);
    setMessage(null);
    try {
      const { data } = await axios.post(`/api/libraries/${s.id}/sync`);
      setServers(data.libraries);
      const parts = [t('{n} on {name}', { n: data.total, name: s.name }), data.added && t('{n} added', { n: data.added }), data.removed && t('{n} gone', { n: data.removed }), data.covers && t('{n} covers kept', { n: data.covers })].filter(Boolean);
      const joined = data.joined_parts > 0 ? ` ${t('Joined {parts} into {books}.', { parts: plural(data.joined_parts, '{n} part', '{n} parts'), books: plural(data.joined_books, '{n} book', '{n} books') })}` : '';
      setMessage({ ok: `${t('In step: {parts}.', { parts: parts.join(', ') })}${joined}` });
    } catch (err) {
      setMessage({ error: errorMessage(err, t("Couldn't sync")) });
      load();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="space-y-4" aria-labelledby="book-servers">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="book-servers" className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Book servers')}</h2>
        <button type="button" onClick={() => setEditing({})} className={buttonClass}>{t('+ Connect a book server')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-200">
        {t("Import your Calibre, Calibre-Web, Kavita or Audiobookshelf library, so every book you have is in one place: on the shelf, on a server, or both. Each one keeps a link that opens it on its server. Life Is only reads: nothing on the server is ever changed. Kindle, Apple Books and Google Play Books can't be read this way; for those, import a list from Books.")}
      </p>
      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50' : 'bg-red-50 text-red-700'}`}>{message.ok || message.error}</p>}
      {servers.length === 0 ? (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('No book servers connected.')}</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {servers.map((s) => (
            <section key={s.id} className={cardClass}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-life-800 dark:text-life-50">{s.name} {s.name !== bookServerName(s.kind) && <span className="text-xs font-normal text-gray-500 dark:text-life-300">{t(bookServerName(s.kind))}</span>}</h3>
                  <p className="truncate text-xs text-gray-500 dark:text-life-300">{s.url}</p>
                </div>
                <button type="button" onClick={() => setEditing(s)} aria-label={t('Edit {name}', { name: s.name })} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Edit')}</button>
              </div>
              <p className="mt-2 text-sm text-gray-700 dark:text-life-100">{t('{n} in the collection · {every}', { n: s.copies, every: t((EVERY.find(([h]) => h === s.every_hours) || EVERY[0])[1]).toLowerCase() })}</p>
              <p className={`text-xs ${s.last_ok === false ? 'text-red-600' : 'text-gray-500 dark:text-life-300'}`}>
                {s.last_sync_at ? (s.last_ok ? t('Synced {when}: {message}', { when: when(s.last_sync_at), message: said(s.last_message) }) : t('Tried {when}: {message}', { when: when(s.last_sync_at), message: said(s.last_message) })) : t('Not synced yet.')}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={busy === s.id} onClick={() => sync(s)} className={`${quietButtonClass} min-h-[44px]`}>{busy === s.id ? t('Syncing…') : t('Sync now')}</button>
                <AddToHomeLab lab={lab} name={s.name} url={s.url} icon={s.kind === 'audiobookshelf' ? 'music' : 'book'} />
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : t('Connect a book server')} onClose={() => setEditing(null)}>
          <BookServerForm server={editing} onDone={(data) => { setServers(data); setEditing(null); }} />
        </Modal>
      )}
    </section>
  );
}

function BookServerForm({ server, onDone }) {
  const [form, setForm] = useState({ kind: server.kind || 'audiobookshelf', url: server.url || '', key: '', username: '', password: '', name: server.name || '', every_hours: server.every_hours ?? 24, with_copies: false });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const needs = BOOK_SERVERS[form.kind];
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const body = { kind: form.kind, url: form.url, key: form.key || null, username: form.username || null, password: form.password || null, name: form.name || null, every_hours: Number(form.every_hours) };
    try {
      onDone((server.id ? await axios.put(`/api/libraries/${server.id}`, body) : await axios.post('/api/libraries', body)).data);
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save")));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    const what = form.with_copies ? t("Disconnect {name} and take what it imported out of the collection? Books you've logged or own another copy of stay.", { name: server.name })
      : t('Disconnect {name}? What it imported stays in the collection.', { name: server.name });
    if (!window.confirm(what)) return;
    try { onDone((await axios.delete(`/api/libraries/${server.id}`, { params: form.with_copies ? { with_copies: 1 } : {} })).data); } catch (err) { setError(errorMessage(err, t("Couldn't disconnect"))); }
  };
  const must = !server.id && !needs.optional;
  return (
    <form onSubmit={submit} className="space-y-3">
      {!server.id && (
        <Field label={t('What it is')}>
          <select value={form.kind} onChange={set('kind')} className={inputClass}>{Object.entries(BOOK_SERVERS).map(([id, s]) => <option key={id} value={id}>{t(s.name)}</option>)}</select>
        </Field>
      )}
      <Field label={t('Its address *')}><input required autoFocus={!server.id} type="url" value={form.url} onChange={set('url')} placeholder={needs.address} className={inputClass} /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">
        {rich(t('If it is on the same computer as Life Is, and Life Is runs in Docker, use {address} and its port: inside Docker, "localhost" means Life Is itself.'), { address: <code>http://host.docker.internal</code> })}
      </p>
      <CopyLine text="http://host.docker.internal" what={t('the Docker address')} />
      {needs.key ? (
        <Field label={server.id ? (needs.key === 'API token' ? t('A new API token (empty: keep the saved one)') : t('A new API key (empty: keep the saved one)')) : (needs.key === 'API token' ? t('Its API token *') : t('Its API key *'))}>
          <input required={must} type="password" autoComplete="off" value={form.key} onChange={set('key')} className={inputClass} />
        </Field>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={server.id ? t('Username (empty: keep)') : must ? t('Username *') : t('Username')}><input required={must} autoComplete="off" value={form.username} onChange={set('username')} className={inputClass} /></Field>
          <Field label={t('Password')}><input type="password" autoComplete="off" value={form.password} onChange={set('password')} className={inputClass} /></Field>
        </div>
      )}
      <p className="text-xs text-gray-500 dark:text-life-300">{t(needs.hint)} {t('It is stored locked on this computer and is never shown again.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Keep in step')}>
          <select value={form.every_hours} onChange={set('every_hours')} className={inputClass}>{EVERY.map(([hours, label]) => <option key={hours} value={hours}>{t(label)}</option>)}</select>
        </Field>
        <Field label={t('What to call it')}><input value={form.name} onChange={set('name')} placeholder={t(needs.name)} className={inputClass} /></Field>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {server.id ? (
          <span className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">{t('Disconnect')}</button>
            <label className="min-h-11 flex items-center gap-1 text-xs text-gray-600 dark:text-life-200">
              <input type="checkbox" checked={form.with_copies} onChange={(e) => setForm({ ...form, with_copies: e.target.checked })} className="accent-life-600" /> {t('and take what it imported out of the collection')}
            </label>
          </span>
        ) : <span />}
        <button type="submit" disabled={saving} className={buttonClass}>{saving ? t('Checking…') : server.id ? t('Save') : t('Connect')}</button>
      </div>
    </form>
  );
}
