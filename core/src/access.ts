/**
 * What is free and what the one-time unlock covers, when Life Is keeps everything on the device.
 *
 * Free for good: the kitchen by hand (recipes, up to FREE_RECIPES of them, the week, groceries, the pantry, the allergy check,
 * SNAP tags) and backups. The kitchen's time and money savers (PAID_KITCHEN below) are covered by the unlock, with the same
 * 14 days to try them (owner, Dec 12 and Dec 17, 2026). The recipe limit is not lifted by the trial; recipeLimit.ts keeps it.
 * Covered by the unlock: everything else kept on the device (the house manual, home lab, shopping, cooking, keys and recalls included, shared costs and savings pots too, and routines: making and changing them. Ticking a
 * step, or finishing a time, lives under /api/routine-day and stays free after the trial, so a routine can always be used). Each of those can be tried for 14 days, counted
 * from the first time something is written in one of them. Check-ins, checkups, the incident log and jottings stay free:
 * of the newer parts, only the money ones are covered (owner, Dec 4, 2026). The family screen is covered too (owner, Dec 13, 2026);
 * today it only runs on a Life Is someone hosts, so this matters once it reaches the app.
 *
 * The promise that matters: when the trial ends, nothing that was entered is hidden or taken away. Those
 * parts can still be read, searched and backed up; they just can't be changed until Life Is is unlocked.
 *
 * None of this applies to a Life Is someone hosts themselves, or to the app when it is connected to one.
 * Nothing here talks to a shop: whether it has been unlocked, and when the trial began, are handed in.
 */
import { ACTION_LIST } from './actions.ts';

export const TRIAL_DAYS = 14;
export const PRICE = '$14.99';
/** The first part of an address (/api/<this>/…) for each part the unlock covers. */
export const PAID_PARTS = ['things', 'garden', 'projects', 'plans', 'calendar', 'media', 'mail', 'money', 'assistant', 'routines', 'measures', 'manual', 'home-services', 'shopping', 'cooking', 'keys', 'recalls', 'medicines', 'care', 'splits', 'pots', 'family-screen'] as const;

/**
 * The kitchen's time and money savers, by address: what adds or changes something with them. Finishing with what is already there
 * (a leftover eaten, a jar opened, a scan taken back) stays free, so nothing a person entered is ever stuck.
 */
const PAID_KITCHEN: readonly RegExp[] = [
  /^\/api\/kitchen\/(recipes\/file|mealboard|mealboard\/paste)$/,              // many recipes from a file or another app
  /^\/api\/kitchen\/book-import(\/save)?$/,                                      // a page of a cookbook by photo
  /^\/api\/kitchen\/two-weeks\/(gaps|put)$/,                                     // plan two weeks
  /^\/api\/kitchen\/leftovers(\/[0-9]+)?$/,                                      // leftovers
  /^\/api\/kitchen\/grocery\/note\/read$/,                                      // a handwritten note by photo
  /^\/api\/kitchen\/pantry\/scan$/,                                             // scan to add
  /^\/api\/kitchen\/pantry\/preserving(\/[0-9]+(\/(seal|next-year))?|\/supplies)?$/, // canning and preserving
  /^\/api\/prep\//,                                                             // prep and thaw reminders
];
/** In /api/shopping, what the owner kept free: SNAP tags. Prices, trips, stores and coupons are covered. */
const FREE_SHOPPING = /^\/api\/shopping\/snap(-fix|-food)?(\/[0-9]+)?$/;

export type Held = { trial_started: string | null; unlocked: boolean };
export type Access = {
  /** unlocked: paid for. unstarted: nothing covered has been written yet. trial: within the trial's days. ended: after them. */
  state: 'unlocked' | 'unstarted' | 'trial' | 'ended';
  /** Whole days of trial left, counting today. 0 once it has ended; null when unlocked. */
  days_left: number | null;
  trial_days: number;
  price: string;
};

const DAY = 86_400_000;

export function accessNow(held: Held, now: Date): Access {
  const base = { trial_days: TRIAL_DAYS, price: PRICE };
  if (held.unlocked) return { state: 'unlocked', days_left: null, ...base };
  const began = held.trial_started ? Date.parse(held.trial_started) : NaN;
  if (Number.isNaN(began)) return { state: 'unstarted', days_left: TRIAL_DAYS, ...base };
  // A clock set back before the trial began doesn't lengthen it.
  const left = Math.ceil((began + TRIAL_DAYS * DAY - Math.max(now.getTime(), began)) / DAY);
  return left > 0 ? { state: 'trial', days_left: left, ...base } : { state: 'ended', days_left: 0, ...base };
}

/**
 * The trial day to keep after bringing a backup back: the earlier of the phone's own and the backup's, so a
 * restore can never make a trial longer. Either may be missing (an older backup has none).
 */
export function earlierTrial(own: string | null | undefined, restored: string | null | undefined): string | null {
  const days = [own, restored].filter((d): d is string => typeof d === 'string' && !Number.isNaN(Date.parse(d)));
  if (days.length === 0) return null;
  return days.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
}

/** Whether an address belongs to a part the unlock covers. */
export function isPaidPath(path: string): boolean {
  const part = /^\/api\/([a-z-]+)/.exec(path)?.[1];
  // Working out what a split would come to writes nothing, so it stays free like reading.
  if (path === '/api/splits/preview') return false;
  // Closing the after-trip card changes no money, so it can always be put away.
  if (/^\/api\/shopping\/trips\/[0-9]+\/dismiss$/.test(path)) return false;
  if (FREE_SHOPPING.test(path)) return false;
  if (PAID_KITCHEN.some((one) => one.test(path))) return true;
  // A short request from Siri, Google or a link belongs to the part of Life Is it touches.
  const action = /^\/api\/actions\/([a-z-]+)/.exec(path)?.[1];
  if (action) return ACTION_LIST.find((a) => a.id === action)?.part !== 'kitchen';
  // Bringing a download back in writes into every part at once, so it counts as a change to the paid parts.
  // Downloading everything, and looking a file over, stay free: your data is always yours to take.
  if (/^\/api\/export\/(bring-in|pictures)$/.test(path)) return true;
  // Tags reach into every part. Tagging a recipe, and making a tag name for it, stay free with the kitchen;
  // tagging anything else, tagging many at once, and renaming, nesting, merging or deleting tags are covered.
  if (part === 'tags') return !/^\/api\/tags(\/on\/recipe\/[0-9]+)?$/.test(path);
  return (PAID_PARTS as readonly string[]).includes(part ?? '');
}

/** On the iPhone, before the free trial item is claimed (frontend/src/device/unlock.js): a change to a covered part waits for it. */
export const TRIAL_FIRST_MESSAGE = 'Start the free trial first: tap Start free trial on this page, or in Settings under Unlocking Life Is. Nothing is charged.';

export const ENDED_MESSAGE = `The free trial of this part of Life Is has ended. Everything you entered is still here to read and to back up. Unlocking Life Is (${PRICE}, once) lets you change it again. Already bought it? Tap "Restore my purchase" in Settings.`;

/**
 * What to do with one request: 'go', 'start' (go, and the trial begins now), or 'read_only' (refuse: the
 * trial has ended and this would change something).
 */
export function decide(access: Access, method: string, path: string, body?: Record<string, unknown>): 'go' | 'start' | 'read_only' {
  if (access.state === 'unlocked' || !isPaidPath(path) || method === 'GET') return 'go';
  // Taking a leftover or a batch of jars off the list is finishing with it, not using the tool.
  if (method === 'DELETE' && path.startsWith('/api/kitchen/')) return 'go';
  // Taking every prep reminder off a recipe or a meal is the only way to stop them, so it always works.
  if (method === 'PUT' && path.startsWith('/api/prep/') && body && Object.keys(body).length === 1 && Array.isArray(body.steps) && body.steps.length === 0) return 'go';
  if (access.state === 'unstarted') return 'start';
  return access.state === 'ended' ? 'read_only' : 'go';
}
