import { useLayoutEffect } from 'react';

/**
 * Section headings take turns: green, then plum, in the order they are on the page (the colors are in look.css).
 * Boxes arrive as their data does and some pages hide parts, so the turns are worked out again when the page changes.
 * `ref` is the element that holds the headings; `gone` is true while that element is not on screen.
 */
export function useHeadingTones(ref, gone = false) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const paint = () => {
      const heads = [...root.querySelectorAll('h2:not(.text-xs):not(.text-sm)')].filter((h) => h.getClientRects().length > 0);
      heads.forEach((h, i) => { const tone = i % 2 ? 'plum' : 'green'; if (h.dataset.tone !== tone) h.dataset.tone = tone; });
    };
    paint();
    const watch = new MutationObserver(paint);
    // `data-tone` is not in the filter, so painting never calls itself again.
    watch.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
    return () => watch.disconnect();
  }, [ref, gone]);
}
