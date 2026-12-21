import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { onDevice, unlockTools } from '../where';
import UnlockButtons, { StartTrialButton } from './UnlockButtons';
import { plural, t } from '../lang.js';

/**
 * On the device, in the parts the one-time unlock covers: says where the free trial stands. The kitchen's everyday pages
 * (Week, Groceries, Recipes, Pantry) never show it (App.jsx keeps it off them). The kitchen's paid tools show it only inside their
 * own sheet or page: Prices, Plan 2 weeks, preserving. Nothing shows once unlocked, or anywhere but the app keeping things on the device.
 */
export default function AccessNote({ show, pathname }) {
  const [access, setAccess] = useState(null);
  useEffect(() => {
    if (!onDevice() || !show) return undefined;
    const look = () => axios.get('/api/access').then(({ data }) => setAccess(data)).catch(() => {});
    look();
    // After buying, restoring, or a refund found at the next check.
    window.addEventListener('lifeis-access', look);
    return () => window.removeEventListener('lifeis-access', look);
  }, [show, pathname]);
  if (!onDevice() || !show || !access || access.state === 'unlocked') return null;
  const days = access.days_left;
  const text = access.state === 'ended'
    ? t('The free trial of this part has ended. Everything you entered is still here to read and back up; it can be changed again once Life Is is unlocked.')
    : access.state === 'trial'
      ? plural(days, 'Free to try: {n} day left for this part of Life Is.', 'Free to try: {n} days left for this part of Life Is.')
      : access.claim
        // The iPhone: the trial starts with the App Store's free trial item, so the line says what the trial is before it starts.
        ? t('This part of Life Is is free to try for {n} days. After that it needs the unlock. Nothing you add is lost.', { n: access.trial_days })
        : t('This part of Life Is is free to try for {n} days, starting when you first add something.', { n: access.trial_days });
  // Only on the screen: on paper it sat on top of every sheet, and pushed a whole-page sheet onto a second page.
  return (
    <div data-access={access.state} className={`mb-3 rounded-lg px-3 py-2 text-sm print:hidden ${access.state === 'ended' ? 'bg-honey-100 text-honey-700' : 'bg-life-50 text-life-800 dark:bg-life-800 dark:text-life-50'}`}>
      {text} <Link to="/settings#unlock" className="inline-flex min-h-11 items-center whitespace-nowrap font-semibold underline decoration-life-300 decoration-2 underline-offset-4 hover:decoration-life-600 dark:decoration-life-500">{unlockTools()?.mode() === 'windows' ? t('How to unlock') : t('Unlock for {price}, once', { price: access.price })}</Link>
      {access.state === 'ended' && <UnlockButtons price={access.price} />}
      <StartTrialButton access={access} />
    </div>
  );
}
