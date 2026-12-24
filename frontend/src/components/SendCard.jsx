import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import axios from 'axios';
import { cardBlob, cardWords } from '../cardPicture';
import CopyButton from './Copy';
import Modal, { Field, buttonClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { t } from '../lang.js';

/**
 * "Send a card" on Android: a list, a recipe, an event, a dinner vote or "Can you grab this?" as a picture in the
 * theme picked in Life Is, handed to the phone's share sheet with the same thing in plain words. The person picks the
 * chat and presses send there. The iPhone has real cards in Messages instead (device/shareCards.js), so nothing here
 * shows on it, nor in a browser that can't hand over a picture.
 */
const onAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryCards : undefined);   // the walk-through's
export function cardsOffered() {
  if (typeof window === 'undefined') return false;
  if (standIn() || onAndroidApp()) return true;
  if (Capacitor.isNativePlatform() || !/Android/.test(navigator.userAgent)) return false;
  try { return Boolean(navigator.canShare?.({ files: [new File([''], 'card.png', { type: 'image/png' })] })); } catch { return false; }
}

const FOLDER = 'cards';
const cancelled = (err) => err?.name === 'AbortError' || /cancel/i.test(String(err?.message ?? err));
const base64 = (blob) => new Promise((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1]);
  reader.onerror = () => failed(reader.error);
  reader.readAsDataURL(blob);
});

/** Hands the picture and its words to the share sheet. */
async function hand(blob, words) {
  if (standIn()) { await standIn().share({ blob, words }); return; }
  if (!onAndroidApp()) { await navigator.share({ files: [new File([blob], 'life-is-card.png', { type: 'image/png' })], text: words }); return; }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const directory = Directory.Cache;
  // The chat app may read the picture after the share sheet has closed, so it stays in the app's own temporary folder
  // until the next card is sent, which clears it.
  await Filesystem.rmdir({ path: FOLDER, directory, recursive: true }).catch(() => {});
  const { uri } = await Filesystem.writeFile({ path: `${FOLDER}/life-is-card-${Date.now()}.png`, data: await base64(blob), directory, recursive: true });
  await Share.share({ files: [uri], text: words, dialogTitle: t('Send a card') });
}

/** The card as it will be sent, and the ways to send it. */
export function CardToSend({ card }) {
  const words = cardWords(card);
  const key = JSON.stringify(card);
  const [made, setMade] = useState(null);   // { blob, address }
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let gone = false;
    let address = null;
    setMade(null); setProblem('');
    cardBlob(card).then((blob) => {
      if (gone) return;
      address = URL.createObjectURL(blob);
      setMade({ blob, address });
    }).catch(() => { if (!gone) setProblem(t("The picture couldn't be made. You can still send the words.")); });
    return () => { gone = true; if (address) URL.revokeObjectURL(address); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    setProblem('');
    try { await hand(made.blob, words); } catch (err) { if (!cancelled(err)) setProblem(t("Couldn't open sharing. Copy works too.")); }
  };
  return (
    <div className="space-y-3" data-send-card>
      <div className="flex min-h-40 justify-center">
        {made && <img src={made.address} alt={words} data-card-picture className="max-h-[50vh] rounded-2xl object-contain shadow ring-1 ring-black/10" />}
      </div>
      {problem && <p role="alert" className="text-sm text-red-600">{problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!made} onClick={send} className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>{t('Send')}</button>
        <CopyButton text={words} what={t('the words')} />
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('The picture and its words go to the chat you pick. Some apps keep only the picture. Life Is sends nothing on its own.')}</p>
    </div>
  );
}

/** A "Send a card" button and its dialog. Shows nothing where cards can't be sent this way. */
export function SendCardButton({ card, className = `${quietButtonClass} min-h-[44px]` }) {
  const [open, setOpen] = useState(false);
  if (!cardsOffered()) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} data-send-card-open>{t('Send a card')}</button>
      {open && <Modal title={t('Send a card')} over onClose={() => setOpen(false)}><CardToSend card={card} /></Modal>}
    </>
  );
}

const lineOf = (g) => (g.amount ? `${g.label} (${g.amount})` : g.label);

/** The grocery list as a card, or one line of it as "Can you grab this?". `items` are the lines still to buy. */
export function GroceryCard({ items }) {
  const [line, setLine] = useState('');
  const one = items.find((g) => String(g.id) === line);
  const card = one ? { kind: 'grab', title: lineOf(one) } : { kind: 'list', title: t('Groceries'), lines: items.map(lineOf) };
  return (
    <div className="space-y-3">
      <Field label={t('What to send')}>
        <select value={line} onChange={(e) => setLine(e.target.value)} className={`${inputClass} min-h-[44px]`} data-card-line>
          <option value="">{t('The whole list')}</option>
          <optgroup label={t('Can you grab this?')}>
            {items.map((g) => <option key={g.id} value={String(g.id)}>{lineOf(g)}</option>)}
          </optgroup>
        </select>
      </Field>
      <CardToSend card={card} />
    </div>
  );
}

const MOST = 4;

/** Dinner vote: pick 2 to 4 meals, from the ones planned (`planned`, titles) and the saved recipes, then send the card. */
export function DinnerVote({ planned }) {
  const [recipes, setRecipes] = useState([]);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState([]);
  const [ready, setReady] = useState(false);
  useEffect(() => { axios.get('/api/kitchen/recipes').then(({ data }) => setRecipes(data)).catch((err) => setError(errorMessage(err, t("Couldn't load your recipes")))); }, []);
  const titles = useMemo(() => {
    const newest = [...recipes].sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))).slice(0, 25);
    return [...new Set([...planned, ...newest.map((r) => r.title)].map((x) => String(x ?? '').trim()).filter(Boolean))];
  }, [planned, recipes]);
  const toggle = (title) => setChosen(chosen.includes(title) ? chosen.filter((x) => x !== title) : [...chosen, title]);
  if (ready) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setReady(false)} className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Change the meals')}</button>
        <CardToSend card={{ kind: 'vote', title: t("What's for dinner?"), options: chosen }} />
      </div>
    );
  }
  return (
    <div className="space-y-3" data-dinner-vote>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Pick 2 to 4 meals')}</p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {titles.length === 0 && !error && <p className="text-sm text-gray-600 dark:text-life-200">{t('Nothing to choose yet.')}</p>}
      <ul className="max-h-[45vh] overflow-y-auto">
        {titles.map((title) => (
          <li key={title}>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-1 text-sm text-gray-800 dark:text-life-50">
              <input type="checkbox" checked={chosen.includes(title)} disabled={!chosen.includes(title) && chosen.length >= MOST} onChange={() => toggle(title)} className="h-5 w-5 flex-none accent-life-600" />
              <span className="min-w-0 break-words">{title}</span>
            </label>
          </li>
        ))}
      </ul>
      <button type="button" disabled={chosen.length < 2} onClick={() => setReady(true)} className={`${buttonClass} min-h-[44px] disabled:opacity-50`} data-vote-ready>{t('Make the card')}</button>
    </div>
  );
}
