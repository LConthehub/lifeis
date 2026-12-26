import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { OnOffBox } from './OnOff';
import ServiceRow from './ServiceRow';
import { buttonClass, Field, inputClass, quietButtonClass } from './ui';
import Scanner from './Scanner';
import { SCREENS, forgetTv, findTv, pairWithTv, parseTvQr, scanForTvs, sendToTv, setTvConfig, tvConfig, TV_SENDS } from '../tvScreen.js';
import { t, dateLocale } from '../lang.js';

/**
 * The TV screen, in Settings (Connections): pair the Life Is TV app on a TV at home, and let this page send it a locked
 * copy of the week and the grocery list. Off to begin with. The words say what is sent and to whom (tvScreen.js).
 * Three ways to pair, none needing a camera: find the TV on the Wi-Fi and type its short code (first), scan the picture
 * on the TV, or type the TV's address and code (last).
 */
export function TvScreenService() {
  const [config, setConfig] = useState(tvConfig);
  const [mode, setMode] = useState('find'); // find | scan | type
  const [tvs, setTvs] = useState(null); // null: not looked yet
  const [looking, setLooking] = useState('');
  const [chosen, setChosen] = useState(null); // { address, name }
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stop = useRef({ now: false });
  const [albums, setAlbums] = useState(null); // null: not loaded; { albums, chosen }
  const [albumError, setAlbumError] = useState('');
  async function loadAlbums() {
    setAlbumError('');
    try { setAlbums((await axios.get('/api/photos/albums')).data); } catch (err) { setAlbumError(err?.response?.data?.error ?? err.message); }
  }
  async function chooseAlbum(id, on) {
    const chosen = on ? [...albums.chosen, id] : albums.chosen.filter((x) => x !== id);
    setAlbums({ ...albums, chosen });
    await axios.put('/api/photos/tv-albums', { ids: chosen });
    setTvConfig({ photosAt: 0 });
  }
  const SCREEN_WORDS = { week: t('Week and groceries'), meals: t('Meals'), photos: t('Photos'), both: t('Meals and photos') };
  useEffect(() => {
    const again = () => setConfig(tvConfig());
    window.addEventListener('lifeis:tv', again);
    return () => { window.removeEventListener('lifeis:tv', again); stop.current.now = true; };
  }, []);
  const paired = Boolean(config.address && config.key);
  const sentWords = config.sentAt ? new Date(config.sentAt).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' }) : '';

  async function look() {
    stop.current = { now: false };
    setError(''); setTvs([]); setChosen(null); setLooking(t('Looking...'));
    const found = await scanForTvs(setLooking, stop.current);
    if (stop.current.now) return;
    setLooking(''); setTvs(found);
    if (found.length === 1) setChosen(found[0]);
  }
  async function finish(where, typedCode) {
    setBusy(true); setError('');
    try {
      await pairWithTv(where, typedCode);
      if (!(await sendToTv())) setError(tvConfig().error);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function pairChosen(e) { e.preventDefault(); if (chosen) await finish(chosen.address, code); }
  async function pairTyped(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const one = await findTv(address); setBusy(false); await finish(one.address, code); } catch (err) { setError(err.message); setBusy(false); }
  }
  // The scanner keeps its camera on while this function stays the same one, so what it needs is kept in a ref.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const scanned = useCallback((text) => {
    const got = parseTvQr(text);
    setMode('find');
    if (!got) { setError(t('That is not the picture on the Life Is TV. Open the Life Is TV app and scan the one it shows.')); return; }
    finishRef.current(`http://${got.address}:8765`, got.code);
  }, []);
  async function now() { setBusy(true); setError(''); if (!(await sendToTv())) setError(tvConfig().error); setBusy(false); }
  const turn = (next) => { setTvConfig({ on: next }); if (next) now(); };
  const pick = (next) => { stop.current.now = true; setError(''); setMode(next); };

  return (
    <ServiceRow icon="show" title={t('TV screen')} line={t('Show the week and the grocery list on a TV at home.')} on={config.on && paired} anchors={['tv-screen']} data-tv-screen-setting>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-sends>
        <span className="font-medium">{t("What it's sent:")}</span> {t(TV_SENDS)}
      </p>
      {paired ? (
        <div className="mt-2 space-y-2">
          <OnOffBox name="tv-screen-on" label={t('Send to the TV')} checked={config.on} onChange={turn} />
          <p className="text-sm text-gray-700 dark:text-life-100" data-tv-status>
            {t('Paired with {name}.', { name: config.name || config.address.replace('http://', '') })}{sentWords ? ` ${t('Last sent at {time}.', { time: sentWords })}` : ''}
          </p>
          <p className="text-xs text-gray-600 dark:text-life-200">{t('It sends while Life Is is open at home, about every 5 minutes. The TV shows how old its copy is.')}</p>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">{t('What the TV shows')}</legend>
            {SCREENS.map((id) => (
              <label key={id} className="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="radio" name="tv-screen-view" checked={config.screen === id} onChange={() => { setTvConfig({ screen: id, photosAt: 0 }); now(); }} /> {SCREEN_WORDS[id]}
              </label>
            ))}
          </fieldset>
          {(config.screen === 'photos' || config.screen === 'both') && (
            <div className="space-y-2" data-tv-albums>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('Only albums you pick here are shown. They come from your own Immich. The key stays in Life Is and never goes to the TV.')}</p>
              {!albums && <button type="button" onClick={loadAlbums} className={`${quietButtonClass} min-h-[44px]`}>{t('Choose albums')}</button>}
              {albumError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{albumError}</p>}
              {config.photoError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{config.photoError}</p>}
              {albums && !albums.albums.length && <p className="text-sm">{t('No albums in Immich yet.')}</p>}
              {albums?.albums.map((a) => (
                <label key={a.id} className="flex min-h-[44px] items-center gap-2 text-sm">
                  <input type="checkbox" checked={albums.chosen.includes(a.id)} onChange={(e) => chooseAlbum(a.id, e.target.checked)} /> {a.name} <span className="opacity-70">({a.count})</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={now} disabled={busy} className={`${buttonClass} min-h-[44px]`}>{t('Send now')}</button>
            <button type="button" onClick={() => { forgetTv(); setTvs(null); setChosen(null); setCode(''); setError(''); }} className={`${quietButtonClass} min-h-[44px]`}>{t('Forget this TV')}</button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-gray-700 dark:text-life-100">{t('Open the Life Is TV app on the TV. It shows a code.')}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('How to pair')}>
            <button type="button" aria-pressed={mode === 'find'} onClick={() => pick('find')} className={`${mode === 'find' ? buttonClass : quietButtonClass} min-h-[44px]`}>{t('Find my TV')}</button>
            <button type="button" aria-pressed={mode === 'scan'} onClick={() => pick('scan')} className={`${mode === 'scan' ? buttonClass : quietButtonClass} min-h-[44px]`} data-tv-scan>{t('Scan the picture')}</button>
            <button type="button" aria-pressed={mode === 'type'} onClick={() => pick('type')} className={`${mode === 'type' ? buttonClass : quietButtonClass} min-h-[44px]`}>{t('Type the address')}</button>
          </div>
          {mode === 'find' && (
            <div className="space-y-3">
              {tvs === null && <>
                <p className="text-sm text-gray-700 dark:text-life-100">{t('Life Is asks the addresses on your Wi-Fi if a Life Is TV is there. It sends nothing of yours and nothing leaves your home.')}</p>
                <button type="button" onClick={look} className={`${buttonClass} min-h-[44px]`}>{t('Look for my TV')}</button>
              </>}
              {looking && <p role="status" className="text-sm text-gray-700 dark:text-life-100">{looking}</p>}
              {tvs && !looking && !tvs.length && <p className="text-sm text-gray-700 dark:text-life-100">{t('No Life Is TV answered. Is its app open, and is this phone on the same Wi-Fi? You can also scan the picture or type the address.')} <button type="button" onClick={look} className="underline">{t('Look again')}</button></p>}
              {tvs?.length > 0 && !chosen && <ul className="space-y-2">{tvs.map((one) => (
                <li key={one.address}><button type="button" onClick={() => setChosen(one)} className={`${quietButtonClass} min-h-[44px] w-full text-left`}>{one.name}<span className="ml-2 text-sm opacity-70">{one.address.replace('http://', '').replace(':8765', '')}</span></button></li>
              ))}</ul>}
              {chosen && (
                <form onSubmit={pairChosen} className="space-y-3">
                  <p className="text-sm font-medium">{chosen.name}</p>
                  <Field label={t('Code on the TV')}><input value={code} onChange={(e) => setCode(e.target.value)} type="text" autoCapitalize="characters" autoCorrect="off" spellCheck="false" className={inputClass} placeholder="ABCD-2345" name="tv-code" /></Field>
                  <button type="submit" disabled={busy} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Pairing...') : t('Pair and send')}</button>
                </form>
              )}
            </div>
          )}
          {mode === 'scan' && <div><Scanner onCode={scanned} label={t('Point the camera at the picture on the TV')} /></div>}
          {mode === 'type' && (
            <form onSubmit={pairTyped} className="space-y-3">
              <Field label={t('Address on the TV')}><input value={address} onChange={(e) => setAddress(e.target.value)} type="text" autoCapitalize="none" autoCorrect="off" spellCheck="false" className={inputClass} placeholder="192.168.0.20" name="tv-address" /></Field>
              <Field label={t('Code on the TV')}><input value={code} onChange={(e) => setCode(e.target.value)} type="text" autoCapitalize="characters" autoCorrect="off" spellCheck="false" className={inputClass} placeholder="ABCD-2345" name="tv-code" /></Field>
              <button type="submit" disabled={busy} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Pairing...') : t('Pair and send')}</button>
            </form>
          )}
        </div>
      )}
      {(error || (paired && config.error)) && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300" data-tv-error>{error || config.error}</p>}
    </ServiceRow>
  );
}
