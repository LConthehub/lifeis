import { useEffect, useState } from 'react';
import ServiceRow from './ServiceRow';
import { OnOffBox } from './OnOff';
import { t, said } from '../lang.js';
import { PHONE_VOICE, phoneVoiceCan, phoneVoiceOn, setPhoneVoiceOn } from '../device/phoneVoice';

/**
 * Voice search in Settings, in the Android app only: its sentence and its switch, kept on this phone.
 * The same switch the mic in search offers (device/phoneVoice.js).
 */
export function PhoneVoiceService() {
  const [on, setOn] = useState(phoneVoiceOn);
  const [can, setCan] = useState(null);
  useEffect(() => { let gone = false; phoneVoiceCan().then((ok) => { if (!gone) setCan(ok); }); return () => { gone = true; }; }, []);
  const turn = (next) => { setPhoneVoiceOn(next); setOn(next); };
  return (
    <ServiceRow icon="search" title={t('Voice search')} line={t('Search by speaking, on this phone.')} on={on} anchors={['voice-search']} data-phone-voice-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {said(PHONE_VOICE.sends)}
      </p>
      {can === false && !on
        ? <p className="mt-2 text-sm text-gray-600 dark:text-life-200">{t('This phone has no voice typing for Life Is to use.')}</p>
        : <OnOffBox name="phone-voice-on" label={t('Turn on voice search')} checked={on} onChange={turn} />}
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Only on this phone.')}</p>
    </ServiceRow>
  );
}
