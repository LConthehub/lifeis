import { useEffect, useRef, useState } from 'react';
import { shortDay } from './ui';
import { dateLocale, t } from '../lang.js';

/** Use per day said short: 184, 12.4, 0.37. The same rounding as roundUse in core/src/meters.ts. */
export const roundUse = (n) => n.toLocaleString(dateLocale(), { maximumFractionDigits: n >= 100 ? 0 : n >= 1 ? 1 : n >= 0.1 ? 2 : 3 });

const at = (day) => Date.parse(`${day}T00:00:00Z`);
const H = 198, LEFT = 38, RIGHT = 8, TOP = 30, BOTTOM = 24;

/**
 * Use per day over time, one meter: a flat step as wide as the days it covers and as high as the use on each of them, so a long
 * gap between readings reads as one long step and not as a spike. A blank is days that can't be known. The dashed line is what is
 * usual. It is drawn at the width it has, so its words stay readable on a phone. Every figure is in the list under it.
 */
export default function MeterChart({ bars, usual, unit, name }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [on, setOn] = useState(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setWidth(Math.floor(el.clientWidth));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const last = bars.length - 1;
  const [t0, t1] = [at(bars[0].from), at(bars[last].to)];
  const most = Math.max(...bars.map((b) => b.per_day), usual ?? 0) || 1;
  // Round steps from zero up: three or four of them.
  const size = 10 ** Math.floor(Math.log10(most / 3));
  const step = [1, 2, 5, 10].map((n) => n * size).find((s) => most / s <= 4);
  const top = Math.ceil(most / step - 1e-9) * step;
  const x = (time) => LEFT + ((time - t0) / (t1 - t0)) * (width - LEFT - RIGHT);
  const y = (v) => TOP + (1 - v / top) * (H - TOP - BOTTOM);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const steps = bars.map((b) => ({ ...b, x0: x(at(b.from)) + 1, x1: Math.max(x(at(b.to)) - 1, x(at(b.from)) + 2) }));
  const nearest = (clientX) => {
    const px = clientX - box.current.getBoundingClientRect().left;
    return steps.reduce((best, s, i) => { const off = Math.max(s.x0 - px, px - s.x1, 0); return off < best.off ? { i, off } : best; }, { i: 0, off: Infinity }).i;
  };
  const keys = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') setOn(null);
    if (!move) return;
    e.preventDefault();
    setOn((i) => Math.min(last, Math.max(0, (i ?? (move > 0 ? -1 : last + 1)) + move)));
  };
  const shown = on === null ? null : steps[on];
  const small = 'fill-gray-600 text-[11px] dark:fill-life-200';
  const end = steps[last];

  return (
    <figure ref={box} className="relative" data-meter-chart>
      {width > 0 && (
        <svg width={width} height={H} role="img" tabIndex={0} onKeyDown={keys} onBlur={() => setOn(null)}
          onPointerMove={(e) => setOn(nearest(e.clientX))} onPointerDown={(e) => setOn(nearest(e.clientX))} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOn(null); }}
          aria-label={t('{name}: use a day from {from} to {to}, lately {now} {unit}. Every figure is in the list below.', { name, from: shortDay(bars[0].from), to: shortDay(end.to), now: roundUse(end.per_day), unit })}
          className="block touch-pan-y text-life-600 dark:text-life-300">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} className="stroke-gray-200 dark:stroke-life-700" strokeWidth="1" />
              <text x={LEFT - 6} y={y(v) + 4} textAnchor="end" className={small}>{roundUse(v)}</text>
            </g>
          ))}
          {steps.map((s, i) => (
            <g key={s.from}>
              <rect x={s.x0} width={s.x1 - s.x0} y={y(s.per_day)} height={y(0) - y(s.per_day)} fill="currentColor" opacity={on === i ? 0.4 : 0.2} />
              <line x1={s.x0} x2={s.x1} y1={y(s.per_day)} y2={y(s.per_day)} stroke="currentColor" strokeWidth={on === i ? 4 : 2.5} />
            </g>
          ))}
          {usual !== null && (
            <g>
              <line x1={LEFT} x2={width - RIGHT} y1={y(usual)} y2={y(usual)} strokeWidth="1.5" strokeDasharray="6 4" className="stroke-gray-600 dark:stroke-life-100" />
              {/* What the dashes are, above the chart, where it never covers a step. */}
              <line x1={LEFT} x2={LEFT + 22} y1={9} y2={9} strokeWidth="1.5" strokeDasharray="6 4" className="stroke-gray-600 dark:stroke-life-100" />
              <text x={LEFT + 28} y={13} className={small}>{t('usual {n}', { n: roundUse(usual) })}</text>
            </g>
          )}
          <text x={width - RIGHT} y={Math.max(y(end.per_day) - 7, 11)} textAnchor="end" className="fill-gray-800 text-[12px] font-semibold dark:fill-life-50">{roundUse(end.per_day)}</text>
          <text x={LEFT} y={H - 7} className={small}>{shortDay(bars[0].from)}</text>
          <text x={width - RIGHT} y={H - 7} textAnchor="end" className={small}>{shortDay(end.to)}</text>
        </svg>
      )}
      <div role="status" className={shown ? 'pointer-events-none absolute top-0 z-10 w-40 -translate-x-1/2 rounded-lg bg-gray-900 px-2.5 py-1.5 text-xs text-white shadow-lg dark:ring-1 dark:ring-life-600' : 'sr-only'}
        style={shown ? { left: Math.min(Math.max((shown.x0 + shown.x1) / 2, 80), width - 80), top: Math.min(y(shown.per_day) + 10, H - 62) } : undefined}>
        {shown && <><span className="block font-semibold">{t('{n} {unit} a day', { n: roundUse(shown.per_day), unit })}</span><span className="block">{t('{from} to {to}', { from: shortDay(shown.from), to: shortDay(shown.to) })}</span></>}
      </div>
    </figure>
  );
}
