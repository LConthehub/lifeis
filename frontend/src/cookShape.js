import { useEffect, useState } from 'react';

/**
 * Which cooking screen fits: 'tall' is a phone held upright, 'wide' is a phone held sideways, 'tablet' is everything with room.
 * A big phone held sideways is as wide as a tablet, so the height decides.
 */
export function cookShape(width, height) {
  if (height <= 500 && width >= 560) return 'wide';
  return width < 768 ? 'tall' : 'tablet';
}

const now = () => cookShape(window.innerWidth, window.innerHeight);

/** The shape, followed as the phone is turned. The keyboard makes the page shorter too, so nothing changes while someone types. */
export function useCookShape() {
  const [shape, setShape] = useState(now);
  useEffect(() => {
    const look = () => { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) setShape(now()); };
    const after = () => setTimeout(look, 300);   // the keyboard takes a moment to go
    window.addEventListener('resize', look);
    document.addEventListener('focusout', after);
    return () => { window.removeEventListener('resize', look); document.removeEventListener('focusout', after); };
  }, []);
  return shape;
}

/** A step's words without a number typed in front ("1. Press the tofu"): the screen already says which step it is. */
export const withoutNumber = (text) => text.replace(/^\s*(?:step\s+)?\d{1,2}[.):]\s+(?=\S)/i, '');

/** What a step uses, short: "Butter: 2 tbsp". One line under the list already says these are the recipe's full amounts. */
export const saidUse = (u) => (u.from === 'recipe' && u.amount ? `${u.name}: ${u.amount}` : u.text);
