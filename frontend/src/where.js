/**
 * Where this copy of the pages is running, for the few places that must know.
 *   - in a browser, talking to the Life Is that served them (none of these are true);
 *   - in the app, keeping everything on the device (`onDevice`);
 *   - in the app, signed in to a Life Is the person hosts (`linkedServer`).
 */
const app = () => (typeof window !== 'undefined' ? window.lifeisApp : undefined);

/**
 * The store this phone buys from, as it reads inside a sentence (pass it through t()). The iPhone app must name only Apple's
 * store: Apple turns down an app that names another one.
 */
export const storeName = () => (onApple() ? 'the App Store' : 'Google Play');
/**
 * For walk-throughs only: with this set to "on" in the page's storage, the app tried out in a browser acts as the iPhone app where
 * it buys and where it says so (device/unlock.js). A real phone never looks at it, and nothing in the app sets it.
 */
export const APPLE_SWITCH = 'lifeis.try-apple-stand-in';
const triedAsApple = () => {
  if (window.Capacitor?.getPlatform?.() !== 'web') return false;
  try { return window.localStorage.getItem(APPLE_SWITCH) === 'on'; } catch { return false; }
};
/** Whether this is the iPhone and iPad app. */
export const onApple = () => typeof window !== 'undefined' && (window.Capacitor?.getPlatform?.() === 'ios' || triedAsApple());
/** Whether these pages are inside the app, rather than a browser. */
export const inApp = () => Boolean(app());
/** Whether Life Is is keeping everything on this device, rather than talking to a server. */
export const onDevice = () => app()?.place.kind === 'device';
/** The address of the Life Is this app is signed in to, or null. */
export const linkedServer = () => (app()?.place.kind === 'server' ? app().place.address : null);
/** The address other things (a calendar app, a sticker) should use to reach this Life Is. */
export const serverOrigin = () => linkedServer() ?? window.location.origin;
/** In the app: back to the question of where this phone keeps Life Is. */
export const chooseAgain = () => app()?.chooseAgain();
/** In the app, keeping everything on the device: { count, use() } for the older data "Start fresh" left on the phone, else null. */
export const oldData = () => (onDevice() ? app()?.oldData ?? null : null);
/** In the app, keeping everything on the device: the one-time unlock ({ available, buy, restore, check }), else null. */
export const unlockTools = () => (onDevice() ? app()?.unlock ?? null : null);
