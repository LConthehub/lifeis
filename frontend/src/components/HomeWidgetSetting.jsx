import { useEffect, useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { quietButtonClass } from './ui';
import { t, said } from '../lang.js';
import { onApple } from '../where';
import { HOME_WIDGET, homeWidgetOn, homeWidgetStatus, pinHomeWidget, setHomeWidgetOn } from '../device/homeWidget';

/**
 * The Home Screen widget in Settings, in the phone apps only: what is copied and who can see it, the switch (kept on this
 * phone), and how to put the widget on the Home Screen (device/homeWidget.js).
 */
export function HomeWidgetService() {
  const [on, setOn] = useState(homeWidgetOn);
  const [can, setCan] = useState(null);
  useEffect(() => { let gone = false; homeWidgetStatus().then((s) => { if (!gone) setCan(s); }); return () => { gone = true; }; }, []);
  const turn = (next) => { setHomeWidgetOn(next); setOn(next); };
  return (
    <ServiceRow icon="phone" title={t('Home Screen widget')} line={t('Dinner and what to buy, without opening Life Is.')} on={on} anchors={['home-widget']} data-home-widget-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t('What it shows:')}</span> {said(HOME_WIDGET.sends)}
      </p>
      {can && !can.available && !on
        ? <p className="mt-2 text-sm text-gray-600 dark:text-life-200">{t("The widget can't be used on this phone yet.")}</p>
        : <OnOffBox name="home-widget-on" label={t('Show dinner and groceries on the widget')} checked={on} onChange={turn} />}
      {on && can?.canPin && <button type="button" onClick={pinHomeWidget} className={`${quietButtonClass} min-h-[44px]`} data-pin-widget>{t('Add it to your Home Screen')}</button>}
      {on && can && !can.canPin && <p className="text-sm text-gray-700 dark:text-life-100" data-how-widget>{onApple()
        ? t('To add it: press and hold an empty spot on your Home Screen, tap Edit, then Add Widget, and pick Life Is.')
        : t('To add it: press and hold an empty spot on your Home Screen, tap Widgets, and pick Life Is.')}</p>}
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Only on this phone. Turning it off, signing out or covering the app clears the widget. It catches up with other people’s changes when you open Life Is.')}</p>
    </ServiceRow>
  );
}
