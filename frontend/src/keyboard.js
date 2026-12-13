// Whether the on-screen keyboard is up, so the bar along the bottom can get out of its way. A phone shrinks
// the page (or the part of it that is seen) when the keyboard opens: a box that takes typing has the focus and
// a good piece of the height is gone. Closing the keyboard gives the height back, even with the box still focused.
import { useEffect, useState } from 'react';

const NOT_TYPED = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];
const takesTyping = (el) => Boolean(el) && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TYPED.includes(el.type)));
const seenHeight = () => window.visualViewport?.height ?? window.innerHeight;

export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // The tallest the page has been at this width is the height with no keyboard.
    let width = window.innerWidth;
    let tallest = seenHeight();
    const look = () => {
      if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; }
      const height = seenHeight();
      tallest = Math.max(tallest, height);
      setOpen(takesTyping(document.activeElement) && tallest - height > 150);
    };
    const later = () => setTimeout(look, 0);
    window.addEventListener('resize', look);
    window.visualViewport?.addEventListener('resize', look);
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', later);
    return () => {
      window.removeEventListener('resize', look);
      window.visualViewport?.removeEventListener('resize', look);
      document.removeEventListener('focusin', look);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return open;
}
