import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { buttonClass, quietButtonClass, useDialogFocus } from './ui';
import { readSafeQuestion } from './SafeFor';
import { dateLocale, language, t, said as sayIt } from '../lang.js';
import { saidResultDetail } from '../saidLines.js';
import { Mark } from './Icon';
import { usePhotoSearch } from './PhotoSearch';
import { useAi } from './useAi';
import { getVoiceFile, listenCan, listenHere, stopListeningHere } from '../device/listenHere';
import { searchSettings } from '../findSetting.js';
import { inApp } from '../where';
import { PHONE_VOICE, phoneListen, phoneStopListening, phoneVoiceCan, phoneVoiceOn, setPhoneVoiceOn } from '../device/phoneVoice';

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : undefined;

/**
 * Voice search, only where the voice is turned into words on this device. Some browsers send the audio to their maker's
 * servers (Chrome's usual voice typing sends it to Google), and a page cannot always tell. So the mic shows only when the
 * browser says it has its voice typing here on the device ("processLocally" and `available` say so). Otherwise it is hidden.
 * The phone apps' web views have no voice typing, so there the mic uses the phone itself (device/listenHere.js), and the
 * sound stays on the phone. An Android phone that cannot do that is offered its usual voice typing (device/phoneVoice.js).
 * That may send the sound to Google, so it is off until the person turns it on, from the mic itself or in Settings, with
 * the sentence on screen first.
 */
function useLocalVoice() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let gone = false;
    // Not inside the phone apps: their web views have no voice typing, the phone itself listens (below), and asking a web
    // view about on-device voice typing is what closed the Android app when search opened.
    if (!inApp() && Recognition && typeof Recognition.available === 'function') {
      Promise.resolve(Recognition.available({ langs: [dateLocale()], processLocally: true })).then((state) => { if (!gone && state === 'available') setOk(true); }).catch(() => {});
    }
    return () => { gone = true; };
  }, []);
  return ok;
}

/** In the Android app: whether the phone has voice typing to offer (on or off), asked once it is known whether it needs it. */
function usePhoneVoice(here) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (here === null || here === 'yes') { setOk(false); return undefined; }
    let gone = false;
    phoneVoiceCan().then((can) => { if (!gone) setOk(can); });
    return () => { gone = true; };
  }, [here]);
  return ok;
}

/** In the phone apps: whether the phone turns speech into words by itself ('yes', 'download', 'no'), or null while asking. */
function useListenHere() {
  const [can, setCan] = useState(null);
  useEffect(() => {
    let gone = false;
    listenCan().then((answer) => { if (!gone) setCan(answer); });
    return () => { gone = true; };
  }, []);
  return [can, setCan];
}

/** The parts of Settings this person has (settingsList.js), fetched when the search opens, and the ones that answer what was typed. */
function useSettings(user, query, kind) {
  const [groups, setGroups] = useState([]);
  useEffect(() => {
    let gone = false;
    import('../settingsList.js').then((m) => { if (!gone) setGroups(m.visibleGroups(user)); }).catch(() => { /* the rest of the search still works */ });
    return () => { gone = true; };
  }, [user]);
  if (!query.trim() || (kind && kind !== 'setting') || readSafeQuestion(query)) return { first: [], more: [] };
  const { page, first, more } = searchSettings(groups, query, { spanish: language === 'es' });
  const row = ({ group: g, section: s }) => ({
    kind: 'setting', id: s ? `${g.id}-${s.id}` : g.id, icon: g.icon, title: s ? s.title : g.label,
    detail: s ? `${t('Settings')} › ${g.label}` : t('Settings'), link: s ? `/settings/${g.id}#${s.id}` : `/settings/${g.id}`,
  });
  return { first: [...(page ? [{ kind: 'setting', id: 'all', icon: 'settings', title: t('Settings'), detail: null, link: '/settings' }] : []), ...first.map(row)], more: more.map(row) };
}

const KINDS = [['', 'Everything'], ['recipe', 'Recipes'], ['grocery', 'Groceries'], ['thing', 'Things'], ['place', 'Places'], ['title', 'Collection'], ['list', 'Lists'], ['service', 'Home lab'], ['project', 'Projects'], ['job', 'Upkeep'], ['license', 'Licenses'], ['pet', 'Pets'], ['plan', 'Plans'], ['event', 'Calendar'], ['routine', 'Routines'], ['manual', 'House Manual'], ['jotting', 'Jottings'], ['tag', 'Tags'], ['setting', 'Settings']];
/** The heading over each kind of answer, when a search finds more than one kind. */
const KIND_LABEL = { ...Object.fromEntries(KINDS), pantry: 'Pantry' };
/** The answers with each kind kept together, in the order each kind first shows up, so the best answer is still first. */
export function byKind(rows) {
  const order = [];
  for (const r of rows) if (!order.includes(r.kind)) order.push(r.kind);
  return order.flatMap((kind) => rows.filter((r) => r.kind === kind));
}

/**
 * One search across everything in Life Is: a box in the header, or "/" from anywhere
 * (but not while typing in a field), then a window of answers that each lead to their own page.
 */
export default function Search({ user }) {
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
      {/* The button is 44px to tap. On a phone its pill stays 36px wide and the button reaches 4px into the gap on each side,
          so the bar keeps room for the longest section word at 320px. */}
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Search everything in Life Is')}
        className="group -mx-1 flex min-h-11 min-w-11 items-center justify-center text-left text-sm text-white/90 sm:mx-0">
        <span className="flex items-center gap-2 rounded-full bg-white/10 px-2.5 py-1.5 group-hover:bg-white/20 sm:px-3">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" /><path d="M13 13l4 4" strokeLinecap="round" />
          </svg>
          <span className="hidden lg:inline">{t('Search…')}</span>
          <kbd className="hidden rounded bg-white/10 px-1.5 font-sans text-[11px] text-white lg:inline">/</kbd>
        </span>
      </button>
      {open && <SearchWindow user={user} onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchWindow({ user, onClose }) {
  const navigate = useNavigate();
  const box = useRef(null);
  useDialogFocus(box);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  // The Home lab filter shows only once there is a Home lab link to find.
  const [hasLab, setHasLab] = useState(false);
  useEffect(() => { axios.get('/api/home-services').then(({ data }) => setHasLab((data?.services?.length ?? 0) > 0)).catch(() => {}); }, []);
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
    r.lang = dateLocale(); r.interimResults = true; r.continuous = false; r.processLocally = true;
    r.onresult = (e) => setQuery(Array.from(e.results).map((x) => x[0].transcript).join(' ').trim());
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    heard.current = r;
    try { r.start(); setListening(true); } catch { setListening(false); }
  };
  // The phone app's mic, heard by the phone itself where it can.
  const [here, setHere] = useListenHere();
  const hereBusy = useRef(false);
  useEffect(() => () => { if (hereBusy.current) stopListeningHere(); }, []);
  // Its usual voice typing, where it cannot: asks first while that is off, then listens once per tap.
  const phone = usePhoneVoice(here) && !voice;
  const onHere = !voice && here === 'yes';
  const canFetch = !voice && here === 'download';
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
  const hearHere = async () => {
    if (hereBusy.current) { stopListeningHere(); return; }
    hereBusy.current = true; setVoiceProblem(''); setListening(true);
    try { const words = await listenHere(setQuery); if (words) setQuery(words); } catch (e) { if (e.cannot) setHere('no'); setVoiceProblem(e.message); }
    hereBusy.current = false; setListening(false);
  };
  const micTap = () => {
    if (voice) { speak(); return; }
    if (onHere) { hearHere(); return; }
    if (phone && phoneOn) { hearOnPhone(); return; }
    setVoiceProblem(''); setAsking(canFetch ? 'file' : 'phone');
  };
  const fetchVoice = async () => {
    setAsking(false);
    try { await getVoiceFile(); setVoiceProblem(t('Your phone is getting its voice file. Open search again in a few minutes and tap the mic.')); } catch { setVoiceProblem(t("Your phone couldn't get its voice file. Try again later, or type instead.")); }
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
      try { next = kind === 'setting' ? [] : (await axios.get('/api/search', { params: { q, ...(kind ? { kind } : {}) } })).data; } catch { next = null; }
      if (!stale) { setFound((before) => ({ key, results: next ?? before.results })); setAt(0); }
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // The settings are looked through on this screen, not on the server. One named outright goes above everything else; the
  // ones found by another word go below, once the rest is in, so Enter never lands on one by surprise. A lone answer of the person's own is still the big card.
  const settings = useSettings(user, query, kind);
  const own = kind === 'setting' ? [] : byKind(found.results);
  const results = [...settings.first, ...own, ...(searching ? [] : settings.more)];
  const card = own.length === 1 && settings.first.length === 0 && !searching;
  // Answers of more than one kind get a small heading over each kind, so a question reads as an answer sorted by what it is.
  const grouped = !kind && new Set(results.map((r) => r.kind)).size > 1;

  const go = (r) => { onClose(); navigate(r.link); };
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
    // Kept from the page: closing puts the focus back on the search button, and the same Enter would press it again.
    if (e.key === 'Enter' && results[at]) { e.preventDefault(); go(results[at]); }
  };

  return createPortal(
    <div ref={box} tabIndex={-1} className="safe-sides fixed inset-0 z-50 flex items-start justify-center px-3 pt-16 focus:outline-none sm:px-4 sm:pt-24" role="dialog" aria-modal="true" aria-label={t('Search')}>
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-card shadow-xl dark:bg-life-800">
        <div className="flex items-center gap-1 border-b border-life-100 p-3 dark:border-life-700 sm:gap-3">
          <input autoFocus type="text" enterKeyHint="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys} aria-label={t('Search everything')}
            placeholder={t('A recipe, a thing, a place, a book, a job…')} className="min-w-0 flex-1 bg-transparent px-2 py-2 text-gray-800 placeholder-gray-400 outline-none dark:text-life-50" />
          {(voice || onHere || canFetch || phone) && (
            <button type="button" onClick={micTap} aria-pressed={listening} aria-label={listening ? t('Stop listening') : t('Search by voice')}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-full ${listening ? 'bg-life-600 text-white' : 'text-life-700 hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700'}`}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true"><rect x="7" y="2" width="6" height="10" rx="3" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" strokeLinecap="round" /></svg>
            </button>
          )}
          {photo.camera}
          <button type="button" onClick={onClose} aria-label={t('Close')} className="flex min-h-11 min-w-11 items-center justify-center text-gray-400 hover:text-gray-700">✕</button>
        </div>
        {photo.below}
        {(voice || onHere) && <p data-voice-note className="border-b border-life-100 px-4 py-2 text-xs text-gray-600 dark:border-life-700 dark:text-life-200">{t("The mic uses your device's own voice typing. Your voice stays on this device and is not sent anywhere.")}</p>}
        {phone && phoneOn && (
          <p data-voice-note data-phone-voice className="border-b border-life-100 px-4 py-2 text-xs text-gray-600 dark:border-life-700 dark:text-life-200">
            {t("The mic uses your phone's voice typing, which may send what you say to Google.")}{' '}
            <button type="button" onClick={() => turnPhoneVoice(false)} className="inline-flex min-h-11 items-center text-life-600 underline dark:text-life-200">{t('Turn off')}</button>
          </p>
        )}
        {canFetch && asking === 'file' && (
          <div data-voice-file-ask role="group" aria-label={t('Voice search on this phone')} className="space-y-2 border-b border-life-100 px-4 py-3 text-sm text-gray-700 dark:border-life-700 dark:text-life-100">
            <p>{t('Your phone can turn speech into words by itself, once it has its voice file for this language. The phone downloads that file, usually from Google. What you say stays on the phone.')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={fetchVoice} className={buttonClass}>{t('Get the voice file')}</button>
              {phone && <button type="button" onClick={() => setAsking('phone')} className={quietButtonClass}>{t("Use the phone's usual voice typing")}</button>}
              <button type="button" onClick={() => setAsking(false)} className={quietButtonClass}>{t('Not now')}</button>
            </div>
          </div>
        )}
        {phone && !phoneOn && asking === 'phone' && (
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
          {KINDS.filter(([id]) => id !== 'service' || hasLab).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setKind(id)} aria-pressed={kind === id}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm ${kind === id ? 'bg-life-600 text-white' : 'text-gray-500 hover:text-gray-800 dark:text-life-200'}`}>{t(label)}</button>
          ))}
        </div>
        <ul className="max-h-[60vh] overflow-y-auto p-2" aria-label={t('What was found')}>
          {!query.trim() ? <li className="py-6 text-center text-sm text-gray-400">{t('Type to search everything you keep here')}</li>
            : searching && results.length === 0 ? <li className="py-6 text-center text-sm text-gray-400">{t('Searching…')}</li>
              : results.length === 0 && safeAsk ? (
                <li className="space-y-1 px-3 py-6 text-center text-sm text-gray-700 dark:text-life-100" data-safe-none>
                  <p>{safeAsk.answer === 'no' ? t('Nothing is marked not {use} safe.', { use: t(safeAsk.use) }) : t('Nothing is marked {use} safe.', { use: t(safeAsk.use) })}</p>
                  <p className="text-xs text-gray-600 dark:text-life-200">{t("Things marked Not sure aren't shown.")}</p>
                </li>
              )
              : results.length === 0 ? <li className="py-6 text-center text-sm text-gray-400">{t('Nothing found')}</li>
                : results.map((r, i) => (card && r === own[0] ? (
                  <li key={`${r.kind}-${r.id}`}>
                    <button type="button" onClick={() => go(r)} data-answer-card
                      className="flex w-full min-h-[44px] items-start gap-3 rounded-2xl bg-life-50 px-4 py-5 text-left dark:bg-life-700">
                      <span className="text-3xl"><Mark of={r.icon} size={30} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-2xl font-semibold text-life-800 dark:text-life-50">{r.title}</span>
                        {r.place
                          ? <span className="mt-1 block break-words text-base text-gray-700 dark:text-life-100"><span className="text-sm text-gray-500 dark:text-life-300">{t('Lives in')}</span><br />{r.place}</span>
                          : r.detail && <span className="mt-1 block break-words text-base text-gray-700 dark:text-life-100">{saidResultDetail(r)}</span>}
                      </span>
                    </button>
                    {r.map && (
                      <Link to={`/things/places/${r.map.room}/map?spot=${r.map.spot}&find=${encodeURIComponent(r.title)}`} onClick={onClose} className="mt-1 inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-life-700 underline dark:text-life-100">{t('Show on the room map')}</Link>
                    )}
                  </li>
                ) : (
                  <li key={`${r.kind}-${r.id}`}>
                    {grouped && (i === 0 || results[i - 1].kind !== r.kind) && (
                      <p data-found-kind={r.kind} className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-life-300">{t(KIND_LABEL[r.kind] ?? 'Everything')}</p>
                    )}
                    <button type="button" onClick={() => go(r)} onMouseEnter={() => setAt(i)}
                      {...(r.kind === 'setting' ? { 'data-setting-found': r.id } : {})}
                      className={`flex w-full items-baseline gap-2 rounded-xl px-3 py-2 text-left ${i === at ? 'bg-life-50 dark:bg-life-700' : ''}`}>
                      <Mark of={r.icon} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-800 dark:text-life-50">{r.title}</span>
                        {r.detail && <span className={`block text-xs text-gray-500 dark:text-life-300 ${r.safe_for ? 'break-words' : 'truncate'}`}>{saidResultDetail(r)}</span>}
                      </span>
                    </button>
                  </li>
                )))}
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
