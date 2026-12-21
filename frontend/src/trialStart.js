/**
 * The iPhone and iPad app only: asking the person to start the free trial before the first change in a part it covers.
 * The screen is components/TrialStartDialog.jsx, which says here that it is ready. Two places ask: a change that was held
 * (device/adapter.js), and cooking mode when it opens (components/CookingView.jsx).
 */
let screen = null;
let asking = null;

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
  if (!screen) return Promise.resolve(false);
  asking ??= Promise.resolve(screen({ saving })).catch((problem) => { console.error(problem); return false; }).finally(() => { asking = null; });
  return asking;
}
