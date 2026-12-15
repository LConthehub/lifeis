import { useEffect, useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, errorMessage } from './ui';
import { dateLocale, t } from '../lang.js';

/**
 * Settings > Your data: putting a backup file (.lifeis) back on a Life Is someone hosts. Only the admin sees it. It says
 * plainly that it replaces what is here, asks for the admin's password again, and the server saves a copy of what is
 * here first. All of it or none of it.
 */
export default function RestoreBackup() {
  const [on, setOn] = useState(null);
  const [file, setFile] = useState(null);
  const [passphrase, setPassphrase] = useState('');
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => { axios.get('/api/backup/restore').then(({ data }) => setOn(Boolean(data.available && data.admin))).catch(() => setOn(false)); }, []);
  if (!on) return null;

  const send = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = '';
      for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      const { data } = await axios.post('/api/backup/restore', { file: btoa(text), passphrase, password });
      setDone(data);
      setPassphrase(''); setPassword(''); setFile(null); setSure(false);
    } catch (err) { setError(errorMessage(err, t("Couldn't put that backup back. Nothing was changed."))); }
    setBusy(false);
  };

  const when = (iso) => (iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');

  return (
    <div data-restore-backup className="space-y-3">
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Put back a backup file (it ends in .lifeis), such as a copy from your nightly second copy. This replaces everything in this Life Is with what the file holds: people, sign-ins and everything added since the file was made.')}</p>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('First, Life Is saves a copy of what is here now in the data folder, under before-restore, locked with the same passphrase. It is all or nothing: if anything goes wrong, nothing is changed.')}</p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-restore-signout>{t('Everyone is signed out afterward, you too. Sign in again with a name that is in the file. Anyone turned off here stays turned off.')}</p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-restore-access>{t('Keys, AI connections, webhooks, shared links and passkeys in the file work only if they were working here just before. The rest are switched off and have to be made again. On a new Life Is, that is all of them.')}</p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-restore-secrets>{t("Saved keys and passwords for mail, single sign-on and other services open only with this computer's key file, which a backup doesn't hold.")} {t("On a different computer, enter them again. Two-step codes from an app won't work there: use a recovery code.")}</p>
      {done ? (
        <p role="status" data-restore-done className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50">
          {t('Put back the backup made {when}. A copy of what was here is saved as {name}. Everyone is signed out: sign in again.', { when: when(done.made_at), name: done.safety_copy })}
          {done.signin_as && <> {t('Sign in as {name} with the password you just typed.', { name: done.signin_as })}</>}
        </p>
      ) : (
        <form onSubmit={send} className="space-y-3">
          <Field label={t('The backup file')}><input type="file" required accept=".lifeis" onChange={(e) => setFile(e.target.files[0] ?? null)} className="block min-h-[44px] w-full text-sm file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-life-200 file:bg-card file:px-3 file:text-sm file:text-life-700" /></Field>
          <Field label={t('Its passphrase')}><input type="password" required autoComplete="off" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
          <Field label={t('Your password, to be sure it is you')}><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-1 h-5 w-5 accent-life-600" />
            <span>{t('I understand this replaces everything in this Life Is.')}</span>
          </label>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button type="submit" disabled={busy || !sure || !file || !passphrase || !password} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Putting it back…') : t('Replace everything with this backup')}</button>
        </form>
      )}
    </div>
  );
}
