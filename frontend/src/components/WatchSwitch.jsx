import { useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { t, said } from '../lang.js';
import { WATCH, setWatchOn, watchOn } from '../device/watchCook';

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
