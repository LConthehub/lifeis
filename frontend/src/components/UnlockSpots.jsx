import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unlockTools } from '../where';
import { useAccess } from './PaidGate';
import { cardClass } from './ui';
import { plural, t } from '../lang.js';

/**
 * The two places that make the unlock easy to find (owner, Dec 22, 2026: it was too hard to find). Only in the app keeping things on
 * the phone, and only for an adult: a Life Is someone hosts has nothing to unlock, and useAccess answers nothing there.
 */
const onWindows = () => unlockTools()?.mode() === 'windows';
const SEEN = 'lifeis.home.unlock-line';
const seen = () => { try { return window.localStorage.getItem(SEEN); } catch { return null; } };

/** The first row in Settings: "Unlock Life Is" with the price, and "Unlocked" once it is bought. Opens the unlock's own part. */
export function UnlockRow({ className = '' }) {
  const access = useAccess();
  if (!access) return null;
  const unlocked = access.state === 'unlocked';
  return (
    <Link to="/settings#unlock" data-unlock-row={access.state} className={`${cardClass} flex min-h-[44px] max-w-2xl items-center gap-3 text-gray-800 dark:text-life-50 ${className}`}>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-life-800 dark:text-life-50">{unlocked ? t('Unlocked') : t('Unlock Life Is')}</span>
        <span className="block text-sm text-gray-600 dark:text-life-100">
          {unlocked ? t('Every part of Life Is is yours on this device.')
            : onWindows() ? t('How to unlock')
              : t('{price}, once. No subscription.', { price: access.price })}
        </span>
      </span>
      <span className="text-gray-400" aria-hidden="true">›</span>
    </Link>
  );
}

/**
 * One small line on Home: the trial days left, or that the trial has ended, and the way to unlock. Closing it hides it on this phone.
 * Closed during the trial, it comes back once when the trial ends. It goes for good after the unlock.
 */
export function HomeUnlockLine() {
  const access = useAccess();
  const [closed, setClosed] = useState(seen);
  const state = access?.state;
  if ((state !== 'trial' && state !== 'ended') || closed === state || closed === 'ended') return null;
  const close = () => { setClosed(state); try { window.localStorage.setItem(SEEN, state); } catch { /* it may show again */ } };
  return (
    <div data-home-unlock={state} className="flex items-center gap-2 rounded-lg bg-life-50 pl-3 text-sm text-life-800 dark:bg-life-800 dark:text-life-50">
      <p className="min-w-0 flex-1">
        {state === 'trial' ? plural(access.days_left, 'Free trial: {n} day left.', 'Free trial: {n} days left.') : t('Your trial has ended.')}{' '}
        <Link to="/settings#unlock" className="inline-flex min-h-11 items-center whitespace-nowrap font-semibold underline decoration-life-300 decoration-2 underline-offset-4 hover:decoration-life-600 dark:decoration-life-500">
          {onWindows() ? t('How to unlock') : t('Unlock for {price}', { price: access.price })}
        </Link>
      </p>
      <button type="button" onClick={close} aria-label={t('Hide this')} className="flex h-11 w-11 flex-none items-center justify-center rounded-full text-xl leading-none text-gray-500 hover:bg-life-100 dark:text-life-200 dark:hover:bg-life-700">×</button>
    </div>
  );
}
