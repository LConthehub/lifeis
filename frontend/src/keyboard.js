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
