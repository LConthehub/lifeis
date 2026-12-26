import { useEffect, useState } from 'react';
import { OnOffBox } from './OnOff';
import ServiceRow from './ServiceRow';
import { buttonClass, Field, inputClass, quietButtonClass } from './ui';
import { forgetTv, findTv, cleanCode, sendToTv, setTvConfig, tvConfig, TV_SENDS } from '../tvScreen.js';
import { t, dateLocale } from '../lang.js';

/**
 * The TV screen, in Settings (Connections): pair the Life Is TV app on a TV at home, and let this page send it a locked
 * copy of the week and the grocery list. Off to begin with. The words say what is sent and to whom (tvScreen.js).
 */
export function TvScreenService() {
  const [config, setConfig] = useState(tvConfig);
  const [address, setAddress] = useState(config.address);
  const [code, setCode] = useState(config.code);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const again = () => setConfig(tvConfig());
    window.addEventListener('lifeis:tv', again);
    return () => window.removeEventListener('lifeis:tv', again);
  }, []);
  const paired = Boolean(config.address && config.code);
  const sentWords = config.sentAt ? new Date(config.sentAt).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' }) : '';

  async function pair(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const found = await findTv(address);
      const clean = cleanCode(code);
      setTvConfig({ address: found, code: clean, on: true, error: '' });
      if (!(await sendToTv())) setError(tvConfig().error);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function now() { setBusy(true); setError(''); if (!(await sendToTv())) setError(tvConfig().error); setBusy(false); }
  const turn = (next) => { setTvConfig({ on: next }); if (next) now(); };

  return (
    <ServiceRow icon="show" title={t('TV screen')} line={t('Show the week and the grocery list on a TV at home.')} on={config.on && paired} anchors={['tv-screen']} data-tv-screen-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {t(TV_SENDS)}
      </p>
      {paired ? (
        <div className="mt-2 space-y-2">
          <OnOffBox name="tv-screen-on" label={t('Send to the TV')} checked={config.on} onChange={turn} />
          <p className="text-sm text-gray-700 dark:text-life-100" data-tv-status>
            {t('Paired with {address}.', { address: config.address.replace('http://', '') })}{sentWords ? ` ${t('Last sent at {time}.', { time: sentWords })}` : ''}
          </p>
          <p className="text-xs text-gray-600 dark:text-life-200">{t('It sends while Life Is is open at home, about every 5 minutes. The TV shows how old its copy is.')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={now} disabled={busy} className={buttonClass}>{t('Send now')}</button>
            <button type="button" onClick={() => { forgetTv(); setAddress(''); setCode(''); setError(''); }} className={quietButtonClass}>{t('Forget this TV')}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={pair} className="mt-2 space-y-3">
          <p className="text-sm text-gray-700 dark:text-life-100">{t('Open the Life Is TV app on the TV. It shows an address and a code.')}</p>
          <Field label={t('Address on the TV')}><input value={address} onChange={(e) => setAddress(e.target.value)} inputMode="decimal" autoCapitalize="none" autoCorrect="off" className={inputClass} placeholder="192.168.0.20" name="tv-address" /></Field>
          <Field label={t('Code on the TV')}><input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoCorrect="off" className={inputClass} placeholder="ABCD-2345" name="tv-code" /></Field>
          <button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Pairing...') : t('Pair and send')}</button>
        </form>
      )}
      {(error || (paired && config.error)) && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300" data-tv-error>{error || config.error}</p>}
    </ServiceRow>
  );
}
