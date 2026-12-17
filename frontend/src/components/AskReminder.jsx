import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { inApp } from '../where';
import { said as sayIt, t } from '../lang.js';

/**
 * Right after a person adds something with a date (a chore or job, a bill or renewal, an event, a planned meal), one
 * small card in the page asks whether they want a morning reminder. Reminders are off until then and are otherwise
 * found only in Settings. It is asked once for each person on each device, whichever answer is given, and never when
 * a reminder is already on.
 *
 * A page that adds dated things shows <AskReminder /> and calls askReminder() when one was added.
 * In the phone app, Yes asks the phone's permission and turns on the morning reminder the way Settings does (the same
 * PUT /api/reminders, then the same 'lifeis-reminders' event the phone listens for). In a browser the card appears
 * only where Settings could turn on browser notices (the server can send them and the page is on https), and it says
 * the server's own sentence about what is sent, because there it is not made on the phone.
 */
const EVENT = 'lifeis-dated-added';
export const askReminder = () => window.dispatchEvent(new Event(EVENT));

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };
const bytesOf = (base64) => {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};
const browserName = () => {
  const ua = navigator.userAgent;
  const what = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const where = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : null;
  return where ? `${what} on ${where}` : what;
};
const asked = (key) => { try { return window.localStorage.getItem(key) === '1'; } catch { return false; } };
const markAsked = (key) => { try { window.localStorage.setItem(key, '1'); } catch { /* it may be asked again */ } };

export default function AskReminder() {
  const [card, setCard] = useState(null);       // { key, phone, sends } while the question is on the page
  const [state, setState] = useState(null);     // what /api/reminders said
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const checking = useRef(false);

  useEffect(() => {
    const check = async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const { data: status } = await axios.get('/api/auth/status', { quiet: true });
        const key = `lifeis.offer.reminder.${status.user?.id ?? 'device'}`;
        if (asked(key)) return;
        const { data } = await axios.get('/api/reminders', { quiet: true });
        const s = data.settings;
        if (s.phone || s.email || s.ntfy || s.push) return;
        const phone = inApp();
        const browserOk = !phone && data.can?.push && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window
          && typeof Notification !== 'undefined' && Notification.permission !== 'denied';
        if (!phone && !browserOk) return;
        markAsked(key);
        setState(data);
        setCard({ key, phone, sends: data.services?.push?.sends ?? '' });
      } catch { /* no card: the question is only a help */ } finally { checking.current = false; }
    };
    window.addEventListener(EVENT, check);
    return () => window.removeEventListener(EVENT, check);
  }, []);

  if (!card) return null;
  const close = () => { setCard(null); setSaid(''); };

  const yes = async () => {
    setBusy(true); setSaid('');
    try {
      if (card.phone) {
        const { LocalNotifications } = await import('@capacitor/local-notifications');
        let allowed = (await LocalNotifications.checkPermissions()).display;
        if (allowed !== 'granted') allowed = (await LocalNotifications.requestPermissions()).display;
        if (allowed !== 'granted') {
          setSaid(t("The phone said no, so reminders are still off. To turn them on later, allow notifications for Life Is in the phone's settings, then open Settings in Life Is and Reminders."));
          setBusy(false); setCard({ ...card, finished: true });
          return;
        }
        await axios.put('/api/reminders', { phone: true, zone: zone() });
        window.dispatchEvent(new Event('lifeis-reminders'));
      } else {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error(t('The browser was told no. To change that, allow notifications for this site in its settings.'));
        const worker = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const sub = (await worker.pushManager.getSubscription()) ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(state.push_key) });
        const json = sub.toJSON();
        await axios.post('/api/reminders/browsers', { endpoint: json.endpoint, keys: json.keys, label: browserName() });
        await axios.put('/api/reminders', { push: true, zone: zone() });
      }
      setSaid(t('Reminders are on. Change the time or what they cover in Settings, under Reminders.'));
      setCard({ ...card, finished: true });
    } catch (err) {
      setSaid(errorMessage(err, t("Couldn't turn them on. Try again in a moment.")));
      setCard({ ...card, finished: true });
    }
    setBusy(false);
  };

  return (
    <section className={cardClass} aria-label={t('Want a reminder?')} data-ask-reminder>
      {!card.finished ? (
        <>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Want a reminder?')}</h2>
          <p className="mt-1 text-sm text-gray-700 dark:text-life-100">
            {card.phone
              ? t("Life Is can remind you each morning of what's due. It is made on this phone and nothing is sent.")
              : `${t("Life Is can remind you each morning of what's due.")} ${sayIt(card.sends)}`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={yes} disabled={busy} className={`${buttonClass} min-h-[44px]`} data-ask-reminder-yes>{t('Yes, remind me')}</button>
            <button type="button" onClick={close} disabled={busy} className={`${quietButtonClass} min-h-[44px]`} data-ask-reminder-no>{t('No thanks')}</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-700 dark:text-life-100" role="status" data-ask-reminder-said>{said}</p>
          <div className="mt-3"><button type="button" onClick={close} className={`${quietButtonClass} min-h-[44px]`}>{t('Close')}</button></div>
        </>
      )}
    </section>
  );
}
