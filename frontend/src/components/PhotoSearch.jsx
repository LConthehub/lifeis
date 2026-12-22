import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import Icon from './Icon';
import { chat } from '../assistantChat';
import { photoHandoff } from '../photoHandoff';
import { PhotoChoice, READERS, canReadHere } from './PhotoChoice';
import { guessPhotoKind } from './photoKind';
import { useFeatureGate } from './PaidGate';
import { useAi } from './useAi';
import { t } from '../lang.js';
import { quietButtonClass, errorMessage } from './ui';

// The camera in the search window. Step 1 of reading a photo happens on this device with the reader built into Life Is, so
// it needs no AI and is there for every adult. The photo goes to an AI only when the person taps "Ask my AI what it is" or
// "Price sign or item", and only if they have one at an address turned on and not hidden. It is held in memory only.

/** Tells the chat button to open, so an answer put in the shared chat is seen. (On Home the Ask box is already on screen.) */
export const OPEN_CHAT = 'lifeis:open-chat';

const FEATURE = { receipt: () => t('Reading a receipt'), recipe: () => t('Reading a recipe photo'), note: () => t('Scanning a handwritten note') };

/** The first few useful words read off a photo, to search for. Empty when there are none. */
export function searchWords(words) {
  const seen = new Set();
  const out = [];
  for (const w of String(words || '').split(/[^\p{L}'’]+/u)) {
    const word = w.replace(/^['’]+|['’]+$/g, '');
    if (word.length < 3 || !/\p{L}{3}/u.test(word) || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    out.push(word);
    if (out.length === 4) break;
  }
  return out.join(' ');
}

/**
 * The camera button and what goes with it. Returns { camera, below, busy }: put `camera` beside the mic and `below` under
 * the field. Nothing is shown while a photo can't be read here and there is no AI to read it.
 */
export function usePhotoSearch({ onClose, setQuery }) {
  const { status, canShow } = useAi();
  const navigate = useNavigate();
  const gate = useFeatureGate();
  const [pending, setPending] = useState(null);       // { file, words }: a photo that could not be told apart, until the person says what it is of (memory only)
  const [looking, setLooking] = useState(null);       // while a photo is being looked at: { step: 'device' | 'ai', say }
  const [hint, setHint] = useState('');
  const [error, setError] = useState('');
  const runId = useRef(0);                            // each look at a photo has its own number; an answer from an older one is ignored
  useEffect(() => () => { runId.current += 1; }, []);

  const here = canReadHere();
  // An AI at an address, turned on and not hidden, with somewhere to show its answer. Never offered once the trial has ended.
  const aiOn = canShow && Boolean(status?.enabled) && status.source === 'address' && status.show !== 'nowhere' && !gate.ended;
  const busy = Boolean(looking);
  if (!here && !aiOn) return { camera: null, below: null, busy };

  const stop = () => { runId.current += 1; setLooking(null); setPending(null); setHint(''); setError(''); photoHandoff.clear(); };
  const handOver = (kind, file, how) => { photoHandoff.give(kind, file, how); onClose(); navigate(READERS[kind]); };
  const showChat = () => { onClose(); window.dispatchEvent(new Event(OPEN_CHAT)); };
  const addSign = (data) => chat.addTurns([{ role: 'user', text: t('A photo from the store') }, { role: 'assistant', text: data.answer, given: data.given, suggestions: data.suggestions || [] }]);

  const look = async (file) => {
    const was = chat.epoch();
    const run = runId.current + 1;
    runId.current = run;
    const live = () => runId.current === run && chat.epoch() === was;
    setError(''); setHint(''); setPending(null); photoHandoff.clear();
    let words = '';
    if (here) {
      setLooking({ step: 'device', say: t('Looking at your photo on this device…') });
      try { const { readPhotos } = await import('./readPhoto'); words = await readPhotos([file]); } catch { words = ''; }
      if (!live()) return;
    }
    const guess = words.trim() ? guessPhotoKind(words).kind : 'unsure';
    setLooking(null);
    if (guess !== 'unsure' && here) {
      // Clear from the words: straight to that reader, which is given the words and the photo. After the trial, the note first.
      if (gate.ended) { gate.run(FEATURE[guess](), () => {})(); return; }
      handOver(guess, file, { words, by: 'device' });
      return;
    }
    setPending({ file, words });
  };

  const askAi = async (file, kind) => {
    const was = chat.epoch();
    const run = runId.current + 1;
    runId.current = run;
    const live = () => runId.current === run && chat.epoch() === was;
    const sign = kind === 'sign';
    let went = Boolean(pending?.sent);                // whether the photo has left for the AI, so no later screen says it was only read here
    setError(''); setHint(''); setPending(null);
    setLooking({ step: 'ai', say: sign ? t('The model is reading the photo… this can take a minute.') : t('Asking your AI what this is… this can take a minute.') });
    try {
      const { photoForModel } = await import('./readPhoto');
      const ready = await photoForModel(file);
      if (!live()) return;
      went = true;
      const { data } = await axios.post(sign ? '/api/assistant/read-sign' : '/api/assistant/read-photo', ready);
      if (!live()) return;
      if (sign || data.kind === 'sign') { addSign(data); setLooking(null); showChat(); return; }
      if (['receipt', 'recipe', 'note'].includes(data.kind) && here && typeof data.text === 'string' && data.text.trim()) { setLooking(null); handOver(data.kind, file, { words: data.text, by: 'ai' }); return; }
      setHint(t("Your AI couldn't tell what this is."));
    } catch (err) {
      if (!live()) return;
      // No answer from Life Is at all means the photo never left: it couldn't be opened here.
      setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
    }
    if (!live()) return;
    setLooking(null);
    setPending({ file, words: '', asked: true, sent: went });
  };

  const choose = (kind) => {
    const { file, words, sent } = pending;
    if (kind === 'words') { setQuery(searchWords(words)); stop(); return; }
    if (kind === 'ask' || kind === 'sign') { askAi(file, kind); return; }
    setPending(null); setHint('');
    if (gate.ended) { gate.run(FEATURE[kind](), () => {})(); photoHandoff.clear(); return; }
    handOver(kind, file, { words, by: words.trim() ? 'device' : null, chosen: true, sent: Boolean(sent) });
  };

  const choices = [
    here && ['receipt', t('Receipt')],
    here && ['recipe', t('Recipe')],
    here && ['note', t('Note or list')],
    aiOn && !pending?.asked && ['ask', t('Ask my AI what it is')],
    aiOn && ['sign', t('Price sign or item')],
    pending?.words && searchWords(pending.words) && ['words', t('Search for these words')],
  ].filter(Boolean);
  const goes = aiOn && (status.local
    ? t('Ask my AI and Price sign send the photo to your own model. Nothing leaves home.')
    : t('Ask my AI and Price sign send the photo to a cloud AI at {host}. It leaves this computer.', { host: (() => { try { return new URL(status.url).hostname; } catch { return t('the address you set'); } })() }));

  const picked = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) look(file);
  };
  const camera = (
    <label className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-life-700 hover:bg-life-50 focus-within:ring-2 focus-within:ring-life-500 dark:text-life-100 dark:hover:bg-life-700 ${busy ? 'pointer-events-none opacity-50' : ''}`} data-chat-photo>
      <Icon of="scan" size={20} />
      <input type="file" accept="image/*" onChange={picked} disabled={busy} className="sr-only" aria-label={t('Take or choose a photo')} />
    </label>
  );
  const below = (
    <>
      {here && <p className="border-b border-life-100 px-4 py-2 text-xs text-gray-600 dark:border-life-700 dark:text-life-200" data-photo-line>{t('Photos are read on this device.')}</p>}
      {(pending || looking || error) && (
        <div className="border-b border-life-100 px-3 pb-3 dark:border-life-700">
          {pending && <PhotoChoice choices={choices} onChoose={choose} onCancel={stop} hint={hint} note={goes || undefined} />}
          {looking && (
            <div className="mt-2 flex flex-wrap items-center gap-2" data-photo-looking={looking.step}>
              <p className="text-sm text-life-700 dark:text-life-200" role="status">{looking.say}</p>
              <button type="button" onClick={stop} className={`${quietButtonClass} min-h-[44px]`} data-photo-cancel>{t('Cancel')}</button>
            </div>
          )}
          {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        </div>
      )}
      {gate.note}
    </>
  );
  return { camera, below, busy };
}
