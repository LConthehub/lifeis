import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import axios from 'axios';
import { inputClass, quietButtonClass, errorMessage } from './ui';
import { inApp, onDevice } from '../where';
import { CopyLine } from './Copy';
import { said as sayIt, t } from '../lang.js';
import { saidLine } from '../saidLines.js';
import { rich } from './Rich';

const COVERS = [['upkeep', 'upkeep', t('Upkeep due')], ['low', 'thing', t('Running low, or food to use soon')], ['dates', 'birthday', t('Birthdays, plans and today’s events')], ['coupons', 'tag', t('Coupons running out, things lent a long time')], ['copy', 'data', t('A reminder to make a copy')]];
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

/** Settings → Reminders: a morning digest, what it covers, when, and each way it can reach you. */
export function RemindersSettings() {
  const [state, setState] = useState(null);
  const [preview, setPreview] = useState(null);
  const [said, setSaid] = useState({});           // a sentence under each way, after trying or turning it on
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    axios.get('/api/reminders').then(({ data }) => setState(data)).catch(() => setState(false));
    axios.get('/api/reminders/digest').then(({ data }) => setPreview(data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (state === null) return null;
  if (state === false) return <p className="py-3 text-sm text-gray-500 dark:text-life-300">{t("Reminders couldn't be read just now.")}</p>;
  const s = state.settings;

  const save = async (change, which) => {
    setBusy(which ?? 'save');
    // Shown at once (a box ticks when it's tapped); what Life Is kept replaces it when it answers.
    const before = state;
    setState({ ...state, settings: { ...state.settings, ...change, covers: { ...state.settings.covers, ...(change.covers ?? {}) }, ...(state.settings.say ? { say: { ...state.settings.say, ...(change.say ?? {}) } } : {}) } });
    try {
      setState((await axios.put('/api/reminders', { ...change, zone: zone() })).data);
      // The phone sets every reminder again in the new words at once, so none in the old words is left waiting.
      if (change.say) window.dispatchEvent(new CustomEvent('lifeis-reminders', { detail: { reword: true } }));
    }
    catch (err) { setState(before); setSaid((x) => ({ ...x, [which ?? 'save']: errorMessage(err, t("Couldn't save that")) })); }
    setBusy('');
  };
  const tryIt = async (channel) => {
    setBusy(channel);
    try {
      const { data } = await axios.post('/api/reminders/try', { channel });
      setSaid((x) => ({ ...x, [channel]: data.sent.includes(channel) ? t('Sent. It should arrive in a moment.') : data.problems.join(' ') }));
    } catch (err) { setSaid((x) => ({ ...x, [channel]: errorMessage(err, t("Couldn't send it")) })); }
    setBusy('');
  };
  const allowHere = async () => {
    setBusy('push');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error(t('This browser can’t receive notifications from a website.'));
      if ((await Notification.requestPermission()) !== 'granted') throw new Error(t('The browser was told no. To change that, allow notifications for this site in its settings.'));
      const worker = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = (await worker.pushManager.getSubscription()) ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(state.push_key) });
      const json = sub.toJSON();
      await axios.post('/api/reminders/browsers', { endpoint: json.endpoint, keys: json.keys, label: browserName() });
      setState((await axios.put('/api/reminders', { push: true, zone: zone() })).data);
      setSaid((x) => ({ ...x, push: t('This browser will get them.') }));
    } catch (err) { setSaid((x) => ({ ...x, push: errorMessage(err, t("Couldn't turn them on. Try again in a moment.")) })); }
    setBusy('');
  };
  const forget = async (endpoint) => { setState((await axios.delete('/api/reminders/browsers', { params: { endpoint } })).data); };
  const anyOn = s.email || s.ntfy || s.push || s.phone;

  return (
    <div className="space-y-4 py-3" data-reminders>
      <p className="text-sm text-gray-600 dark:text-life-100">
        {t('Each morning, what needs you: upkeep due, things running low, today’s dates. It only goes the ways you turn on below, and only on days there’s something to say.')}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
        <label className="flex items-center gap-2">{t('Each morning at')}
          <input type="time" value={s.time} onChange={(e) => e.target.value && save({ time: e.target.value })} aria-label={t('When')} className={`${inputClass} !w-32`} />
        </label>
        <span className="text-xs text-gray-500 dark:text-life-300">{s.zone ?? zone() ?? ''}</span>
      </div>
      <fieldset className="grid gap-1 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('What it covers')}</legend>
        {COVERS.map(([key, icon, label]) => (
          <label key={key} className="min-h-11 flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            <input type="checkbox" checked={s.covers[key]} onChange={(e) => save({ covers: { [key]: e.target.checked } })} className="accent-life-600" /> <Icon of={icon} /> {label}
          </label>
        ))}
      </fieldset>
      {preview && (
        <details className="rounded-lg bg-life-50 p-3 text-sm dark:bg-life-700" data-preview>
          <summary className="flex min-h-11 cursor-pointer items-center text-gray-700 dark:text-life-100">{t('What it would say this morning: {title}', { title: sayIt(preview.title).toLowerCase() })}</summary>
          {preview.lines.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {preview.lines.map(saidLine).map((l, i) => <li key={i}><Link to={l.link} className="hover:underline">{l.icon} {l.title}</Link>{l.detail && <span className="text-xs text-gray-500 dark:text-life-300"> · {l.detail}</span>}</li>)}
            </ul>
          )}
        </details>
      )}

      <div className="divide-y divide-life-50 dark:divide-life-700">
        {inApp() && (
          <Way icon="phone" title={t('On this phone')} on={s.phone} said={said.phone}
            sends={t('Made on this phone from what’s kept on it, at your time each morning. Nothing leaves the phone.')}
            extra={s.say ? <SayBox way="phone" checked={s.say.phone === true} save={save} said={said['phone-say']} /> : <p className="text-sm text-gray-700 dark:text-life-100" data-say-phone-fixed>{t('The lock screen shows only how many things are due.')}</p>}
            actions={<button type="button" disabled={busy === 'phone'} onClick={async () => { await save({ phone: !s.phone }, 'phone'); window.dispatchEvent(new Event('lifeis-reminders')); }} className={quietButtonClass}>{s.phone ? t('Turn off') : t('Turn on')}</button>} />
        )}
        {!onDevice() && state.can.mail_available && (
          <Way icon="email" title={state.services.email.name} on={s.email} said={said.email} sends={state.services.email.sends}
            actions={state.can.email ? (
              <>
                <button type="button" disabled={busy === 'email'} onClick={() => save({ email: !s.email }, 'email')} className={quietButtonClass}>{s.email ? t('Turn off') : t('Turn on')}</button>
                <button type="button" disabled={busy === 'email'} onClick={() => tryIt('email')} className={quietButtonClass}>{t('Send one now')}</button>
              </>
            ) : <Link to="/settings/connections#mail" className="text-sm text-life-600 underline dark:text-life-200">{t('Connect your email first')}</Link>} />
        )}
        {!onDevice() && state.can.push && (
          <Way icon="reminder" title={t('This browser, and others you allow')} on={s.push} said={said.push} sends={state.services.push.sends}
            extra={s.say ? <SayBox way="push" checked={s.say.push === true} save={save} said={said['push-say']} /> : null}
            actions={!window.isSecureContext ? <span className="text-sm text-gray-500 dark:text-life-300">{t('Open Life Is at its https address to allow these.')}</span> : (
              <>
                <button type="button" disabled={busy === 'push'} onClick={allowHere} className={quietButtonClass}>{t('Allow on this browser')}</button>
                {s.push && <button type="button" disabled={busy === 'push'} onClick={() => tryIt('push')} className={quietButtonClass}>{t('Send one now')}</button>}
                {s.push && <button type="button" onClick={() => save({ push: false }, 'push')} className={quietButtonClass}>{t('Turn off')}</button>}
              </>
            )}>
            {state.browsers.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs text-gray-600 dark:text-life-200">
                {state.browsers.map((b) => <li key={b.endpoint}>{b.label || t('A browser')} <button type="button" onClick={() => forget(b.endpoint)} className="text-life-600 underline dark:text-life-200">{t('forget')}</button></li>)}
              </ul>
            )}
          </Way>
        )}
        {!onDevice() && state.can.ntfy && <NtfyWay s={s} services={state.services} busy={busy} said={said.ntfy} save={save} tryIt={tryIt} />}
      </div>
      {!anyOn && <p className="text-xs text-gray-500 dark:text-life-300">{t('Nothing is turned on, so nothing is sent.')}</p>}
      {said.save && <p className="text-sm text-red-600" role="alert">{said.save}</p>}
    </div>
  );
}

function Way({ icon, title, on, sends, actions, said, extra, children }) {
  return (
    <section className="space-y-1.5 py-3" aria-label={title}>
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 font-medium text-gray-800 dark:text-life-50"><Icon of={icon} /> {sayIt(title)}</h3>
        {on && <span className="rounded bg-life-100 px-1.5 text-[11px] text-life-700">{t('On')}</span>}
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100"><span className="font-medium">{t('What it sends:')}</span> {sayIt(sends)}</p>
      {extra}
      {children}
      <div className="flex flex-wrap gap-2">{actions}</div>
      {said && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{said}</p>}
    </section>
  );
}

/** "Say what each thing is" for the phone's own reminders and for browser notifications: off until checked. */
function SayBox({ way, checked, save, said }) {
  const words = way === 'phone'
    ? (checked ? t('The lock screen shows what each thing is. Anyone who can see your screen can read it.') : t('The lock screen shows only how many things are due.'))
    : (checked ? t('The notice shows what each thing is. Anyone who can see your screen can read it.') : t('The notice shows only how many things are due.'));
  return (
    <div className="space-y-1 text-sm text-gray-700 dark:text-life-100" data-say={way}>
      <label className="flex min-h-[44px] items-center gap-2">
        <input type="checkbox" checked={checked} onChange={(e) => save({ say: { [way]: e.target.checked } }, `${way}-say`)} className="h-5 w-5 accent-life-600" /> {t('Say what each thing is')}
      </label>
      <p className="text-xs text-gray-600 dark:text-life-200">{words}</p>
      {said && <p className="text-sm text-red-600" role="alert">{said}</p>}
    </div>
  );
}

function NtfyWay({ s, services, busy, said, save, tryIt }) {
  const [server, setServer] = useState(s.ntfy?.server ?? 'https://ntfy.sh');
  const [full, setFull] = useState(s.ntfy?.detail === 'full');
  return (
    <Way icon="announce" title="ntfy" on={Boolean(s.ntfy)} said={said} sends={services.ntfy.sends}
      actions={s.ntfy ? (
        <>
          <button type="button" disabled={busy === 'ntfy'} onClick={() => tryIt('ntfy')} className={quietButtonClass}>{t('Send one now')}</button>
          <button type="button" disabled={busy === 'ntfy'} onClick={() => save({ ntfy: null }, 'ntfy')} className={quietButtonClass}>{t('Turn off')}</button>
        </>
      ) : <button type="button" disabled={busy === 'ntfy'} onClick={() => save({ ntfy: { server, topic: '', detail: full ? 'full' : 'count' } }, 'ntfy')} className={quietButtonClass}>{t('Turn on')}</button>}>
      {s.ntfy ? (
        <div className="space-y-1 text-sm text-gray-700 dark:text-life-100">
          <p>{s.ntfy.server !== 'https://ntfy.sh' ? rich(t('In the ntfy app, subscribe to this topic on {server}:'), { server: <span className="font-mono text-xs">{s.ntfy.server}</span> }) : t('In the ntfy app, subscribe to this topic:')}</p>
          <CopyLine text={s.ntfy.topic} what={t('the topic')} />
          <label className="min-h-11 flex items-center gap-2">
            <input type="checkbox" checked={s.ntfy.detail === 'full'} onChange={(e) => save({ ntfy: { ...s.ntfy, detail: e.target.checked ? 'full' : 'count' } }, 'ntfy')} className="accent-life-600" />
            {t('Say what each thing is, not only how many')} {s.ntfy.server === 'https://ntfy.sh' && <span className="text-xs text-gray-500 dark:text-life-300">{t('(ntfy.sh would be able to read it)')}</span>}
          </label>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <label className="flex items-center gap-2">{t('Server')} <input value={server} onChange={(e) => setServer(e.target.value)} aria-label={t('ntfy server')} className={`${inputClass} !w-56`} /></label>
          <label className="min-h-11 flex items-center gap-2"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} className="accent-life-600" /> {t('Say what each thing is')}</label>
        </div>
      )}
    </Way>
  );
}
