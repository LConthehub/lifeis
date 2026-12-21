import { useEffect, useState } from 'react';
import { Field, inputClass, buttonClass, quietButtonClass } from '../components/ui';
import Icon from '../components/Icon';
import { findLifeIs, tidyAddress, unlocked } from './remote.js';
import { PRICE, TRIAL_DAYS } from '../../../core/src/access.ts';
import { LANGUAGES, dateLocale, language, setLanguage, t } from '../lang.js';

const quietLink = 'min-h-[44px] text-sm text-life-700 underline dark:text-life-200';

/**
 * The first thing the app shows, once. Most people press Start and keep Life Is on the phone. Someone with a
 * backup from another phone brings it back here, and someone who hosts their own Life Is links to it from the
 * small line underneath. It can be changed later in Settings; neither choice touches what the other holds.
 *
 * `onBringBack(file, passphrase, sure)` puts a backup on this phone. It answers `{ holds: true }`, changing
 * nothing, when the phone already holds a Life Is and `sure` was not given.
 *
 * `hasOldData` is true when "Start fresh" left a database on the phone; `onUseOldData()` takes it back.
 *
 * `findCarried()` answers the backup this phone's own backup brought across from an old phone, if there is one
 * (`{ file, made }`). Then the first thing offered is to bring that one back: only its passphrase is asked.
 */
const madeOn = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric' }) : null);

export default function Welcome({ onChosen, onBringBack, findCarried, hasOldData = false, onUseOldData }) {
  const [view, setView] = useState('start'); // 'start' | 'backup' | 'server'
  const [address, setAddress] = useState('');
  const [file, setFile] = useState(null);
  const [pass, setPass] = useState('');
  const [holds, setHolds] = useState(false);
  const [carried, setCarried] = useState(null);
  useEffect(() => { findCarried?.().then((found) => { if (found) setCarried(found); }).catch(() => {}); }, []);
  const using = carried && !file;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  let plain = false;
  try { plain = unlocked(tidyAddress(address)); } catch { /* not an address yet */ }
  const show = (next) => { setView(next); setError(''); setHolds(false); setPass(''); setFile(null); };

  const link = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const server = tidyAddress(address);
      await findLifeIs(server);
      await onChosen({ kind: 'server', address: server });
    } catch (problem) { setError(problem.message); setBusy(false); }
  };

  const bringBack = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const done = await onBringBack(file ?? carried.file, pass, holds, !file);
      if (done?.holds) { setHolds(true); setBusy(false); }
    } catch (problem) { setError(problem?.response?.data?.detail ?? problem.message ?? t("Couldn't bring that backup back")); setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-card/95 p-6 shadow-xl ring-1 ring-white/40 backdrop-blur dark:bg-life-900/90 dark:ring-life-700">
        <div className="flex items-center gap-3">
          <img src="/mark-tan-192.png" alt="" className="h-12 w-12 dark:hidden" /><img src="/mark-192.png" alt="" className="hidden h-12 w-12 dark:block" />
          <div>
            <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">Life Is</h1>
            <p className="text-xs text-gray-500 dark:text-life-200">{view === 'backup' ? t('Bring a backup back') : view === 'server' ? t('A Life Is you host') : t('Your home, kept on your phone')}</p>
          </div>
        </div>

        {view === 'start' && (
          <div className="space-y-3">
            <div role="group" aria-label={t('Language')} className="flex gap-2" data-language-choice>
              {LANGUAGES.slice(0, 2).map(([code, name]) => (
                <button key={code} type="button" lang={code} aria-pressed={language === code} onClick={() => { if (language !== code) setLanguage(code); else { try { window.localStorage.setItem('lifeis.language', code); } catch { /* blocked */ } } }} className={`min-h-[44px] flex-1 rounded-full px-4 text-sm font-medium ${language === code ? 'bg-life-600 text-white dark:ring-1 dark:ring-life-400' : 'border border-life-300 text-life-700 hover:bg-life-50 dark:border-life-600 dark:text-life-100 dark:hover:bg-life-800'}`}>{name}</button>
              ))}
            </div>
            <p className="text-sm text-gray-600 dark:text-life-100">{t('Everything stays on this phone, locked with a key only this phone holds. No account, no password, and nothing sent anywhere.')}</p>
            <p className="text-sm text-gray-600 dark:text-life-100" data-cost>{t('Some parts are free to try for {days} days. One payment of {price} unlocks them for good.', { days: TRIAL_DAYS, price: PRICE })}</p>
            {carried && (
              <div className="space-y-2 rounded-xl bg-life-50 p-3 dark:bg-life-800" data-carried>
                <p className="text-sm text-life-800 dark:text-life-50">{madeOn(carried.made) ? t("Your Life Is backup from {date} came across with this phone's own backup.", { date: madeOn(carried.made) }) : t("Your Life Is backup came across with this phone's own backup.")}</p>
                <button type="button" onClick={() => show('backup')} className={`${buttonClass} min-h-[48px] w-full justify-center text-base`}>{t('Bring it back')}</button>
              </div>
            )}
            <button type="button" onClick={() => onChosen({ kind: 'device' })} className={`${carried ? quietButtonClass : `${buttonClass} text-base`} min-h-[48px] w-full justify-center`}><Icon of="phone" /> {carried ? t('Start fresh on this phone') : t('Start on this phone')}</button>
            {!carried && <button type="button" onClick={() => show('backup')} className={`${quietButtonClass} min-h-[48px] w-full justify-center`}>{t('I have a backup')}</button>}
            {hasOldData && <button type="button" onClick={() => onUseOldData?.().catch((problem) => setError(problem.message))} className={`${quietButtonClass} min-h-[48px] w-full justify-center`} data-use-old-data>{t('Use my old data again')}</button>}
            {hasOldData && <p className="text-center text-xs text-gray-600 dark:text-life-100">{t('What you add before switching stays on this phone, and you can switch back to it. The two are not combined.')}</p>}
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
            <div className="text-center"><button type="button" onClick={() => show('server')} className={quietLink}>{t('I host my own Life Is')}</button></div>
          </div>
        )}

        {view === 'backup' && (
          <form onSubmit={bringBack} className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-life-100">{carried ? (madeOn(carried.made) ? t('Type the passphrase you chose for your weekly backups. The backup from {date} is already on this phone. It is opened here and sent nowhere.', { date: madeOn(carried.made) }) : t('Type the passphrase you chose for your weekly backups. The backup is already on this phone. It is opened here and sent nowhere.')) : t('Choose the backup file you saved from your other phone (its name ends in .lifeis) and type its passphrase. It is opened here and sent nowhere.')}</p>
            <Field label={carried ? t('A different backup file (only if you want another one)') : t('The backup file')}><input type="file" required={!carried} onChange={(e) => { setFile(e.target.files[0] ?? null); setHolds(false); }} className="block min-h-[44px] w-full text-sm file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-life-200 file:bg-card file:px-3 file:text-sm file:text-life-700" /></Field>
            <Field label={t('Its passphrase')}><input type="password" required autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} className={inputClass} /></Field>
            {holds && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="alert">{t("This phone already holds a Life Is. Bringing the backup back replaces it: what is here now, and isn't in the backup, will be gone.")}</p>}
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
            <div className="flex justify-between gap-2">
              <button type="button" onClick={() => show('start')} className={`${quietButtonClass} min-h-[44px]`}>{t('Back')}</button>
              <button type="submit" disabled={busy || (!file && !using)} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Bringing it back…') : holds ? t('Replace what is here') : t('Bring it back')}</button>
            </div>
          </form>
        )}

        {view === 'server' && (
          <form onSubmit={link} className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-life-100">{t('You run Life Is on a computer of your own. This phone signs in to it and shows what it holds, the same as its web page does.')}</p>
            <Field label={t('The address of your Life Is')}>
              <input required autoFocus inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t('lifeis.example.org  or  http://192.168.1.20:8020')} className={inputClass} />
            </Field>
            <p className="text-xs text-gray-500 dark:text-life-300">{t('The address you open it at in a browser. This phone will talk to that address and no other.')}</p>
            {plain && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t("That address starts with http, not https, so what travels between this phone and it isn't locked. That's fine on your own home network. Don't use it over the internet or on someone else's Wi-Fi.")}</p>}
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
            <div className="flex justify-between gap-2">
              <button type="button" onClick={() => show('start')} className={`${quietButtonClass} min-h-[44px]`}>{t('Back')}</button>
              <button type="submit" disabled={busy} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Looking for it…') : t('Connect')}</button>
            </div>
          </form>
        )}

        {view !== 'backup' && <p className="text-xs text-gray-500 dark:text-life-300">{t('You can change this later in Settings. Changing it moves nothing: what is on the phone stays on the phone, and what is on your server stays there.')}</p>}
      </div>
    </div>
  );
}
