import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dateLocale, said, t } from '../lang.js';
import { useAboveKeyboard } from '../keyboard.js';
import { isUnreached, markTold, UNREACHED } from '../reach.js';

export const inputClass = 'min-h-11 w-full rounded-xl border border-life-200 bg-card px-3 py-2 text-sm text-gray-800 focus:border-life-500 focus:outline-none focus:ring-2 focus:ring-life-200 dark:border-life-700 dark:bg-life-800 dark:text-life-50';
export const buttonClass = 'inline-flex min-h-11 items-center justify-center rounded-full bg-gradient-to-br from-life-500 to-life-700 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-life-800/25 hover:from-life-600 hover:to-life-800 disabled:opacity-50';
export const quietButtonClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-life-200 px-3 py-1.5 text-sm text-life-700 hover:bg-life-50 disabled:opacity-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800';
// `app-box` is the soft, borderless box of the new look (look.css), wherever the page carries `data-look`.
export const cardClass = 'app-box rounded-2xl bg-card p-4 shadow-sm ring-1 ring-life-100 dark:bg-life-800 dark:ring-life-700 sm:p-5';
/** A small action that reads as a button, not a web link: "Hide this", "Unlock", a link to another page. */
export const actionClass = 'inline-flex min-h-11 items-center justify-center rounded-full border border-life-300 bg-card/60 px-3 py-1.5 text-sm font-medium text-life-700 hover:bg-life-50 disabled:opacity-50 dark:border-life-600 dark:bg-transparent dark:text-life-100 dark:hover:bg-life-700';

/**
 * A "More" button for the tools used now and then, so a page shows its content sooner. It sits in its parent's
 * row of buttons (a flex-wrap row); the tools open on a line of their own under that row. `startOpen` opens it
 * when one of its tools is in use (a tag picked, say), so nothing in use is ever hidden.
 */
export function MoreTools({ children, startOpen = false, label = t('More') }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => { if (startOpen) setOpen(true); }, [startOpen]);
  return (
    <div className="contents">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={quietButtonClass}>{label} <span aria-hidden="true" className="ml-1">{open ? '▴' : '▾'}</span></button>
      {open && <div role="group" aria-label={label} className="order-last flex basis-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Week before, this week, week after: one joined group that never splits across lines. */
export function WeekNav({ onBefore, onNow, onAfter }) {
  const part = 'inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-sm text-life-700 hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-800';
  return (
    <div role="group" aria-label={t('Choose a week')} className="inline-flex shrink-0 divide-x divide-life-200 overflow-hidden rounded-xl border border-life-200 dark:divide-life-700 dark:border-life-700">
      <button type="button" onClick={onBefore} className={part} aria-label={t('Week before')}>←</button>
      <button type="button" onClick={onNow} className={part}>{t('This week')}</button>
      <button type="button" onClick={onAfter} className={part} aria-label={t('Week after')}>→</button>
    </div>
  );
}

export function errorMessage(err, fallback) {
  // This failure is being shown by the page, so the shared bar (reach.js) stays quiet for it. One that could not reach Life Is says so in the shared words.
  markTold(err);
  if (isUnreached(err)) return t(UNREACHED);
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return said(d);
  if (Array.isArray(d) && d[0]?.msg) return said(d[0].msg);
  return fallback;
}

/** The technical side of a failed request (status, address, raw text), for reading out when asking for help. */
export function errorDetails(err) {
  const r = err?.response;
  const bits = [];
  if (r?.status) bits.push(t('Status {n}', { n: r.status }));
  if (err?.config?.url) bits.push(`${String(err.config.method || 'get').toUpperCase()} ${err.config.url}`);
  const d = r?.data?.detail;
  if (typeof d === 'string') bits.push(d);
  else if (err?.message) bits.push(err.message);
  return bits.join(' · ');
}

/** A small closed toggle with a tall tap target (44px), used for "Details" and "How this works". */
function Disclosure({ summary, children, ...rest }) {
  return (
    <details className="mt-1 text-xs text-gray-500 dark:text-life-300" {...rest}>
      <summary className="flex min-h-11 w-fit cursor-pointer items-center underline">{summary}</summary>
      {children}
    </details>
  );
}

/** A small "Details" toggle holding errorDetails(err). Shows nothing when there is nothing to say. */
export function Details({ error }) {
  const text = typeof error === 'string' ? error : errorDetails(error);
  if (!text) return null;
  return <Disclosure summary={t('Details')} data-details><p className="break-words">{text}</p></Disclosure>;
}

/** The longer explanation of a page, closed until tapped. Facts that must stay in view (what is sent, who sees it, cost, deleting) stay outside it. */
export function HowThisWorks({ children }) {
  return <Disclosure summary={t('How this works')} data-how><div className="space-y-1 break-words">{children}</div></Disclosure>;
}

export function Field({ label, children }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{label}</span>
      {children}
    </label>
  );
}

/**
 * What a dialog owes a person who is not using a mouse: focus moves into it when it opens, Tab stays inside it while it is open,
 * and focus goes back to the button that opened it when it closes. Give it the ref of the dialog's own box (with tabIndex -1).
 */
export function useDialogFocus(box) {
  // Taken while drawing, before a field with autofocus takes focus itself.
  const was = useRef(typeof document === 'undefined' ? null : document.activeElement);
  useEffect(() => {
    const here = box.current;
    const opener = was.current;
    if (here && !here.contains(document.activeElement)) here.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== 'Tab' || !here) return;
      const stops = [...here.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')]
        .filter((el) => !el.disabled && el.getAttribute('tabindex') !== '-1' && el.type !== 'hidden' && el.getClientRects().length > 0);
      if (stops.length === 0) { e.preventDefault(); return; }
      const [first, last] = [stops[0], stops[stops.length - 1]];
      const at = document.activeElement;
      if (!here.contains(at) || (!e.shiftKey && at === last)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (at === first || at === here)) { e.preventDefault(); last.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener && opener !== document.body && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, [box, was]);
}

/** `over`: shown above everything else that can be open (a full-screen list, the chat), for a question that must be answered first. */
export default function Modal({ title, onClose, children, wide = false, over = false }) {
  const box = useRef(null);
  const hidden = useAboveKeyboard(box);
  useDialogFocus(box);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Drawn on the page itself, not where it is used: the frosted panel pages sit in (backdrop-blur) would
  // otherwise hold it inside the panel, under the header, instead of over the whole screen.
  return createPortal(
    <div className={`fixed inset-0 ${over ? 'z-[80]' : 'z-40'} safe-over flex items-end justify-center bg-black/30 sm:items-center`} style={hidden} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={`max-h-[min(92vh,100%)] w-full overflow-y-auto focus:outline-none rounded-t-2xl bg-card p-4 shadow-xl dark:bg-life-800 sm:rounded-2xl sm:p-6 ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-life-800 dark:text-life-50">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="-mr-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-xl leading-none text-gray-400 hover:bg-life-50 hover:text-gray-600 dark:hover:bg-life-700">×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export const toDateInput = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** "Nov 17", with the year only when it is not this one. */
export const shortDay = (day) => {
  const when = new Date(`${day}T12:00:00`);
  return when.toLocaleDateString(dateLocale(), when.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
};

export const fromDateInput = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

export const minutesText = (m) => (m == null ? '' : m < 60 ? t('{n} min', { n: m }) : m % 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{n} h', { n: Math.floor(m / 60) }));
