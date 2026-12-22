import { useEffect, useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { t, said } from '../lang.js';
import { LOCK, WATCH, WATCH_CHANGED, cookLockNames, cookLockOn, setCookLock, setCookLockNames, setWatchOn, watchOn } from '../device/watchCook';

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

/** Cooking on the iPhone's Lock Screen, in the iPhone app only: it needs no watch, and says that Apple copies it to one. */
export function CookLockService() {
  const [on, setOn] = useState(cookLockOn);
  const [names, setNames] = useState(cookLockNames);
  // Until the person makes a choice here it goes with the Apple Watch switch, which is on the same page.
  useEffect(() => { const look = () => setOn(cookLockOn()); window.addEventListener(WATCH_CHANGED, look); return () => window.removeEventListener(WATCH_CHANGED, look); }, []);
  const turn = (next) => { setCookLock(next); setOn(next); };
  const name = (next) => { setCookLockNames(next); setNames(next); };
  return (
    <ServiceRow icon="phone" title={t('Cooking on the Lock Screen')} line={t('Your step and timer, with the iPhone locked.')} on={on} anchors={['cooking-lock-screen']} data-cook-lock-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {said(LOCK.sends)}
      </p>
      <OnOffBox name="cook-lock-on" label={t('Show cooking on the Lock Screen')} checked={on} onChange={turn} />
      {on && <OnOffBox name="cook-lock-names" label={t('Show the dish and step')} checked={names} onChange={name} />}
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Needs iOS 16.2 or later, with Live Activities allowed for Life Is in the iPhone’s own settings.')}</p>
    </ServiceRow>
  );
}
