import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import AddToHomeLab, { useHomeLab } from '../components/AddToHomeLab';
import BookServers from '../components/BookServers';
import { CopyLine } from '../components/Copy';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from '../components/ui';
import { dateLocale, plural, said, t } from '../lang.js';
import { rich } from '../components/Rich';

const KINDS = [['jellyfin', 'Jellyfin'], ['emby', 'Emby']];
const EVERY = [[0, 'Only when I ask'], [1, 'Every hour'], [6, 'Every 6 hours'], [24, 'Once a day'], [168, 'Once a week']];
const kindName = (kind) => (KINDS.find(([id]) => id === kind) || ['', kind])[1];
const when = (stamp) => (stamp ? new Date(stamp).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : null);

/** The media servers whose libraries are brought into the collection, and kept in step. */
export default function Servers() {
  const [servers, setServers] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const lab = useHomeLab();
  const load =useCallback(() => { axios.get('/api/connections').then(({ data }) => setServers(data)).catch(() => setServers([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (!servers) return null;
  const sync = async (s) => {
    setBusy(s.id);
    setMessage(null);
    try {
      const { data } = await axios.post(`/api/connections/${s.id}/sync`);
      setServers(data.connections);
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Connections')}</h1>
          <p className="text-sm text-gray-600 dark:text-life-200">{t('Your book and media servers')}</p>
        </div>
        <button type="button" onClick={() => setEditing({})} className={buttonClass}>{t('+ Connect a server')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-200">
        {t('Import your Jellyfin or Emby library into the collection, beside your tapes, discs, records and books. A film you also own on disc becomes one title with both copies. Life Is only reads from the server: nothing on it is ever changed.')}
      </p>
      <p className="text-sm text-gray-600 dark:text-life-200">
        {rich(t('To see everything Life Is can reach outside, and to turn any of it off, open {link}.'), { link: <Link to="/settings/connections" className="underline">{t('Connections in Settings')}</Link> })}
      </p>
      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50' : 'bg-red-50 text-red-700'}`}>{message.ok || message.error}</p>}
      {servers.length === 0 ? (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('No servers connected.')}</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {servers.map((s) => (
            <section key={s.id} className={cardClass}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-life-800 dark:text-life-50">{s.name} <span className="text-xs font-normal text-gray-500 dark:text-life-300">{kindName(s.kind)}</span></h2>
                  <p className="truncate text-xs text-gray-500 dark:text-life-300">{s.url}</p>
                </div>
                <button type="button" onClick={() => setEditing(s)} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Edit')}</button>
              </div>
              <p className="mt-2 text-sm text-gray-700 dark:text-life-100">{t('{n} in the collection · {every}', { n: s.copies, every: t((EVERY.find(([h]) => h === s.every_hours) || EVERY[0])[1]).toLowerCase() })}</p>
              <p className={`text-xs ${s.last_ok === false ? 'text-red-600' : 'text-gray-500 dark:text-life-300'}`}>
                {s.last_sync_at ? (s.last_ok ? t('Synced {when}: {message}', { when: when(s.last_sync_at), message: said(s.last_message) }) : t('Tried {when}: {message}', { when: when(s.last_sync_at), message: said(s.last_message) })) : t('Not synced yet.')}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={busy === s.id} onClick={() => sync(s)} className={`${quietButtonClass} min-h-[44px]`}>{busy === s.id ? t('Syncing…') : t('Sync now')}</button>
                <AddToHomeLab lab={lab} name={s.name} url={s.url} icon="media" />
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : t('Connect a media server')} onClose={() => setEditing(null)}>
          <ServerForm server={editing} onDone={(data) => { setServers(data); setEditing(null); }} />
        </Modal>
      )}
      <hr className="border-life-100 dark:border-life-700" />
      <BookServers />
    </div>
  );
}

function ServerForm({ server, onDone }) {
  const [form, setForm] = useState({ kind: server.kind || 'jellyfin', url: server.url || '', secret: '', name: server.name || '', every_hours: server.every_hours ?? 6, with_copies: false });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const product = kindName(form.kind);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const body = { kind: form.kind, url: form.url, secret: form.secret || null, name: form.name || null, every_hours: Number(form.every_hours) };
    try {
      onDone((server.id ? await axios.put(`/api/connections/${server.id}`, body) : await axios.post('/api/connections', body)).data);
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save")));
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    const what = form.with_copies ? t("Disconnect {name} and take what it imported out of the collection? Titles you've logged or own another copy of stay.", { name: server.name })
      : t('Disconnect {name}? What it imported stays in the collection.', { name: server.name });
    if (!window.confirm(what)) return;
    try { onDone((await axios.delete(`/api/connections/${server.id}`, { params: form.with_copies ? { with_copies: 1 } : {} })).data); } catch (err) { setError(errorMessage(err, t("Couldn't disconnect"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {!server.id && (
        <Field label={t('What it is')}>
          <select value={form.kind} onChange={set('kind')} className={inputClass}>{KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </Field>
      )}
      <Field label={t('Its address *')}><input required autoFocus={!server.id} type="url" value={form.url} onChange={set('url')} placeholder="http://192.168.1.20:8096" className={inputClass} /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">
        {t('If {product} is on the same computer as Life Is, and Life Is runs in Docker, use the address below: inside Docker, "localhost" means Life Is itself.', { product })}
      </p>
      <CopyLine text="http://host.docker.internal:8096" what={t('the Docker address')} />
      <Field label={server.id ? t('A new key (empty: keep the saved one)') : t('A key *')}>
        <input required={!server.id} type="password" autoComplete="off" value={form.secret} onChange={set('secret')} className={inputClass} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300">
        {t('In {product}: Dashboard, then API Keys, then the + button. The key is stored locked on this computer and is never shown again.', { product })}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Keep in step')}>
          <select value={form.every_hours} onChange={set('every_hours')} className={inputClass}>{EVERY.map(([hours, label]) => <option key={hours} value={hours}>{t(label)}</option>)}</select>
        </Field>
        <Field label={t('What to call it')}><input value={form.name} onChange={set('name')} placeholder={t("The server's own name")} className={inputClass} /></Field>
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
