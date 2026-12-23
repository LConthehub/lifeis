import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { buttonClass, quietButtonClass, useDialogFocus } from './ui';
import { readSafeQuestion } from './SafeFor';
import { t, said as sayIt } from '../lang.js';
import { saidResultDetail } from '../saidLines.js';
import { Mark } from './Icon';
import { usePhotoSearch } from './PhotoSearch';
import { useAi } from './useAi';
import { PHONE_VOICE, phoneListen, phoneStopListening, phoneVoiceCan, phoneVoiceOn, setPhoneVoiceOn } from '../device/phoneVoice';

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

/**
 * Voice search, only where the voice is turned into words on this device. Some browsers send the audio to their maker's
 * servers (Chrome's usual voice typing sends it to Google), and a page cannot always tell. So the mic shows only when the
 * browser says it has its voice typing here on the device ("processLocally" and `available` say so). Otherwise it is hidden.
 * The Android app's web view has no voice typing, so there the mic uses the phone's own (device/phoneVoice.js). That may
 * send the sound to Google, so it is off until the person turns it on, from the mic itself or in Settings, with the
 * sentence on screen first.
 */
function useLocalVoice() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let gone = false;
    if (Recognition && typeof Recognition.available === 'function') {
      Promise.resolve(Recognition.available({ langs: ['en-US'], processLocally: true })).then((state) => { if (!gone && state === 'available') setOk(true); }).catch(() => {});
    }
    return () => { gone = true; };
  }, []);
  return ok;
}

/** In the Android app: whether the phone has voice typing to offer (on or off). */
function usePhoneVoice() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let gone = false;
    phoneVoiceCan().then((can) => { if (!gone) setOk(can); });
    return () => { gone = true; };
  }, []);
  return ok;
}

const KINDS = [['', 'Everything'], ['recipe', 'Recipes'], ['grocery', 'Groceries'], ['thing', 'Things'], ['place', 'Places'], ['title', 'Collection'], ['list', 'Lists'], ['service', 'Home lab'], ['project', 'Projects'], ['job', 'Upkeep'], ['license', 'Licenses'], ['pet', 'Pets'], ['plan', 'Plans'], ['event', 'Calendar'], ['routine', 'Routines'], ['tag', 'Tags']];

/**
 * One search across everything in Life Is: a box in the header, or "/" from anywhere
 * (but not while typing in a field), then a window of answers that each lead to their own page.
 */
export default function Search() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
      const el = document.activeElement;
      const typing = el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (e.key === '/' && !open && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setOpen(true); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Search everything in Life Is')}
        className="flex items-center gap-2 rounded-full bg-white/10 px-2.5 py-1.5 sm:px-3 text-left text-sm text-white/90 hover:bg-white/20">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" /><path d="M13 13l4 4" strokeLinecap="round" />
        </svg>
        <span className="hidden lg:inline">{t('Search…')}</span>
        <kbd className="hidden rounded bg-white/10 px-1.5 font-sans text-[11px] text-white lg:inline">/</kbd>
      </button>
      {open && <SearchWindow onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchWindow({ onClose }) {
  const navigate = useNavigate();
  const box = useRef(null);
  useDialogFocus(box);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  // The answers on screen are kept with the search they belong to, so "Nothing found" only ever shows for a
  // search that has finished.
  const [found, setFound] = useState({ key: '', results: [] });
  const [at, setAt] = useState(0);
  const key = `${kind}:${query.trim()}`;
  const searching = found.key !== key;
  const safeAsk = readSafeQuestion(query);
  const voice = useLocalVoice();
  const photo = usePhotoSearch({ onClose, setQuery });
  const ai = useAi();
  // Where AI is not set up, one quiet line, never to kids' sign-ins (search is for adults) and never once hidden.
  const offerAi = ai.canShow && ai.status.available && !ai.status.enabled;
  const [listening, setListening] = useState(false);
  const heard = useRef(null);
  useEffect(() => () => { try { heard.current?.abort(); } catch { /* already stopped */ } }, []);
  const speak = () => {
    if (listening) { heard.current?.stop(); return; }
    const r = new Recognition();
    r.lang = 'en-US'; r.interimResults = true; r.continuous = false; r.processLocally = true;
    r.onresult = (e) => setQuery(Array.from(e.results).map((x) => x[0].transcript).join(' ').trim());
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    heard.current = r;
    try { r.start(); setListening(true); } catch { setListening(false); }
  };
  // The phone app's mic: asks first while voice search is off, then listens once per tap.
  const phone = usePhoneVoice() && !voice;
  const [phoneOn, setPhoneOn] = useState(phoneVoiceOn);
  const [asking, setAsking] = useState(false);
  const [voiceProblem, setVoiceProblem] = useState('');
  const phoneBusy = useRef(false);
  useEffect(() => () => { if (phoneBusy.current) phoneStopListening(); }, []);
  const hearOnPhone = async () => {
    if (phoneBusy.current) { phoneStopListening(); return; }
    phoneBusy.current = true; setVoiceProblem(''); setListening(true);
    try { const words = await phoneListen(); if (words) setQuery(words); } catch (e) { setVoiceProblem(sayIt(e.message)); }
    phoneBusy.current = false; setListening(false);
  };
  const micTap = () => {
    if (!phone) { speak(); return; }
    if (!phoneOn) { setAsking(true); return; }
    hearOnPhone();
  };
  const turnPhoneVoice = (on) => {
    setPhoneVoiceOn(on); setPhoneOn(on); setAsking(false); setVoiceProblem('');
    if (on) hearOnPhone(); else if (phoneBusy.current) phoneStopListening();
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) { setFound({ key: '', results: [] }); return undefined; }
    let stale = false;
    const timer = setTimeout(async () => {
      let next = null;
      try { next = (await axios.get('/api/search', { params: { q, ...(kind ? { kind } : {}) } })).data; } catch { next = null; }
      if (!stale) { setFound((before) => ({ key, results: next ?? before.results })); setAt(0); }
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (r) => { onClose(); navigate(r.link); };
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, found.results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
    if (e.key === 'Enter' && found.results[at]) go(found.results[at]);
  };

  return createPortal(
    <div ref={box} tabIndex={-1} className="safe-sides fixed inset-0 z-50 flex items-start justify-center px-3 pt-16 focus:outline-none sm:px-4 sm:pt-24" role="dialog" aria-modal="true" aria-label={t('Search')}>
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-card shadow-xl dark:bg-life-800">
        <div className="flex items-center gap-1 border-b border-life-100 p-3 dark:border-life-700 sm:gap-3">
          <input autoFocus type="text" enterKeyHint="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys} aria-label={t('Search everything')}
            placeholder={t('A recipe, a thing, a place, a book, a job…')} className="min-w-0 flex-1 bg-transparent px-2 py-2 text-gray-800 placeholder-gray-400 outline-none dark:text-life-50" />
          {(voice || phone) && (
            <button type="button" onClick={micTap} aria-pressed={listening} aria-label={listening ? t('Stop listening') : t('Search by voice')}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-full ${listening ? 'bg-life-600 text-white' : 'text-life-700 hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700'}`}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true"><rect x="7" y="2" width="6" height="10" rx="3" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" strokeLinecap="round" /></svg>
            </button>
          )}
          {photo.camera}
          <button type="button" onClick={onClose} aria-label={t('Close')} className="flex min-h-11 min-w-11 items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
        </div>
        {photo.below}
        {voice && <p data-voice-note className="border-b border-life-100 px-4 py-2 text-xs text-gray-600 dark:border-life-700 dark:text-life-200">{t("The mic uses your device's own voice typing. Your voice stays on this device and is not sent anywhere.")}</p>}
        {phone && phoneOn && (
          <p data-voice-note data-phone-voice className="border-b border-life-100 px-4 py-2 text-xs text-gray-600 dark:border-life-700 dark:text-life-200">
            {t("The mic uses your phone's voice typing, which may send what you say to Google.")}{' '}
            <button type="button" onClick={() => turnPhoneVoice(false)} className="inline-flex min-h-11 items-center text-life-600 underline dark:text-life-200">{t('Turn off')}</button>
          </p>
        )}
        {phone && !phoneOn && asking && (
          <div data-phone-voice-ask role="group" aria-label={t('Turn on voice search')} className="space-y-2 border-b border-life-100 px-4 py-3 text-sm text-gray-700 dark:border-life-700 dark:text-life-100">
            <p><span className="font-medium">{t('What it sends:')}</span> {sayIt(PHONE_VOICE.sends)}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => turnPhoneVoice(true)} className={buttonClass}>{t('Turn on voice search')}</button>
              <button type="button" onClick={() => setAsking(false)} className={quietButtonClass}>{t('Not now')}</button>
            </div>
          </div>
        )}
        {voiceProblem && <p role="status" data-voice-problem className="border-b border-life-100 px-4 py-2 text-sm text-gray-700 dark:border-life-700 dark:text-life-100">{voiceProblem}</p>}
        <div className="flex gap-1 overflow-x-auto border-b border-life-100 px-3 py-2 dark:border-life-700" role="group" aria-label={t('What to search')}>
          {KINDS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setKind(id)} aria-pressed={kind === id}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm ${kind === id ? 'bg-life-600 text-white' : 'text-gray-500 hover:text-gray-800 dark:text-life-200'}`}>{t(label)}</button>
          ))}
        </div>
        <ul className="max-h-[60vh] overflow-y-auto p-2" aria-label={t('What was found')}>
          {!query.trim() ? <li className="py-6 text-center text-sm text-gray-400">{t('Type to search everything you keep here')}</li>
            : searching && found.results.length === 0 ? <li className="py-6 text-center text-sm text-gray-400">{t('Searching…')}</li>
              : found.results.length === 0 && safeAsk ? (
                <li className="space-y-1 px-3 py-6 text-center text-sm text-gray-700 dark:text-life-100" data-safe-none>
                  <p>{safeAsk.answer === 'no' ? t('Nothing is marked not {use} safe.', { use: t(safeAsk.use) }) : t('Nothing is marked {use} safe.', { use: t(safeAsk.use) })}</p>
                  <p className="text-xs text-gray-600 dark:text-life-200">{t("Things marked Not sure aren't shown.")}</p>
                </li>
              )
              : found.results.length === 0 ? <li className="py-6 text-center text-sm text-gray-400">{t('Nothing found')}</li>
                : found.results.length === 1 && !searching ? (
                  <li key={`${found.results[0].kind}-${found.results[0].id}`}>
                    <button type="button" onClick={() => go(found.results[0])} data-answer-card
                      className="flex w-full min-h-[44px] items-start gap-3 rounded-2xl bg-life-50 px-4 py-5 text-left dark:bg-life-700">
                      <span className="text-3xl"><Mark of={found.results[0].icon} size={30} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-2xl font-semibold text-life-800 dark:text-life-50">{found.results[0].title}</span>
                        {found.results[0].place
                          ? <span className="mt-1 block break-words text-base text-gray-700 dark:text-life-100"><span className="text-sm text-gray-500 dark:text-life-300">{t('Lives in')}</span><br />{found.results[0].place}</span>
                          : found.results[0].detail && <span className="mt-1 block break-words text-base text-gray-700 dark:text-life-100">{saidResultDetail(found.results[0])}</span>}
                      </span>
                    </button>
                    {found.results[0].map && (
                      <Link to={`/things/places/${found.results[0].map.room}/map?spot=${found.results[0].map.spot}&find=${encodeURIComponent(found.results[0].title)}`} onClick={onClose} className="mt-1 inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-life-700 underline dark:text-life-100">{t('Show on the room map')}</Link>
                    )}
                  </li>
                )
                : found.results.map((r, i) => (
                  <li key={`${r.kind}-${r.id}`}>
                    <button type="button" onClick={() => go(r)} onMouseEnter={() => setAt(i)}
                      className={`flex w-full items-baseline gap-2 rounded-xl px-3 py-2 text-left ${i === at ? 'bg-life-50 dark:bg-life-700' : ''}`}>
                      <Mark of={r.icon} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-800 dark:text-life-50">{r.title}</span>
                        {r.detail && <span className={`block text-xs text-gray-500 dark:text-life-300 ${r.safe_for ? 'break-words' : 'truncate'}`}>{saidResultDetail(r)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
        </ul>
        {offerAi && (
          <p className="flex flex-wrap items-center gap-x-3 border-t border-life-100 px-4 py-1 text-xs text-gray-600 dark:border-life-700 dark:text-life-200" data-ai-offer>
            <span>{t('Want to ask questions in your own words? AI is optional.')}</span>
            <span className="flex gap-3">
              <Link to="/settings/ai" onClick={onClose} className="inline-flex min-h-11 items-center text-life-700 underline dark:text-life-100" data-ai-offer-set>{t('Set it up')}</Link>
              <button type="button" onClick={() => ai.hide(true).catch(() => {})} className="inline-flex min-h-11 items-center text-life-700 underline dark:text-life-100" data-ai-offer-hide>{t('Hide AI')}</button>
            </span>
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
