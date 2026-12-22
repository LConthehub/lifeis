// Things a theme draws with code (themeTouches.css says when each one shows). Only decoration: hidden from screen readers.

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789';

// Each column is its letters three times over (the bar can be tall), so moving it down by one set (70px) loops without a jump.
// The same letters every time, so the bar does not change from one visit to the next.
function columns() {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = [];
  for (let x = 0; x < 120; x += 1) {
    const run = Array.from({ length: 7 }, () => (next() < 0.25 ? ' ' : LETTERS[Math.floor(next() * LETTERS.length)])).join('\n');
    out.push({ left: x * 10, top: -Math.round(70 + next() * 18), opacity: (0.2 + next() * 0.65).toFixed(2), seconds: (5 + next() * 9).toFixed(1), text: `${run}\n${run}\n${run}` });
  }
  return out;
}
const RAIN = columns();

/** Cyberpunk: typed letters falling slowly behind the top bar, one of them a heart (owner, Dec 13, 2026). */
export function ThemeRain() {
  return (
    <div className="theme-rain" aria-hidden="true">
      {RAIN.map((c) => <i key={c.left} style={{ left: c.left, top: c.top, opacity: c.opacity, animationDuration: `${c.seconds}s` }}>{c.text}</i>)}
      <i className="heart" style={{ left: 214, top: -52, animationDuration: '9s' }}>{'\n\n\n\n\n\n♡\n\n\n\n\n\n\n♡'}</i>
    </div>
  );
}
