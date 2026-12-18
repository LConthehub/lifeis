import { useEffect, useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { t, said } from '../lang.js';
import { SHARE_CARDS, shareCardsCan, shareCardsOn, setShareCardsOn } from '../device/shareCards';

/**
 * Messages cards in Settings, in the iPhone app only: what is copied, where it stays, and the switch, kept on this
 * phone. The sentence is on screen before the switch can be turned on (device/shareCards.js).
 */
export function ShareCardsService() {
  const [on, setOn] = useState(shareCardsOn);
  const [can, setCan] = useState(null);
  useEffect(() => { let gone = false; shareCardsCan().then((ok) => { if (!gone) setCan(ok); }); return () => { gone = true; }; }, []);
  const turn = (next) => { setShareCardsOn(next); setOn(next); };
  return (
    <ServiceRow icon="email" title={t('Messages cards')} line={t('Send a list, recipe, event or vote in a chat.')} on={on} anchors={['messages-cards']} data-share-cards-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {said(SHARE_CARDS.sends)}
      </p>
      {can === false && !on
        ? <p className="mt-2 text-sm text-gray-600 dark:text-life-200">{t("Messages cards can't be used on this iPhone yet.")}</p>
        : <OnOffBox name="share-cards-on" label={t('Turn on Messages cards')} checked={on} onChange={turn} />}
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Only on this phone. Turning it off, signing out or covering the app deletes the copy.')}</p>
    </ServiceRow>
  );
}
