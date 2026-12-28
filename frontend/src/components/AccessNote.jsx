import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { onDevice, unlockTools } from '../where';
import UnlockButtons from './UnlockButtons';
import { plural, t } from '../lang.js';

/**
 * On the device, on the pages of a part the one-time unlock covers (trialParts.js): says where the free trial stands. One trial covers
 * all of Life Is. The kitchen's everyday pages (Week, Groceries, Recipes, Pantry) and the free pages inside a section (check-in,
 * checkups, the incident log) never show it (App.jsx keeps it off them). The kitchen's paid tools show it only inside their
 * own sheet or page (Prices, Plan 2 weeks, preserving and its batches), with `kitchen` set. Nothing shows once unlocked, or anywhere
 * but the app keeping things on the device.
 */
export default function AccessNote({ show, pathname, kitchen = false }) {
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
  // One 14-day trial for the whole of Life Is, from the first thing added in any covered part. On one of the kitchen's own paid tools,
  // the line that names recipes, the week, groceries and the pantry could be read as taking in that tool too, so there it says "the kitchen basics".
  // The words "the kitchen by hand" and a second "free" in one line are gone (owner, Dec 27, 2026).
  const text = kitchen
    ? (access.state === 'ended'
      ? t('Your free trial has ended. Finishing things still works. Adding or changing needs the unlock. The kitchen basics are yours for good.')
      : access.state === 'trial'
        ? plural(days, 'Free trial: {n} day left. The kitchen basics are yours for good.', 'Free trial: {n} days left. The kitchen basics are yours for good.')
        : access.asks_first
          ? t('Free to try for {n} days, once you start the trial. The kitchen basics are yours for good.', { n: access.trial_days })
          : t('Free to try for {n} days, starting when you first add something. The kitchen basics are yours for good.', { n: access.trial_days }))
    : access.state === 'ended'
      ? t('Your free trial has ended. Finishing things still works. Adding or changing needs the unlock. Recipes, the week, groceries and your pantry are yours for good.')
      : access.state === 'trial'
        ? plural(days, 'Free trial: {n} day left. Recipes, the week, groceries and your pantry are yours for good.', 'Free trial: {n} days left. Recipes, the week, groceries and your pantry are yours for good.')
        : access.asks_first
          ? t('Free to try for {n} days, once you start the trial. Recipes, the week, groceries and your pantry are yours for good.', { n: access.trial_days })
          : t('Free to try for {n} days, starting when you first add something. Recipes, the week, groceries and your pantry are yours for good.', { n: access.trial_days });
  // Only on the screen: on paper it sat on top of every sheet, and pushed a whole-page sheet onto a second page.
  return (
    <div data-access={access.state} className={`mb-3 rounded-lg px-3 py-2 text-sm print:hidden ${access.state === 'ended' ? 'bg-honey-100 text-honey-700' : 'bg-life-50 text-life-800 dark:bg-life-800 dark:text-life-50'}`}>
      {text} <Link to="/settings#unlock" className="inline-flex min-h-11 items-center whitespace-nowrap font-semibold underline decoration-life-300 decoration-2 underline-offset-4 hover:decoration-life-600 dark:decoration-life-500">{unlockTools()?.mode() === 'windows' ? t('How to unlock') : t('Unlock for {price}, once', { price: access.price })}</Link>
      {access.state === 'ended' && <UnlockButtons price={access.price} />}
    </div>
  );
}
