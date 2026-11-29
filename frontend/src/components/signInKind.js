import { createContext, useContext, useEffect } from 'react';

/**
 * The kind of the signed-in person ('adult', 'kid' or 'helper'), known once in the Shell and handed down, so no page checks it for itself.
 * The server still refuses what a kid or helper may not do (server/src/kinds.ts); this only keeps controls that would only refuse out of sight.
 */
export const SignInKindContext = createContext('adult');
export const useSignInKind = () => useContext(SignInKindContext);

/** Controls that add, change or remove something (the words they carry), and links to parts that are for adults. */
const CHANGES = /^(\+\s*|add\b|new\b|edit\b|delete\b|remove\b|rename\b|import\b|copy\b|move\b|make\b|create\b|plan (a|the|meal)\b|share\b|choose several\b)/i;

/**
 * For a kid or a helper: hides, on the pages they open, the buttons that add, edit or delete and the links to parts they cannot open.
 * Left alone: anything inside `[data-keep-controls]` (a screen made for them, like the grocery list a kid adds to) and a kid's own lists.
 * `opens(path)` says whether a link's address is one this person may open.
 */
export function useHideWhatRefuses(kind, pathname, opens) {
  useEffect(() => {
    if (kind === 'adult') return undefined;
    const main = document.querySelector('main');
    if (!main) return undefined;
    const ownThings = kind === 'kid' && (pathname === '/media/lists' || pathname.startsWith('/media/lists/'));
    const sweep = () => {
      if (pathname.startsWith('/settings')) return;
      for (const el of main.querySelectorAll('button, [role=button], a[href]')) {
        if (el.closest('[data-keep-controls]') || el.dataset.hiddenForKind) continue;
        let hide = false;
        if (el.tagName === 'A') {
          const href = el.getAttribute('href') ?? '';
          hide = href.startsWith('/') && !opens(href.split('?')[0]);
        }
        if (!hide && !ownThings) hide = CHANGES.test((el.getAttribute('aria-label') || el.textContent || '').trim());
        if (hide) { el.style.display = 'none'; el.dataset.hiddenForKind = '1'; }
      }
    };
    sweep();
    const watch = new MutationObserver(sweep);
    watch.observe(main, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [kind, pathname, opens]);
}
