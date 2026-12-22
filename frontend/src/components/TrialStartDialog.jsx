import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { onApple, onDevice, unlockTools } from '../where';
import { setTrialScreen } from '../trialStart';
import Modal, { buttonClass, quietButtonClass } from './ui';
import TrialWords, { startTrial } from './TrialWords';
import { t } from '../lang.js';

const changed = () => window.dispatchEvent(new Event('lifeis-access'));

/**
 * The iPhone and iPad app only: the step before the free trial starts. Mounted once (App.jsx). It opens at the first change in a covered part,
 * which waits meanwhile (trialStart.js, device/adapter.js), and when cooking mode is opened. Started or unlocked: the change is made as
 * if nothing had stopped it. "Not now": the page gets it back unsaved, with everything typed still in its form.
 */
export default function TrialStartDialog() {
  const [asked, setAsked] = useState(null);     // { saving, answer(yes) } while a change waits
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const box = useRef(null);
  const waiting = useRef(null);

  const settle = useCallback((yes) => { const was = waiting.current; waiting.current = null; setAsked(null); was?.answer(yes); }, []);

  useEffect(() => {
    if (!onDevice() || !onApple()) return undefined;
    const done = setTrialScreen(async ({ saving }) => {
      const { data } = await axios.get('/api/access', { quiet: true });
      if (!data.asks_first) return true;          // started or unlocked a moment ago: nothing to ask
      return new Promise((answer) => { waiting.current = { saving, answer }; setAccess(data); setSaid(''); setBusy(false); setAsked(waiting.current); });
    });
    return () => { done(); settle(false); };
  }, [settle]);

  // Started, unlocked or approved from anywhere while this is open: the change goes ahead.
  useEffect(() => {
    if (!asked) return undefined;
    const look = () => axios.get('/api/access', { quiet: true }).then(({ data }) => { if (!data.asks_first) settle(true); }).catch(() => {});
    window.addEventListener('lifeis-access', look);
    return () => window.removeEventListener('lifeis-access', look);
  }, [asked, settle]);

  // The form with the typed words is often a dialog too, under this one. Escape must close only this one, and Tab must stay here.
  useEffect(() => {
    if (!asked) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); if (!busy) settle(false); return; }
      if (event.key !== 'Tab') return;
      event.stopPropagation();
      const stops = [...(box.current?.closest('[role="dialog"]')?.querySelectorAll('button') ?? [])].filter((b) => !b.disabled);
      if (stops.length === 0) { event.preventDefault(); return; }
      const at = stops.indexOf(document.activeElement);
      event.preventDefault();
      stops[(at + (event.shiftKey ? (at < 0 ? 0 : -1) : 1) + stops.length) % stops.length].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [asked, busy, settle]);

  if (!asked || !access) return null;
  const notNow = () => { if (!busy) settle(false); };
  const run = (what) => async () => {
    setBusy(true); setSaid('');
    const got = await what();
    setBusy(false);
    changed();
    if (got.done) settle(true); else setSaid(got.said);
  };
  const unlock = async () => {
    const got = await unlockTools().buy();
    if (got.problem) return { done: false, said: `${t(got.problem)} ${t('Nothing was changed.')}` };
    if (got.pending) return { done: false, said: t('This is waiting for approval in the App Store. Life Is unlocks once it is approved.') };
    return { done: got.bought, said: t('The purchase was not finished. Nothing was charged.') };
  };
  return (
    <Modal title={t('Start your free trial?')} onClose={notNow} over>
      <div ref={box} data-trial-start className="space-y-3">
        {asked.saving && <p className="text-sm font-semibold text-gray-800 dark:text-life-50">{t('This is part of the trial or the unlock. Your change waits here while you choose.')}</p>}
        <TrialWords access={access} />
        {said && <p role="status" data-trial-said className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{said}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={run(startTrial)} className={`${buttonClass} min-h-[44px]`}>{t('Start free trial')}</button>
          <button type="button" disabled={busy} onClick={run(unlock)} className={`${quietButtonClass} min-h-[44px]`}>{t('Unlock Life Is')}</button>
          <button type="button" disabled={busy} onClick={notNow} className={`${quietButtonClass} min-h-[44px]`}>{t('Not now')}</button>
        </div>
      </div>
    </Modal>
  );
}
