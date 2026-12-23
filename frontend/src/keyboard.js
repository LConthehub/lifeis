// Whether the on-screen keyboard is up, so the bar along the bottom can get out of its way. A phone shrinks
// the page (or the part of it that is seen) when the keyboard opens: a box that takes typing has the focus and
// a good piece of the height is gone. Closing the keyboard gives the height back, even with the box still focused.
import { useEffect, useState } from 'react';

const NOT_TYPED = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];
const takesTyping = (el) => Boolean(el) && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TYPED.includes(el.type)));
const seenHeight = () => window.visualViewport?.height ?? window.innerHeight;

// An iPhone can leave the bar along the bottom where the keyboard's top edge was after the keyboard goes (a known fault in
// iOS 26). Moving the page by one dot and back makes it work out the bottom again. A zoomed page is left alone.
export function settleBar() {
  if (takesTyping(document.activeElement) || (window.visualViewport?.scale ?? 1) !== 1) return;
  const { scrollX, scrollY } = window;
  window.scrollTo({ left: scrollX, top: scrollY > 0 ? scrollY - 1 : 1, behavior: 'instant' });
  requestAnimationFrame(() => window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' }));
}

export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // The tallest the page has been at this width is the height with no keyboard.
    let width = window.innerWidth;
    let tallest = seenHeight();
    let was = false;
    let settle;
    const look = () => {
      if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; }
      const height = seenHeight();
      tallest = Math.max(tallest, height);
      const up = tallest - height > 150;
      // Gone, by the Done key or because its box left the page: the bar is put right once the keyboard has slid away.
      if (was && !up) { clearTimeout(settle); settle = setTimeout(settleBar, 350); }
      was = up;
      setOpen(takesTyping(document.activeElement) && up);
    };
    const later = () => setTimeout(look, 0);
    window.addEventListener('resize', look);
    window.visualViewport?.addEventListener('resize', look);
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', later);
    return () => {
      clearTimeout(settle);
      window.removeEventListener('resize', look);
      window.visualViewport?.removeEventListener('resize', look);
      document.removeEventListener('focusin', look);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return open;
}

/**
 * For a pop-up whose surround has the class safe-over. While the keyboard is up, it gives the surround how much of the screen is out
 * of sight above and below, so the pop-up's title and close button stay below the phone's clock and its end stays above the keyboard.
 * An iPhone otherwise slides the whole pop-up up, under the clock. Undefined the rest of the time, and on a page someone has zoomed.
 * `box` is the pop-up's own box, directly inside the surround: what is being typed in stays in view inside it.
 */
export function useAboveKeyboard(box) {
  const [hidden, setHidden] = useState(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return undefined;
    const look = () => {
      const whole = box.current?.parentElement?.offsetHeight ?? 0;
      const up = Math.abs((v.scale ?? 1) - 1) < 0.01 && takesTyping(document.activeElement) && whole - v.height > 150;
      const top = Math.max(0, Math.round(v.offsetTop));
      const next = up ? { top, bottom: Math.max(0, Math.round(whole - top - v.height)) } : null;
      setHidden((was) => (was?.top === next?.top && was?.bottom === next?.bottom ? was : next));
    };
    look();
    v.addEventListener('resize', look);
    v.addEventListener('scroll', look);
    return () => { v.removeEventListener('resize', look); v.removeEventListener('scroll', look); };
  }, [box]);
  const bottom = hidden?.bottom;
  useEffect(() => {
    const at = document.activeElement;
    if (bottom && box.current?.contains(at)) at.scrollIntoView({ block: 'nearest' });
  }, [box, bottom]);
  return hidden ? { '--hidden-top': `${hidden.top}px`, '--hidden-bottom': `${hidden.bottom}px` } : undefined;
}
