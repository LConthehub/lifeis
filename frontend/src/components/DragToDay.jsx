import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Modal, { Field, inputClass, buttonClass, quietButtonClass } from './ui';
import { scrollStep } from './dragOrder';
import { t } from '../lang.js';

/**
 * Drag something to another day (the week menu and the calendar). Pointer Events only, no library, as in Customize Home.
 *
 * A mouse (or a pen with a button) drags as soon as it moves a few pixels. A finger or a pencil must press and hold first
 * (about a third of a second): until then a swipe is a scroll and the page scrolls as usual. Once held, the drag takes over
 * the touch (a touchmove that is not passive, added when the finger lands, is the one thing that can stop the scroll then).
 * The day under the pointer is whichever element up the tree has data-day="2046-03-05". Escape puts it back. Near the top or
 * bottom of the screen the page scrolls by itself.
 *
 * Keyboards and screen readers use the Move button (MoveDayPicker below) instead: the drag is only a shortcut.
 */
const HOLD_MS = 350;
const SLOP = 8;

export function useDragToDay(onDrop) {
  const latest = useRef(onDrop);
  latest.current = onDrop;
  const st = useRef(null);
  const [view, setView] = useState(null);                 // { key, label, x, y, over, from }
  const dayAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-day]')?.getAttribute('data-day') ?? null;

  const stop = (commit) => {
    const s = st.current;
    if (!s) return;
    st.current = null;
    clearTimeout(s.timer);
    cancelAnimationFrame(s.raf);
    window.removeEventListener('pointermove', s.onMove);
    window.removeEventListener('pointerup', s.onUp);
    window.removeEventListener('pointercancel', s.onCancel);
    window.removeEventListener('touchmove', s.onTouch);
    window.removeEventListener('keydown', s.onKey, true);
    window.removeEventListener('blur', s.onCancel);
    try { s.el.releasePointerCapture(s.pointerId); } catch { /* already let go */ }
    setView(null);
    if (s.active) {
      // The click that ends a drag must not open the thing that was dragged.
      const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 60);
      if (commit && s.over && s.over !== s.from) latest.current(s.item, s.from, s.over);
    }
  };
  useEffect(() => () => stop(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const begin = (e, item, label, from) => {
    if (st.current || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // A button, a field or a label is its own thing, unless the dragged part says its button may start a drag (data-drag-ok).
    const own = e.target.closest?.('button, input, select, textarea, label');
    if (own && !own.closest('[data-drag-ok]')) return;
    const holds = e.pointerType !== 'mouse';
    const s = {
      item, label, from, over: from, active: false, pointerId: e.pointerId, el: e.currentTarget, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, raf: 0, timer: 0,
    };
    const show = () => setView({ key: item, label, x: s.x, y: s.y, over: s.over, from });
    const activate = () => {
      s.active = true;
      try { s.el.setPointerCapture(s.pointerId); } catch { /* the pointer is already gone */ }
      navigator.vibrate?.(12);
      s.over = dayAt(s.x, s.y) ?? from;
      show();
      const frame = () => {
        if (st.current !== s) return;
        const step = scrollStep(s.y, 0, window.innerHeight, 72, 16);
        if (step !== 0) { window.scrollBy(0, step); s.over = dayAt(s.x, s.y) ?? s.over; show(); }
        s.raf = requestAnimationFrame(frame);
      };
      s.raf = requestAnimationFrame(frame);
    };
    s.onMove = (ev) => {
      if (ev.pointerId !== s.pointerId) return;
      s.x = ev.clientX; s.y = ev.clientY;
      if (!s.active) {
        const far = Math.hypot(s.x - s.x0, s.y - s.y0) > (holds ? SLOP : 5);
        if (!far) return;
        if (holds) { stop(false); return; }              // a swipe before the hold: it is a scroll, leave it alone
        activate();
      }
      s.over = dayAt(s.x, s.y) ?? s.over;
      show();
    };
    s.onUp = (ev) => { if (ev.pointerId === s.pointerId) stop(true); };
    s.onCancel = () => stop(false);
    s.onTouch = (ev) => { if (s.active && ev.cancelable) ev.preventDefault(); };
    s.onKey = (ev) => { if (s.active && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
    window.addEventListener('pointermove', s.onMove);
    window.addEventListener('pointerup', s.onUp);
    window.addEventListener('pointercancel', s.onCancel);
    window.addEventListener('touchmove', s.onTouch, { passive: false });
    window.addEventListener('keydown', s.onKey, true);
    window.addEventListener('blur', s.onCancel);
    if (holds) s.timer = setTimeout(activate, HOLD_MS);
    st.current = s;
  };

  /** Props for the thing that can be dragged: item is its key, label what the floating card says, from the day it is on. */
  const grab = (item, label, from) => ({
    onPointerDown: (e) => begin(e, item, label, from),
    onContextMenu: (e) => { if (st.current?.active || e.pointerType === 'touch') e.preventDefault(); },
    onDragStart: (e) => e.preventDefault(),
    'data-draggable': item,
  });

  // Drawn on the page itself, like a pop-up: a frosted panel around a page would otherwise hold a fixed card inside it.
  const ghost = view && createPortal(
    <div aria-hidden="true" data-drag-ghost style={{ left: Math.min(view.x + 12, window.innerWidth - 200), top: view.y - 24 }}
      className="pointer-events-none fixed z-50 max-w-[12rem] truncate rounded-xl bg-card px-3 py-2 text-sm font-medium text-life-800 shadow-xl ring-2 ring-life-600 dark:bg-life-800 dark:text-life-50">
      {view.label}
    </div>,
    document.body,
  );
  return { grab, ghost, dragging: view?.key ?? null, over: view?.over ?? null, from: view?.from ?? null };
}

/** Classes that keep a held press from selecting text or opening the phone's own menu, so the hold can become a drag. */
export const draggableClass = 'select-none [-webkit-touch-callout:none] [-webkit-user-select:none]';

/**
 * The Move button's day picker: the days of the week on screen, and any other date. For people who can't drag, and for anyone who
 * would rather tap. `onPick` gets the day as 2046-03-05.
 */
export function MoveDayPicker({ title, days, from, hint, onPick, onClose }) {
  const [other, setOther] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-3" data-move-picker>
        {hint && <p className="text-sm text-gray-700 dark:text-life-100">{hint}</p>}
        <ul className="space-y-1" aria-label={t('Pick a day')}>
          {days.map((d) => (
            <li key={d.key}>
              <button type="button" disabled={d.key === from} onClick={() => onPick(d.key)} data-move-to={d.key}
                className={`${quietButtonClass} min-h-[44px] w-full justify-between text-left`}>
                <span>{d.text}</span>
                {d.key === from && <span className="text-xs text-gray-500 dark:text-life-300">{t('Now here')}</span>}
              </button>
            </li>
          ))}
        </ul>
        <form className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700" onSubmit={(e) => { e.preventDefault(); if (other && other !== from) onPick(other); }}>
          <Field label={t('Another day')}>
            <input type="date" value={other} onChange={(e) => setOther(e.target.value)} className={`${inputClass} min-h-[44px]`} />
          </Field>
          <button type="submit" disabled={!other || other === from} className={`${buttonClass} min-h-[44px]`}>{t('Move it')}</button>
        </form>
      </div>
    </Modal>
  );
}
