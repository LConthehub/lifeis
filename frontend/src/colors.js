/**
 * Which set of colors the app wears (Settings > Look): the browns and cream, or Azalea Swamp Princess.
 * The colors themselves are in colors.css; /theme.js puts data-colors on <html> before the page draws.
 *
 * Azalea Swamp Princess is part of the one-time unlock, like the other paid parts. Where Life Is keeps everything on
 * the phone, it can be picked while the free trial runs and once unlocked. If the trial ends without unlocking, the
 * pick is kept but the colors are put away (the browns come back) until Life Is is unlocked. A Life Is the person
 * hosts has no unlock, so it is always there.
 */
import axios from 'axios';
import { onDevice } from './where';

const KEY = 'lifeis.colors';
// Set while the colors are put away, so /theme.js draws the browns from the first moment instead of flashing pink.
const HELD = 'lifeis.colors-held';

/** 'azalea' or 'life' (the browns and cream), as picked on this device. */
export function chosenColors() {
  try { return window.localStorage.getItem(KEY) === 'azalea' ? 'azalea' : 'life'; } catch { return 'life'; }
}

/** Whether the paid colors may be worn, from the answer of /api/access (null: not known yet). */
export const colorsOpen = (access) => !onDevice() || (access != null && access.state !== 'ended');

// /theme.js decides from what is kept (the pick, and whether it is put away). Without it (a test page), set it here.
const apply = () => {
  if (window.lifeisApplyTheme) { window.lifeisApplyTheme(); return; }
  let held = false;
  try { held = Boolean(window.localStorage.getItem(HELD)); } catch { /* nothing kept */ }
  if (chosenColors() === 'azalea' && !held) document.documentElement.setAttribute('data-colors', 'azalea');
  else document.documentElement.removeAttribute('data-colors');
};

export function pickColors(set) {
  try {
    if (set === 'azalea') window.localStorage.setItem(KEY, 'azalea'); else window.localStorage.removeItem(KEY);
  } catch { /* storage is blocked: the choice lasts until this page closes */ }
  apply();
}

function hold(held) {
  try {
    if (held) window.localStorage.setItem(HELD, '1'); else window.localStorage.removeItem(HELD);
  } catch { /* nothing to keep it in */ }
  apply();
}

/** On the phone: puts the colors away when the trial has ended, and brings them back once unlocked. Returns a stop. */
export function watchColorsAccess() {
  if (!onDevice()) { hold(false); return () => {}; }
  const look = () => axios.get('/api/access', { headers: { 'X-Background': '1' } })
    .then(({ data }) => hold(!colorsOpen(data)))
    .catch(() => {});
  look();
  // After buying, restoring, or a refund found at the next check.
  window.addEventListener('lifeis-access', look);
  return () => window.removeEventListener('lifeis-access', look);
}
