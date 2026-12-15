import { useEffect, useState } from 'react';
import { saveTicker, useTicker } from '../tickerStore';
import { t } from '../lang.js';
import { saidTicker } from '../saidLines.js';

/** A line is on screen about this long, whether it scrolls or is shown still. */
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
 * The striped band under the top bar, when this person turned the ticker on and there is something to say. Green words on
 * gold, like the website's. With no lines it is the plain stripe the app always had, so there is never a blank band.
 * It scrolls slowly to the left; Pause stops it. When the device asks for less motion nothing scrolls: one line is shown
 * at a time and changes every few seconds, until Pause.
 */
export function TickerBand({ plain }) {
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
  if (lines.length === 0) return plain;
  const copy = Array.from({ length: Math.ceil(AT_LEAST / lines.length) }, () => lines).flat();
  const seconds = copy.length * SECONDS_A_LINE;
  const rotates = still && lines.length > 1;
  return (
    <div className="life-ticker" data-ticker role="region" aria-label={t('Coming up')} data-paused={paused ? 'true' : undefined}>
      {still ? (
        <p className="life-ticker-one" data-ticker-line>{lines[at % lines.length]}</p>
      ) : (
        <div className={`life-ticker-track ${paused ? 'is-paused' : ''}`} style={{ animationDuration: `${seconds}s` }}>
          <ul>{copy.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <ul aria-hidden="true">{copy.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
      {(!still || rotates) && (
        <button type="button" className="life-ticker-stop" data-ticker-pause aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? t('Play') : t('Pause')}</button>
      )}
    </div>
  );
}

/** The switch in Settings, under Look. */
export function TickerSwitch() {
  const ticker = useTicker();
  const [busy, setBusy] = useState(false);
  if (!ticker.ready || !ticker.available) return null;
  const flip = async (on) => { setBusy(true); try { await saveTicker({ on }); } catch { /* the box stays as it was */ } finally { setBusy(false); } };
  return (
    <div className="mt-4 border-t border-life-100 pt-3 dark:border-life-700" data-ticker-switch>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-medium text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={ticker.on} disabled={busy} onChange={(e) => flip(e.target.checked)} className="h-5 w-5 flex-none accent-life-600" data-ticker-box />
        <span>{t('Show a ticker under the top bar')}</span>
      </label>
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Scrolls your next meal, next reminder and what is running low. Kept in your own settings, and nothing is sent anywhere.')}</p>
    </div>
  );
}
