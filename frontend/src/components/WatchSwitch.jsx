import { useEffect, useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { t, said } from '../lang.js';
import { LOCK, WATCH, WATCH_CHANGED, cookLockNames, cookLockOn, setCookLock, setCookLockNames, setWatchOn, watchOn } from '../device/watchCook';
import { LOCK_ANDROID, reachCard } from '../device/cookCard';

/** The Apple Watch in Settings, in the iPhone app only: what is copied, and the switch, kept on this phone (device/watchCook.js). */
export function WatchService() {
  const [on, setOn] = useState(watchOn);
  const turn = (next) => { setWatchOn(next); setOn(next); };
  return (
    <ServiceRow icon="phone" title={t('Apple Watch')} line={t('Groceries, meals, steps and what is next on your wrist.')} on={on} anchors={['apple-watch']} data-watch-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {said(WATCH.sends)}
      </p>
      <OnOffBox name="watch-on" label={t('Turn on Apple Watch')} checked={on} onChange={turn} />
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Only on this phone. Turning it off or signing out clears the watch.')}</p>
    </ServiceRow>
  );
}

/** Cooking on the phone's Lock Screen, in the iPhone and Android apps. It needs no watch, and says where else the phone may show it. */
export function CookLockService() {
  const [on, setOn] = useState(cookLockOn);
  const [names, setNames] = useState(cookLockNames);
  // Until the person makes a choice here it goes with the Apple Watch switch, which is on the same page.
  useEffect(() => { const follow = () => setOn(cookLockOn()); window.addEventListener(WATCH_CHANGED, follow); return () => window.removeEventListener(WATCH_CHANGED, follow); }, []);
  const android = Boolean(reachCard());
  const [refused, setRefused] = useState(false);
  // Android shows it only if it lets Life Is show notices. Turning it on asks; coming back here looks again.
  const look = (ask) => import('../device/phoneReminders.js').then((m) => m.mayNotify(ask)).then((may) => setRefused(!may)).catch(() => {});
  useEffect(() => { if (android && on) look(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const turn = (next) => { setCookLock(next); setOn(next); if (android && next) look(true); };
  const name = (next) => { setCookLockNames(next); setNames(next); };
  return (
    <ServiceRow icon="phone" title={t('Cooking on the Lock Screen')} line={android ? t('Your step and timer, with the phone locked.') : t('Your step and timer, with the iPhone locked.')} on={on} anchors={['cooking-lock-screen']} data-cook-lock-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {said(android ? LOCK_ANDROID.sends : LOCK.sends)}
      </p>
      <OnOffBox name="cook-lock-on" label={t('Show cooking on the Lock Screen')} checked={on} onChange={turn} />
      {on && <OnOffBox name="cook-lock-names" label={t('Show the dish and step')} checked={names} onChange={name} />}
      {android && on && refused && <p role="status" className="text-sm text-gray-700 dark:text-life-100" data-notices-off>{t('This phone is not letting Life Is show notifications. Allow them in the phone’s own settings, under Life Is.')}</p>}
      <p className="text-xs text-gray-600 dark:text-life-200">{android ? t('Needs notifications allowed for Life Is. The timer at the top of the screen needs Android 16 or later.') : t('Needs iOS 16.2 or later, with Live Activities allowed for Life Is in the iPhone’s own settings.')}</p>
    </ServiceRow>
  );
}
