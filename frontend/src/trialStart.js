/**
 * The iPhone and iPad app only: asking the person to start the free trial before the first change in a part it covers.
 * The screen is components/TrialStartDialog.jsx, which says here that it is ready. Two places ask: a change that was held
 * (device/adapter.js), and cooking mode when it opens (components/CookingView.jsx).
 */
let screen = null;
let asking = null;
let declined = false;

/**
 * "Not now" holds until the person next touches the app: ten photos picked at once ask one time, not ten. The tap that said no is
 * already past by the time these start listening, so it is the next one that clears it.
 */
function holdTheNo() {
  if (typeof window === 'undefined' || !window.addEventListener) return;
  declined = true;
  const touches = ['pointerdown', 'keydown', 'click'];
  const clear = () => { declined = false; for (const one of touches) window.removeEventListener(one, clear, true); };
  for (const one of touches) window.addEventListener(one, clear, true);
}

/** The dialog hands in how to open it: a function that answers true (started or unlocked) or false (not now). Returns how to take it back. */
export function setTrialScreen(open) {
  screen = open;
  return () => { if (screen === open) screen = null; };
}

/**
 * Asks once, however many changes are waiting: they all get the same answer. With no screen to ask on, the answer is no.
 * `saving` is true when something typed is being held, so the screen can say it is kept.
 */
export function askToStart({ saving = false } = {}) {
  if (!screen || declined) return Promise.resolve(false);
  asking ??= Promise.resolve(screen({ saving })).catch((problem) => { console.error(problem); return false; })
    .then((yes) => { if (!yes) holdTheNo(); return yes; }).finally(() => { asking = null; });
  return asking;
}
