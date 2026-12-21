import { useEffect, useState } from 'react';
import { refreshTicker, saveTicker, useTicker } from '../tickerStore';
import { t } from '../lang.js';
import { useSignInKind } from './signInKind';
import { saidTicker } from '../saidLines.js';

/** A line is on screen about this long, whether it scrolls or is shown still (the website's speed). */
const SECONDS_A_LINE = 7.5;
/** Each copy of the lines is repeated to at least this many, so a wide screen never shows a gap in the loop. */
const AT_LEAST = 12;

const stillAsked = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function useStill() {
  const [still, setStill] = useState(stillAsked);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return undefined;
    const on = () => setStill(q.matches);
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  return still;
}

/**
 * The moving line at the top of Home, when this person turned it on and there is something to say: their next meal,
 * the next thing to get ready and what is running low. A calm box in the card colors (owner's pick, Dec 19, 2026), not
 * the website's gold band. It behaves like the website's ticker: it moves slowly to the left, stops while a pointer is
 * on it or after a tap (it takes focus), and Pause stops it for good. When the device asks for less motion nothing
 * moves: one line is shown at a time and changes every few seconds, until Pause. A screen reader hears the lines once,
 * from a hidden list; the moving copies are hidden from it. With nothing to say there is no box at all.
 */
export function TickerLine() {
  const ticker = useTicker();
  const still = useStill();
  const [paused, setPaused] = useState(false);
  const [at, setAt] = useState(0);
  const lines = ticker.on ? ticker.lines.map(saidTicker) : [];
  useEffect(() => { setAt(0); }, [lines.join('|')]);
  useEffect(() => {
    if (!still || paused || lines.length < 2) return undefined;
    const timer = setInterval(() => setAt((n) => n + 1), SECONDS_A_LINE * 1000);
    return () => clearInterval(timer);
  }, [still, paused, lines.length]);
  if (lines.length === 0) return null;
  const copy = Array.from({ length: Math.ceil(AT_LEAST / lines.length) }, () => lines).flat();
  const seconds = copy.length * SECONDS_A_LINE;
  const rotates = still && lines.length > 1;
  return (
    <div className="life-ticker" data-ticker role="region" aria-label={t('Coming up')} tabIndex={0} data-paused={paused ? 'true' : undefined}>
      <ul className="sr-only" data-ticker-read>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {still ? (
        <p className="life-ticker-one" data-ticker-line aria-hidden="true">{lines[at % lines.length]}</p>
      ) : (
        <div className={`life-ticker-track ${paused ? 'is-paused' : ''}`} style={{ animationDuration: `${seconds}s` }} aria-hidden="true">
          <ul>{copy.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <ul>{copy.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
      {(!still || rotates) && (
        <button type="button" className="life-ticker-stop" data-ticker-pause aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? t('Play') : t('Pause')}</button>
      )}
    </div>
  );
}

/** The switches in Settings, under Look: the line on or off, and whether it says what each thing is. */
export function TickerSwitch() {
  const ticker = useTicker();
  const [busy, setBusy] = useState(false);
  useEffect(() => { refreshTicker(); }, []);
  const kind = useSignInKind();
  if (!ticker.ready || !ticker.available || kind !== 'adult') return null;   // only an adult's Home has the line
  const save = async (change) => { setBusy(true); try { await saveTicker(change); } catch { /* the box stays as it was */ } finally { setBusy(false); } };
  const box = 'h-5 w-5 flex-none accent-life-600';
  const row = 'flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium text-gray-800 dark:text-life-50';
  return (
    <div className="mt-4 border-t border-life-100 pt-3 dark:border-life-700" data-ticker-switch>
      <label className={row}>
        <input type="checkbox" checked={ticker.on} disabled={busy} onChange={(e) => save({ on: e.target.checked })} className={box} data-ticker-box />
        <span>{t('Show a moving line on Home')}</span>
      </label>
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Your next meal, the next thing to get ready, and what is running low. Nothing is sent anywhere.')}</p>
      {ticker.on && (
        <label className={`${row} mt-1`}>
          <input type="checkbox" checked={ticker.say !== false} disabled={busy} onChange={(e) => save({ say: e.target.checked })} className={box} data-ticker-say />
          <span>{t('Say what each thing is')}</span>
        </label>
      )}
      {ticker.on && ticker.say === false && <p className="text-xs text-gray-600 dark:text-life-200" data-ticker-private>{t('Only when and how many, so no one nearby can read what.')}</p>}
    </div>
  );
}
