import { useEffect, useState } from 'react';
import { storeName, unlockTools } from '../where';
import { buttonClass, quietButtonClass, inputClass } from './ui';
import { t } from '../lang.js';

const WINDOWS_PRICE = '$5';
const tell = () => window.dispatchEvent(new Event('lifeis-access'));
const small = 'mt-2 text-xs text-gray-600 dark:text-life-100';
const said = 'mt-2 text-sm text-life-800 dark:text-life-50';

/**
 * On the phone: "Unlock Life Is" and "Restore my purchase". On the Windows version: the PC number and a field
 * for the code from the phone. On a hosted Life Is nothing shows (it is free there). Tells the rest of the page
 * to look again (the 'lifeis-access' event) once the answer changes.
 */
export default function UnlockButtons({ price }) {
  const tools = unlockTools();
  if (!tools) return null;
  if (tools.mode() === 'windows') return <WindowsCode tools={tools} />;
  if (!tools.available()) return null;
  return <PhoneButtons tools={tools} price={price} />;
}

function PhoneButtons({ tools, price }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const run = (what) => async () => {
    setBusy(true); setNote('');
    const got = await tools[what]();
    setBusy(false);
    tell();
    if (got.problem) setNote(`${got.problem} ${t('Nothing was changed.')}`);
    else if (what === 'buy') setNote(got.bought ? t('Life Is is unlocked on this phone. Thank you.') : t('The purchase was not finished. Nothing was charged.'));
    else setNote(got.unlocked ? t('Your purchase is back. Life Is is unlocked on this phone.') : t('No purchase of Life Is was found with {store} for this account.', { store: t(storeName()) }));
  };
  return (
    <div data-unlock-buttons className="mt-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={run('buy')} className={`${buttonClass} min-h-[44px]`}>{t('Unlock Life Is')}</button>
        <button type="button" disabled={busy} onClick={run('restore')} className={`${quietButtonClass} min-h-[44px]`}>{t('Restore my purchase')}</button>
      </div>
      <p className={small}>
        {price
          ? t('{price}, once, through {store}. It unlocks Life Is on this phone. No account needed, and nothing about you is sent by Life Is. Bought it before, on this phone or another? Restore it.', { price, store: t(storeName()) })
          : t('One purchase, through {store}. It unlocks Life Is on this phone. No account needed, and nothing about you is sent by Life Is. Bought it before, on this phone or another? Restore it.', { store: t(storeName()) })}
      </p>
      {note && <p role="status" data-unlock-said className={said}>{note}</p>}
    </div>
  );
}

/**
 * On the iPhone, before the trial: "Start free trial", the App Store's own sheet for the free "14-day Trial" item
 * (unlock.js). Shown only where the answer from /api/access says `claim` and the trial has not started. Nothing is charged.
 */
export function StartTrialButton({ access }) {
  const tools = unlockTools();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  if (!tools?.trialByStore?.() || !access?.claim || access.state !== 'unstarted') return note ? <p role="status" data-trial-said className={said}>{note}</p> : null;
  const start = async () => {
    setBusy(true); setNote('');
    const got = await tools.startTrial();
    setBusy(false);
    if (got.problem) setNote(`${got.problem} ${t('Nothing was changed.')}`);
    else setNote(got.started ? t('Your free trial has started.') : t('The free trial was not started. Nothing was charged.'));
    tell();
  };
  return (
    <div data-start-trial className="mt-2">
      <button type="button" disabled={busy} onClick={start} className={`${buttonClass} min-h-[44px]`}>{t('Start free trial')}</button>
      {note && <p role="status" data-trial-said className={said}>{note}</p>}
    </div>
  );
}

/** On the Windows version: no buying here. The PC's number, and where the phone's code goes. */
function WindowsCode({ tools }) {
  const [number, setNumber] = useState('');
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { tools.pcNumber().then(setNumber).catch(() => {}); }, [tools]);
  const go = async (event) => {
    event.preventDefault();
    const got = await tools.enterCode(typed);
    tell();
    setNote(got.unlocked ? t('Life Is is unlocked on this PC. Thank you.') : got.problem);
  };
  return (
    <div data-unlock-windows className="mt-3">
      <p className="text-sm">{t('Your PC number')}</p>
      <p data-pc-number className="my-1 select-all font-mono text-xl font-semibold tracking-widest">{number}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
        <li>{t('On your phone, unlock Life Is, then add the Windows version ({price}, once) in Settings, under Unlocking Life Is.', { price: WINDOWS_PRICE, store: t(storeName()) })}</li>
        <li>{t('On your phone, type the PC number above. The phone shows a code.')}</li>
        <li>{t('Type that code here.')}</li>
      </ol>
      <form onSubmit={go} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          {t('Code from your phone')}
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" className={`${inputClass} mt-1 block min-h-[44px] font-mono`} />
        </label>
        <button type="submit" disabled={!typed.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Unlock with this code')}</button>
      </form>
      <p className={small}>{t('The code only works for this PC number. Nothing about you is sent anywhere by Life Is.')}</p>
      {note && <p role="status" data-unlock-said className={said}>{note}</p>}
    </div>
  );
}

/**
 * In Settings, once the phone is unlocked: adding the Windows version, and making the code for a PC. Phone only.
 * The Windows add-on is paused (Dec 15, 2026): nothing offers it. To bring it back, import this in
 * pages/Settings.jsx and show <AddWindows /> under the "Every part of Life Is is yours" line, and offer the
 * add_windows product again in Google Play and App Store Connect (and in ios/App/LifeIs.storekit).
 */
export function AddWindows() {
  const tools = unlockTools();
  const [owned, setOwned] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [pc, setPc] = useState('');
  const [code, setCode] = useState('');
  const phone = tools && tools.mode() === 'phone' && tools.available();
  useEffect(() => { if (phone) tools.windowsAdded().then(setOwned).catch(() => {}); }, [phone, tools]);
  if (!phone || owned === null) return null;
  const run = (what) => async () => {
    setBusy(true); setNote('');
    const got = await tools[what]();
    setBusy(false);
    setOwned(got.windows === true);
    if (got.problem) setNote(`${got.problem} ${t('Nothing was changed.')}`);
    else if (what === 'buyWindows') setNote(got.bought ? t('The Windows version is added. Make its code below.') : t('The purchase was not finished. Nothing was charged.'));
    else setNote(got.windows ? t('Your purchase is back.') : t('No Windows purchase was found with {store} for this account.', { store: t(storeName()) }));
  };
  const make = async (event) => {
    event.preventDefault();
    const got = await tools.codeFor(pc);
    setCode(got.code ?? '');
    setNote(got.problem ?? '');
  };
  return (
    <div data-add-windows className="mt-4 border-t border-life-100 pt-3 dark:border-life-700">
      <h3 className="font-semibold text-life-800 dark:text-life-50">{t('The Windows version')}</h3>
      {!owned ? (
        <>
          <p className={small}>{t('{price} more, once, through {store}, adds Life Is on one Windows PC. You get a code to type there. Nothing about you is sent by Life Is.', { price: WINDOWS_PRICE, store: t(storeName()) })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={run('buyWindows')} className={`${buttonClass} min-h-[44px]`}>{t('Add the Windows version')}</button>
            <button type="button" disabled={busy} onClick={run('restore')} className={`${quietButtonClass} min-h-[44px]`}>{t('Restore my purchase')}</button>
          </div>
        </>
      ) : (
        <form onSubmit={make} className="mt-1">
          <p className="text-sm text-gray-600 dark:text-life-100">{t('The Windows version is added. Open Life Is on your PC, find its PC number, and type it here to get the code for it.')}</p>
          <label className="mt-2 block text-sm">
            {t('PC number from your Windows version')}
            <input value={pc} onChange={(e) => { setPc(e.target.value); setCode(''); }} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" className={`${inputClass} mt-1 block min-h-[44px] font-mono`} />
          </label>
          <button type="submit" disabled={!pc.trim()} className={`${buttonClass} mt-2 min-h-[44px]`}>{t('Show the code')}</button>
          {code && <p data-pc-code className="mt-2 select-all font-mono text-xl font-semibold tracking-widest">{code}</p>}
          {code && <p className={small}>{t('Type this code on the PC. It works only for that PC number.')}</p>}
        </form>
      )}
      {note && <p role="status" data-unlock-said className={said}>{note}</p>}
    </div>
  );
}
