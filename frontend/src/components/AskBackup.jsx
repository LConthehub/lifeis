import { useEffect, useState } from 'react';
import { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { noteCopyMade } from './YourFiles';
import { onDevice } from '../where';
import { t } from '../lang.js';

/**
 * On Home, once, about a week after Life Is started keeping things on this phone and once something is saved: one card
 * that offers weekly backups. Yes goes through the same code and the same passphrase step as Settings
 * (device/autoBackup.js; the passphrase is typed here, handed to it, and kept only where it keeps it), and then offers
 * "Save a copy somewhere else", which hands the locked file to the phone's share sheet (device/handOver.js).
 * Never shown when a weekly backup is already on, never on a Life Is the person hosts, and never again after the
 * card has been shown once, whichever answer is given.
 */
const SINCE = 'lifeis.offer.since';
const ASKED = 'lifeis.offer.backup';
const WEEK = 7 * 86400000;
const touch = 'min-h-[44px]';
const pad = (n) => String(n).padStart(2, '0');
const dayName = (when) => `life-is-backup-${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}.lifeis`;
const read = (key) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { window.localStorage.setItem(key, value); } catch { /* it may be asked again */ } };

/** Whether the summary Home was given holds anything the person saved. */
export const hasSomething = (s) => Boolean(s && (s.things?.total > 0 || s.kitchen?.to_buy > 0 || s.upkeep?.length > 0 || s.projects?.length > 0
  || s.collection?.total > 0 || s.days?.some((d) => d.entries?.length > 0) || s.coming?.lines?.length > 0 || s.coming?.upkeep?.length > 0 || s.kitchen?.meals?.length > 0));

export default function AskBackup({ summary }) {
  const [phase, setPhase] = useState(null);      // null (not shown), 'offer', 'pass', 'on'
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const auto = () => import('../device/autoBackup.js');

  const something = hasSomething(summary);
  useEffect(() => {
    if (!onDevice()) return undefined;
    if (!read(SINCE)) write(SINCE, new Date().toISOString());
    if (phase !== null || !something || read(ASKED) === '1') return undefined;
    const began = Date.parse(read(SINCE));
    if (Number.isNaN(began) || Date.now() - began < WEEK) return undefined;
    let live = true;
    (async () => {
      try {
        if ((await (await auto()).autoBackupState()).on) return;
        if (!live) return;
        write(ASKED, '1');
        setPhase('offer');
      } catch { /* no card: the offer is only a help */ }
    })();
    return () => { live = false; };
  }, [something, phase]);

  if (!onDevice() || phase === null) return null;
  const close = () => { setPhase(null); setPass(''); setAgain(''); setSaid(''); setError(''); write(ASKED, '1'); };
  const run = async (what, work) => {
    setBusy(what); setError('');
    try { await work(); } catch (err) { setError(errorMessage(err, err?.message || t("That didn't work. Try again."))); }
    setBusy('');
  };
  const turnOn = (e) => {
    e.preventDefault();
    if (pass !== again) { setError(t("The two passphrases aren't the same")); return; }
    run('on', async () => {
      await (await auto()).turnOnAutoBackup(pass);
      setPass(''); setAgain('');
      setPhase('on');
    });
  };
  const copyOut = () => run('copy', async () => {
    const bytes = await (await auto()).makeAutoBackup();
    const { handOver } = await import('../device/handOver.js');
    const name = dayName(new Date());
    if (await handOver(bytes, name)) {
      setSaid(t('Made {name}. Keep it wherever you like; without the passphrase it is unreadable.', { name }));
      await noteCopyMade();
    }
  });

  return (
    <section className={cardClass} aria-label={t('Back up your data')} data-ask-backup={phase}>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Back up your data')}</h2>
      {phase === 'offer' && (
        <>
          <p className="mt-1 text-sm text-gray-700 dark:text-life-100">{t('Life Is can make a locked copy each week. Save one somewhere else in case this phone is lost.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setPhase('pass')} className={`${buttonClass} ${touch}`} data-ask-backup-yes>{t('Yes, turn on weekly backups')}</button>
            <button type="button" onClick={close} className={`${quietButtonClass} ${touch}`} data-ask-backup-no>{t('No thanks')}</button>
          </div>
        </>
      )}
      {phase === 'pass' && (
        <form onSubmit={turnOn} className="mt-2 space-y-3">
          <Field label={t('A passphrase for your weekly backups')}><input type="password" required minLength={8} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} className={inputClass} /></Field>
          <Field label={t('The same passphrase once more')}><input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputClass} /></Field>
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('Write the passphrase down somewhere safe. A new phone will ask for it, and nobody, including whoever made Life Is, can open a backup without it.')}</p>
          <div className="flex justify-end gap-2"><button type="button" onClick={close} className={`${quietButtonClass} ${touch}`}>{t('Cancel')}</button><button type="submit" disabled={busy === 'on'} className={`${buttonClass} ${touch}`}>{busy === 'on' ? t('Making the first one…') : t('Turn on')}</button></div>
        </form>
      )}
      {phase === 'on' && (
        <>
          <p className="mt-1 text-sm text-gray-700 dark:text-life-100">{t('Weekly backups are on, and the first one is made.')}</p>
          <p className="mt-1 text-sm text-gray-700 dark:text-life-100">{t("The copy is locked with your passphrase and can't be opened without it. Life Is doesn't send it anywhere itself.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={copyOut} disabled={busy === 'copy'} className={`${buttonClass} ${touch}`} data-ask-backup-copy>{busy === 'copy' ? t('Locking it…') : t('Save a copy somewhere else')}</button>
            <button type="button" onClick={close} className={`${quietButtonClass} ${touch}`}>{t('Done')}</button>
          </div>
        </>
      )}
      {said && <p className="mt-2 break-words rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50" role="status">{said}</p>}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}
