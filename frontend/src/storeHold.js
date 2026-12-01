/**
 * Parts held back in the Android app, and nowhere else.
 *
 * Google Play lets only an organization account publish an app with medicine management, and Life Is is on a
 * personal account (Google turned down release 1.0 (1) for it, Dec 1, 2026). So the Android app leaves out
 * Medicines, and Caring for, which is built on the medicines list. Nothing is deleted: the pages, the data and
 * the server are untouched, and a browser or a Life Is someone hosts shows them as before.
 *
 * TO BRING THEM BACK: empty this list (or take one address out), and build again.
 */
const HELD_ON_ANDROID = ['/medicines', '/care'];

const android = () => typeof window !== 'undefined' && window.Capacitor?.getPlatform?.() === 'android';

/** True when this address (a page, or a link into it) is held back here. */
export const held = (address) => {
  if (!android() || typeof address !== 'string') return false;
  const path = address.split(/[?#]/)[0];
  return HELD_ON_ANDROID.some((part) => path === part || path.startsWith(part + '/'));
};
