/**
 * Parts held back in the Android and iPhone apps, and nowhere else.
 *
 * (The iPhone app holds the same pages, the owner's choice, Dec 4, 2026.)
 *
 * Google Play lets only an organization account publish an app with medicine management, and Life Is is on a
 * personal account (Google turned down release 1.0 (1) for it, Dec 1, 2026). So the Android app leaves out
 * Medicines, and Caring for, which is built on the medicines list. Checkups, Check-in and Measures are held too
 * (the owner's choice, the same day), so Google has no health record keeping to weigh. Workouts stay: they are
 * routines. Nothing is deleted: the pages, the data and
 * the server are untouched, and a browser or a Life Is someone hosts shows them as before.
 *
 * TO BRING THEM BACK: empty this list (or take one address out), name the part again in components/TrialWords.jsx and UnlockWords.jsx, and build again.
 */
const HELD_ON_PHONE_APPS = ['/medicines', '/care', '/checkups', '/check-in', '/measures'];

const phoneApp = () => typeof window !== 'undefined' && ['android', 'ios'].includes(window.Capacitor?.getPlatform?.());

/** True when this address (a page, or a link into it) is held back here. */
export const held = (address) => {
  if (!phoneApp() || typeof address !== 'string') return false;
  const path = address.split(/[?#]/)[0];
  return HELD_ON_PHONE_APPS.some((part) => path === part || path.startsWith(part + '/'));
};
