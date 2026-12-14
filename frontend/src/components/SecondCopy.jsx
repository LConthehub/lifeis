import { useEffect, useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { dateLocale, t, said as sayIt } from '../lang.js';

const touch = 'min-h-[44px]';
const stamped = (at) => (at ? new Date(at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');

/**
 * Settings > Your data: a second backup copy, sent off this computer each night. Only the person in charge sees it,
 * and only on a Life Is someone hosts. Off until it is turned on. The passphrase and the app password are kept
 * locked on the computer and are never shown again.
 */
export default function SecondCopy() {
  const [s, setS] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ place: 'webdav', address: '', username: '', password: '', passphrase: '', again: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');

  useEffect(() => { axios.get('/api/backup-copy').then(({ data }) => setS(data)).catch(() => setS({ available: false })); }, []);
  if (!s || !s.available || !s.admin) return null;

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const open = () => {
    setError(''); setSaid('');
    setForm({ place: s.place ?? 'webdav', address: s.address ?? '', username: s.username ?? '', password: '', passphrase: '', again: '' });
    setEditing(true);
  };
  const run = async (what, work, done) => {
    setBusy(what); setError(''); setSaid('');
    try { await work(); if (done) setSaid(done); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); }
    setBusy('');
  };
  const save = (e) => {
    e.preventDefault();
    if (form.passphrase !== form.again) { setError(t("The two passphrases aren't the same")); return; }
    return run('save', async () => {
      const body = { place: form.place, passphrase: form.passphrase || null };
      if (form.place === 'webdav') Object.assign(body, { address: form.address, username: form.username, password: form.password || null });
      const { data } = await axios.put('/api/backup-copy', body);
      setS({ ...s, ...data }); setEditing(false);
    }, t('Saved. Press "Send a copy now" to try it.'));
  };
  const sendNow = () => run('send', async () => {
    const { data } = await axios.post('/api/backup-copy/send');
    setS({ ...s, ...data });
  });
  const turnOff = () => {
    if (!window.confirm(t('Turn off the second copy? Life Is forgets the passphrase and the app password. Copies already sent stay where they are.'))) return;
    run('off', async () => { const { data } = await axios.delete('/api/backup-copy'); setS({ ...s, ...data }); setEditing(false); }, t('Turned off.'));
  };

  const form_ = (
    <form onSubmit={save} className="mt-3 space-y-3" data-copy-form>
      {s.folder_offered && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium text-gray-800 dark:text-life-50">{t('Where the copy goes')}</legend>
          {[['webdav', t('A WebDAV folder (Nextcloud, for example)')], ['folder', t('A folder on a second drive of this computer')]].map(([value, label]) => (
            <label key={value} className={`flex items-center gap-3 text-sm text-gray-800 dark:text-life-50 ${touch}`}>
              <input type="radio" name="copy-place" checked={form.place === value} onChange={() => set({ place: value })} className="h-5 w-5 accent-life-600" />{label}
            </label>
          ))}
        </fieldset>
      )}
      {form.place === 'webdav' && (
        <>
          <Field label={t('Address of the WebDAV folder')}><input type="url" autoComplete="off" value={form.address} onChange={(e) => set({ address: e.target.value })} placeholder="https://cloud.example.com/remote.php/dav/files/you/Backups" className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('User name')}><input type="text" autoComplete="off" value={form.username} onChange={(e) => set({ username: e.target.value })} className={`${inputClass} ${touch}`} /></Field>
          <Field label={s.has_password ? t('App password (leave empty to keep the one saved)') : t('App password')}><input type="password" autoComplete="new-password" value={form.password} onChange={(e) => set({ password: e.target.value })} className={`${inputClass} ${touch}`} /></Field>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Make the folder first. Use an app password from your provider, not your main password.')}</p>
        </>
      )}
      <Field label={s.on ? t('Passphrase (leave empty to keep the one saved)') : t('Passphrase')}><input type="password" autoComplete="new-password" value={form.passphrase} onChange={(e) => set({ passphrase: e.target.value })} className={`${inputClass} ${touch}`} /></Field>
      <Field label={t('The passphrase again')}><input type="password" autoComplete="new-password" value={form.again} onChange={(e) => set({ again: e.target.value })} className={`${inputClass} ${touch}`} /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('At least 8 characters. Write it down somewhere safe. If you lose it, a copy cannot be opened, and nobody can open it for you.')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy !== ''} className={`${buttonClass} ${touch}`}>{s.on ? t('Save') : t('Turn on')}</button>
        {(s.on || editing) && <button type="button" onClick={() => { setEditing(false); setError(''); }} className={`${quietButtonClass} ${touch}`}>{t('Cancel')}</button>}
      </div>
    </form>
  );

  return (
    <div className="space-y-2 py-1" data-copy-card>
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('A second backup copy')}</h3>
        <span className={`rounded px-1.5 text-[11px] ${s.on ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`} data-copy-state>{s.on ? t('On') : t('Off')}</span>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('A copy of everything, kept somewhere other than this computer, so a broken drive does not take it all. Off until you turn it on. Only the person in charge can change it.')}</p>
      <p className="text-sm text-gray-600 dark:text-life-100"><span className="font-medium">{t('What it sends:')}</span> <span data-copy-sends>{sayIt(s.sends)}</span></p>

      {!s.on && form_}
      {s.on && !editing && (
        <div className="space-y-2" data-copy-on>
          <p className="text-sm text-gray-700 dark:text-life-100" data-copy-where>{s.place === 'webdav' ? t('Goes to {where}. User name: {username}. The app password and the passphrase are saved, locked, and are not shown again.', { where: s.address, username: s.username }) : s.place === 'folder' ? t('Goes to a folder on a second drive of this computer. The passphrase is saved, locked, and is not shown again.') : t('Goes to {where}. The passphrase is saved, locked, and is not shown again.', { where: s.address })}</p>
          <p className="text-sm text-gray-700 dark:text-life-100" data-copy-last>
            {!s.last_at ? t('No copy has been sent yet.') : s.last_ok ? t('The last copy went {when}. {note}', { when: stamped(s.last_at), note: sayIt(s.last_note ?? '') }) : t('The last try, {when}, did not work: {note}', { when: stamped(s.last_at), note: sayIt(s.last_note) ?? t('It did not work.') })}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== ''} onClick={sendNow} className={`${buttonClass} ${touch}`}>{busy === 'send' ? t('Sending…') : t('Send a copy now')}</button>
            <button type="button" disabled={busy !== ''} onClick={open} className={`${quietButtonClass} ${touch}`}>{t('Change it')}</button>
            <button type="button" disabled={busy !== ''} onClick={turnOff} className={`${quietButtonClass} ${touch}`}>{t('Turn it off')}</button>
          </div>
        </div>
      )}
      {s.on && editing && form_}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {said && <p role="status" className="text-sm text-gray-700 dark:text-life-100">{said}</p>}
    </div>
  );
}
