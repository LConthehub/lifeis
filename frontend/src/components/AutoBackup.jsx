import { useEffect, useState } from 'react';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { noteCopyMade } from './YourFiles';
import { plural, t } from '../lang.js';
import { onApple } from '../where';

const touch = 'min-h-[44px]';
const pad = (n) => String(n).padStart(2, '0');
const dayName = (when) => `life-is-backup-${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}.lifeis`;

function ago(iso) {
  const then = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? t('today') : days === 1 ? t('yesterday') : plural(days, '{n} day ago', '{n} days ago');
}

/**
 * On the device: a backup that makes itself each week (device/autoBackup.js). The passphrase is chosen once and
 * the phone remembers it; the file stays on the phone, and a copy goes somewhere else with one tap, no typing.
 *
 * On an iPhone or iPad the words differ: Apple's own backup takes everything the app keeps (the locked database too), so
 * there is no "let it carry one file" switch to offer, and the app's Documents folder is not one a person can open.
 */
export default function AutoBackup() {
  const [s, setS] = useState(null);
  const [asking, setAsking] = useState(false);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(null);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const auto = () => import('../device/autoBackup.js');
  const load = async () => setS(await (await auto()).autoBackupState());
  useEffect(() => { load().catch(() => {}); }, []);
  if (!s) return null;

  const run = async (what, work) => {
    setBusy(what); setError(''); setSaid('');
    try { await work(); } catch (err) { setError(errorMessage(err, err?.message || t("That didn't work. Try again."))); }
    setBusy('');
  };
  const turnOn = (e) => {
    e.preventDefault();
    if (pass !== again) { setError(t("The two passphrases aren't the same")); return; }
    run('on', async () => {
      await (await auto()).turnOnAutoBackup(pass);
      setAsking(false); setPass(''); setAgain('');
      setSaid(t('Weekly backups are on, and the first one is made.'));
      await load();
    });
  };
  const turnOff = () => run('off', async () => {
    await (await auto()).turnOffAutoBackup();
    setShown(null);
    setSaid(t('Weekly backups are off, and this phone has forgotten the passphrase. The backups already made are still on the phone.'));
    await load();
  });
  const copyOut = () => run('copy', async () => {
    const bytes = await (await auto()).makeAutoBackup();
    const { handOver } = await import('../device/handOver.js');
    const name = dayName(new Date());
    if (await handOver(bytes, name)) {
      setSaid(t('Made {name}. Keep it wherever you like; without the passphrase it is unreadable.', { name }));
      await noteCopyMade();
    }
    await load();
  });
  const carry = (on) => run('carry', async () => {
    await (await auto()).setCarried(on);
    setSaid(on ? t("On. The newest weekly backup is now where this phone's own backup picks it up.") : t("Off. The file is taken back out, so this phone's own backup stops carrying it. A copy it already took may stay there until its next backup."));
    await load();
  });
  const show = () => run('show', async () => setShown(shown === null ? await (await auto()).rememberedPassphrase() : null));

  const apple = onApple();
  const when = s.last ? ago(s.last) : t('not yet');
  const lastLine = s.where === 'documents' && !apple
    ? t('On. Last one made {when}, in Documents, in the folder Life Is. The newest two are kept. Before an update changes what this phone holds, one more is made beside them (life-is-before-update).', { when })
    : s.where === 'app' || (apple && s.where)
      ? t("On. Last one made {when}, in the app's own storage on this phone. The newest two are kept. Before an update changes what this phone holds, one more is made beside them (life-is-before-update).", { when })
      : t('On. Last one made {when}. The newest two are kept. Before an update changes what this phone holds, one more is made beside them (life-is-before-update).', { when });

  return (
    <div className="mt-4 border-t border-life-100 pt-4 dark:border-life-700" data-auto-backup={s.on ? 'on' : 'off'}>
      <h3 className="font-semibold text-life-800 dark:text-life-50">{t('A backup every week, by itself')}</h3>
      {!s.on && !asking && (
        <>
          <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{apple ? t("Choose a passphrase once and this device remembers it, locked away. Each week Life Is makes a fresh backup and keeps it in the app's own storage. Life Is sends it nowhere.") : t("Choose a passphrase once and this phone remembers it, locked away. Each week Life Is makes a fresh backup and puts it in this phone's Documents, in a folder called Life Is. Life Is sends it nowhere.")}</p>
          <div className="mt-3"><button type="button" onClick={() => { setAsking(true); setError(''); setSaid(''); }} className={`${buttonClass} ${touch}`}>{t('Turn on weekly backups')}</button></div>
        </>
      )}
      {!s.on && asking && (
        <form onSubmit={turnOn} className="mt-2 space-y-3">
          <Field label={t('A passphrase for your weekly backups')}><input type="password" required minLength={8} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} className={inputClass} /></Field>
          <Field label={t('The same passphrase once more')}><input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputClass} /></Field>
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('Write the passphrase down somewhere safe. A new phone will ask for it, and nobody, including whoever made Life Is, can open a backup without it.')}</p>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setAsking(false)} className={`${quietButtonClass} ${touch}`}>{t('Cancel')}</button><button type="submit" disabled={busy === 'on'} className={`${buttonClass} ${touch}`}>{busy === 'on' ? t('Making the first one…') : t('Turn on')}</button></div>
        </form>
      )}
      {s.on && (
        <>
          <p className="mt-1 text-sm text-gray-800 dark:text-life-50" data-auto-last>{lastLine}</p>
          {s.problem && <p className="mt-1 text-sm text-red-600" role="alert">{t("The last try didn't work: {problem}", { problem: s.problem })}</p>}
          <p className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{apple ? t('These stay on this device, and in its own backup if you have that on. Save a copy somewhere else now and then: it takes one tap, with nothing to type.') : t('These stay on this phone, so they are lost if the phone is. Save a copy somewhere else now and then: it takes one tap, with nothing to type.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={copyOut} disabled={busy === 'copy'} className={`${buttonClass} ${touch}`}>{busy === 'copy' ? t('Locking it…') : t('Save a copy somewhere else')}</button>
            <button type="button" onClick={show} className={`${quietButtonClass} ${touch}`}>{shown === null ? t('Show the passphrase') : t('Hide the passphrase')}</button>
            <button type="button" onClick={turnOff} disabled={busy === 'off'} className={`${quietButtonClass} ${touch}`}>{t('Turn off')}</button>
          </div>
          {apple && (
            <div className="mt-4 rounded-lg border border-life-100 p-3 dark:border-life-700" data-apple-backup>
              <p className="text-sm font-medium text-gray-800 dark:text-life-50">{t("Apple's own backup")}</p>
              <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t("If iCloud Backup is on for this device, or you back it up to a computer, Life Is goes with it: everything here, locked, and these weekly backups. A new device may not be able to open it from there, so don't count on that alone: keep your passphrase and save a copy somewhere else too. To leave Life Is out of iCloud, turn it off in the device's iCloud settings, under Backups. Life Is itself sends nothing.")}</p>
            </div>
          )}
          {!apple && <div className="mt-4 rounded-lg border border-life-100 p-3 dark:border-life-700" data-carry={s.carry ? 'on' : 'off'}>
            <label className={`flex ${touch} items-start gap-3 text-sm text-gray-800 dark:text-life-50`}>
              <input type="checkbox" checked={s.carry} disabled={busy === 'carry'} onChange={(e) => carry(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
              <span className="font-medium">{t("Let this phone's own backup carry it")}</span>
            </label>
            <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t("Off unless you check it. When it is on, this phone's own backup (Google's, on an Android phone, if backup is on in the phone's settings) takes your newest weekly backup to your own account there, about once a day on Wi-Fi, and brings it back to a new phone. That one file is all it takes. It is locked with your passphrase, so whoever holds it can't read it. Life Is itself still sends nothing.")}</p>
            {s.carry && s.too_large && <p className="mt-1 text-sm text-red-600" role="alert">{t("Your backup is now over 24 MB, more than a phone's own backup will take from one app. It is not being carried. Save a copy somewhere else instead.")}</p>}
          </div>}
          {shown !== null && <p className="mt-2 break-all rounded-lg bg-life-50 px-3 py-2 font-mono text-sm text-life-800 dark:bg-life-800 dark:text-life-50" data-auto-passphrase>{shown}</p>}
        </>
      )}
      {said && <p className="mt-2 break-words rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50" role="status">{said}</p>}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}
