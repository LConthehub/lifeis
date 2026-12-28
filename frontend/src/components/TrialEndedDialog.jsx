import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { onDevice } from '../where';
import { coversPath, isAddButton } from '../trialParts';
import { installTrialEnded, openTrialEnded } from '../trialEnded';
import Modal, { quietButtonClass } from './ui';
import UnlockButtons from './UnlockButtons';
import { t } from '../lang.js';

installTrialEnded();

/**
 * The one dialog for a free trial that has ended. Mounted once (App.jsx). It opens when a request is refused for it (trialEnded.js), and,
 * once the trial has ended, when someone taps an add button ("+ Add", "+ New", "+ Spent") on a page whose part is covered, in place of the
 * form that could only have said no at Save. Finishing things is free and never meets it. Only in the app keeping things on the phone.
 */
export default function TrialEndedDialog() {
  const [open, setOpen] = useState(false);
  const [access, setAccess] = useState(null);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!onDevice()) return undefined;
    const look = () => axios.get('/api/access', { quiet: true }).then(({ data }) => setAccess(data)).catch(() => {});
    look();
    window.addEventListener('lifeis-access', look);
    return () => window.removeEventListener('lifeis-access', look);
  }, [pathname]);

  useEffect(() => {
    const show = () => { look(); setOpen(true); };
    const look = () => axios.get('/api/access', { quiet: true }).then(({ data }) => setAccess(data)).catch(() => {});
    window.addEventListener('lifeis-trial-ended', show);
    return () => window.removeEventListener('lifeis-trial-ended', show);
  }, []);

  // Bought or restored from here: the dialog closes, and UnlockedDialog says Life Is is unlocked.
  useEffect(() => { if (access && access.state !== 'ended') setOpen(false); }, [access]);

  // Once the trial has ended, an add button on a covered page opens this instead of a form.
  const ended = onDevice() && access?.state === 'ended' && coversPath(pathname);
  useEffect(() => {
    if (!ended) return undefined;
    const catchAdd = (event) => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (!button || button.disabled || button.closest('[role="dialog"]') || !isAddButton(button.textContent)) return;
      event.preventDefault();
      event.stopPropagation();
      openTrialEnded();
    };
    document.addEventListener('click', catchAdd, true);
    return () => document.removeEventListener('click', catchAdd, true);
  }, [ended]);

  if (!open || !onDevice()) return null;
  const close = () => setOpen(false);
  return (
    <Modal title={t('Your free trial has ended')} onClose={close}>
      <div data-trial-ended className="space-y-2">
        <p className="text-sm text-gray-800 dark:text-life-50">{t('Everything you entered is still here. Finishing things still works. Adding or changing needs the unlock.')}</p>
        <p className="text-sm text-gray-800 dark:text-life-50">{t('Recipes, the week, groceries and your pantry are yours for good.')}</p>
        <UnlockButtons price={access?.price} />
        <div className="pt-1"><button type="button" onClick={close} className={quietButtonClass}>{t('Close')}</button></div>
      </div>
    </Modal>
  );
}
