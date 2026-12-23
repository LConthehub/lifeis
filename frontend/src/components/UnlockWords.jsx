import { plural, t } from '../lang.js';

const line = 'text-sm text-gray-700 dark:text-life-100';
const Lead = ({ children }) => <strong className="font-semibold text-life-800 dark:text-life-50">{children}</strong>;

/**
 * Settings > Unlocking Life Is, before the unlock: what is free, what the unlock covers, and where the trial stands. Said once each.
 * The unlock covers what is in Life Is today (owner, Dec 22, 2026): never call it "everything" or "all of Life Is", because parts sold
 * by themselves may come later.
 */
export default function UnlockWords({ access }) {
  const { state, days_left: left, trial_days: days, price } = access;
  return (
    <div data-unlock-words className="space-y-2">
      <p className={line}><Lead>{t('Free for good:')}</Lead> {t('{free} recipes, the week, groceries, pantry, allergy check and backups.', { free: access.recipes?.free ?? 25 })}</p>
      <p className={line}><Lead>{t('{price}, once:', { price })}</Lead> {t('more recipes, color themes, cooking mode, scanning, belongings, upkeep, projects, calendar and money, as they are in Life Is today. No subscription.')}</p>
      {/* On the iPhone, while "Start free trial" is on this screen: Apple wants every part the trial covers named before it starts (App Review
          guideline 3.1.1). With the line above, this names each part in PAID_PARTS and PAID_KITCHEN (core/src/access.ts) that the app
          shows (storeHold.js holds some back). A new part there is added here and in TrialWords.jsx. */}
      {access.asks_first && <p data-unlock-also className={line}>{t('Also printing, plan 2 weeks, leftovers, prep reminders, recipes from a file or photo, store prices, preserving, the house manual, home services, keys, recalls, routines, garden, plans, mail, media, shared costs, savings pots, and tags outside recipes.')}</p>}
      {state === 'unstarted' && (
        <p className={line}>
          <Lead>{t('Try the unlock free for {days} days:', { days })}</Lead> {t('all of it but the extra recipes and themes.')}
          {/* Everywhere but the iPhone the days start by themselves, so it says when. */}
          {!access.asks_first && ` ${t('The days start when you first add something there.')}`}
          {' '}{t('After that you can still read what you added, but adding or changing in those parts needs the unlock.')} {t("You're never charged automatically.")}
        </p>
      )}
      {state === 'trial' && (
        <p className={line}>
          <Lead>{plural(left, 'Your free trial has {n} day left.', 'Your free trial has {n} days left.')}</Lead>{' '}
          {t('After that you can still read what you added, but adding or changing in those parts needs the unlock.')} {t("You're never charged automatically.")}
        </p>
      )}
      {state === 'ended' && (
        <p className={line}><Lead>{t('Your free trial has ended.')}</Lead> {t('You can still read what you added, but adding or changing in those parts needs the unlock.')}</p>
      )}
    </div>
  );
}
