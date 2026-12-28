import { unlockTools } from '../where';
import { t } from '../lang.js';
import { shortDay, toDateInput } from './ui';

const line = 'text-sm text-gray-800 dark:text-life-50';

/**
 * What a person must know before the free trial starts on the iPhone: how long it is, what it covers, what stops when it ends and what
 * that costs (App Review guideline 3.1.1). On the screen that asks (TrialStartDialog.jsx). Always in full, never behind a tap.
 * Settings says the same in fewer words: UnlockWords.jsx.
 */
export default function TrialWords({ access }) {
  const days = access.trial_days;
  return (
    <div data-trial-words className="space-y-2">
      <p className={line}>{t('Try the unlock free for {days} days, from when you tap Start free trial.', { days })}</p>
      {/* Every part in PAID_PARTS and PAID_KITCHEN (core/src/access.ts) is named here: a new one there is added here and in UnlockWords.jsx.
          Not the ones storeHold.js holds back on the iPhone (medicines, care, measures): the words name only what this app shows. */}
      <p className={line}>{t('It covers belongings, upkeep, the house manual, home services, keys, recalls, routines, garden, projects, plans, calendar, mail, media, money, shared costs, savings pots, and tags outside recipes.')}</p>
      <p className={line}>{t('In the kitchen it covers cooking mode, printing, plan 2 weeks, leftovers, prep reminders, scanning, adding recipes from a file or photo, store prices and preserving.')}</p>
      <p className={line}>{t('After {days} days, adding or changing in those parts needs the unlock: {price}, once. The trial never turns into a charge.', { days, price: access.price })}</p>
      <p className={line}>{t('Everything you entered can still be read and backed up. Finishing things still works.')}</p>
      <p className={line}>{t('The kitchen basics are yours for good: your first {free} recipes, the week, groceries and the pantry. The trial does not add more recipes or themes.', { free: access.recipes?.free ?? 25 })}</p>
      <p className="text-xs text-gray-600 dark:text-life-100">{t('The App Store asks you to confirm, for $0. Nothing about you is sent by Life Is.')}</p>
    </div>
  );
}

/** Starts the trial, and answers { done, said }: whether it started, and the words for what happened. */
export async function startTrial() {
  const got = await unlockTools().startTrial();
  if (got.started) return { done: true, said: t('Your free trial started {day}.', { day: shortDay(toDateInput(new Date(got.began))) }) };
  if (got.problem) return { done: false, said: `${t(got.problem)} ${t('The trial did not start. Try again in a few minutes.')}` };
  if (got.pending) return { done: false, said: t('This is waiting for approval in the App Store. The trial starts once it is approved.') };
  return { done: false, said: t('The trial did not start. Tap Start free trial when you are ready.') };
}
