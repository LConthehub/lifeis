/**
 * What is free and what the one-time unlock covers, when Life Is keeps everything on the device.
 *
 * Free for good: the everyday kitchen (recipes, up to FREE_RECIPES of them, the week, groceries, the pantry, the allergy check,
 * SNAP tags) and backups. The kitchen's time and money savers (PAID_KITCHEN below) are covered by the unlock, with the same
 * 14 days to try them (owner, Dec 12 and Dec 17, 2026). The recipe limit is not lifted by the trial; recipeLimit.ts keeps it.
 * Covered by the unlock: everything else kept on the device (the house manual, home lab, shopping, cooking, keys and recalls included, shared costs and savings pots too, and routines: making and changing them. Ticking a
 * step, or finishing a time, lives under /api/routine-day and stays free after the trial, so a routine can always be used). Each of those can be tried for 14 days, counted
 * from the first time something is written in one of them. Check-ins, checkups, the incident log and jottings stay free:
 * of the newer parts, only the money ones are covered (owner, Dec 4, 2026). The family screen is covered too (owner, Dec 13, 2026);
 * today it only runs on a Life Is someone hosts, so this matters once it reaches the app.
 *
 * One clock covers all of them: a single 14-day trial for Life Is, counted from the first thing written in any covered part (owner, Dec 18, 2026).
 * The iPhone and iPad app is the one exception: Apple wants the trial started by a tap, after the app has said how long it is, what stops and
 * what it costs (App Review guideline 3.1.1). There `asks_first` is set, an unstarted trial never begins by itself, and decide() answers 'ask'.
 *
 * The promise that matters: when the trial ends, nothing that was entered is hidden or taken away. Those
 * parts can still be read, searched and backed up. Finishing what is already there stays free too (FINISHING below: Done,
 * Paid, back on the shelf, a guest who came, and undoing the same mark). Adding and changing need the unlock.
 *
 * None of this applies to a Life Is someone hosts themselves, or to the app when it is connected to one.
 * Nothing here talks to a shop: whether it has been unlocked, and when the trial began, are handed in.
 */
import { ACTION_LIST } from './actions.ts';

export const TRIAL_DAYS = 14;
export const PRICE = '$14.99';
/** The first part of an address (/api/<this>/…) for each part the unlock covers. */
export const PAID_PARTS = ['things', 'garden', 'projects', 'plans', 'calendar', 'media', 'mail', 'money', 'assistant', 'routines', 'measures', 'manual', 'home-services', 'shopping', 'cooking', 'keys', 'recalls', 'medicines', 'care', 'splits', 'pots', 'family-screen', 'house-wishlist', 'day-counters', 'meters'] as const;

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
  /^\/api\/kitchen\/nutrition\//,                                               // nutrition from ingredients
];
const ID = '[0-9]{1,15}';
const at = (tail: string) => new RegExp(`^/api/${tail.replace(/:id/g, ID)}$`);
/**
 * Finishing, which stays free after the trial (owner, Dec 18, 2026): marking something already there as done, paid, returned or
 * attended, and undoing that same mark. Nothing here adds a record or changes details. `only` lists the one or two fields a request
 * may carry for it to count (a tick sends just that field); a request with anything else in it is a change, and is refused.
 * The two mark-only requests that can't be told apart by their body alone are finishesProject() and the pages' own lists below.
 */
const FINISHING: readonly { method: string; path: RegExp; only?: readonly string[] }[] = [
  // Upkeep jobs, chores, bills and pet care: Done, and taking it back; an allowance marked paid, and taken back.
  { method: 'POST', path: at('things/upkeep/:id/done') },
  { method: 'DELETE', path: at('things/upkeep/done/:id') },
  // A reading noted without doing the job (the car's miles, a machine's hours): free, as it is only keeping a count (owner, Dec 26, 2026).
  { method: 'POST', path: at('things/upkeep/:id/reading') },
  { method: 'POST', path: at('things/upkeep/allowance/paid') },
  { method: 'DELETE', path: at('things/upkeep/allowance/paid/:id') },
  // A day count that happened again today, and taking it back.
  { method: 'POST', path: at('day-counters/:id/again') },
  { method: 'DELETE', path: at('day-counters/:id/again') },
  // A landlord's repair marked fixed.
  { method: 'POST', path: at('things/renting/jobs/:id/fixed') },
  // A thing on the donate pile dropped off, and that taken back.
  { method: 'POST', path: at('things/items/:id/dropped-off') },
  { method: 'DELETE', path: at('things/items/:id/dropped-off') },
  // A moving box marked packed or moved (or back), and unpacked into a place. Where it is going is changing it.
  { method: 'PUT', path: at('things/packing/boxes/:id'), only: ['state'] },
  { method: 'POST', path: at('things/packing/boxes/:id/unpack') },
  // A garden plant's watering.
  { method: 'POST', path: at('garden/plants/:id/water') },
  // A project's cost marked paid, and taken back. Setting a project Finished is finishesProject().
  { method: 'POST', path: at('projects/costs/:id/pay') },
  { method: 'POST', path: at('projects/costs/:id/unpay') },
  // A project's step checked off, and unchecked.
  { method: 'PUT', path: at('projects/steps/:id'), only: ['done'] },
  // A job done for its upkeep job (the job planner): logged there, and the project finished.
  { method: 'POST', path: at('projects/:id/finish-job') },
  // A book, film or game put back on the shelf, and that taken back.
  { method: 'POST', path: at('media/copies/:id/check-in') },
  { method: 'POST', path: at('media/turns/:id/undo') },
  // A shared cost settled, and taken back.
  { method: 'POST', path: at('splits/shares/:id/settle') },
  // A recall seen to, and taken back.
  { method: 'POST', path: at('recalls/:id/dismiss') },
  { method: 'POST', path: at('recalls/:id/restore') },
  // A jump in a meter's use, seen.
  { method: 'POST', path: at('meters/:id/seen') },
  // A coupon used.
  { method: 'POST', path: at('shopping/coupons/:id/use') },
  // The family screen's grocery list: ticking a line.
  { method: 'POST', path: at('family-screen/grocery/:id/tick') },
  // Plans: a task or a dish ticked, a guest who came, a tradition kept, decorations put up, taken down and boxed; a year or trip finished.
  { method: 'PUT', path: at('plans/items/:id'), only: ['done'] },
  { method: 'PUT', path: at('plans/food-lines/:id'), only: ['done'] },
  { method: 'PUT', path: at('plans/traditions/:id'), only: ['done'] },
  { method: 'PUT', path: at('plans/holidays/people/:id'), only: ['done'] },
  { method: 'PUT', path: at('plans/holidays/decor/:id'), only: ['put_up', 'taken_down', 'boxed', 'need_done'] },
  { method: 'PUT', path: at('plans/holidays/years/:id/ticks'), only: ['key', 'done'] },
  { method: 'POST', path: at('plans/holidays/years/:id/take-down-done') },
  { method: 'POST', path: at('plans/holidays/years/:id/finish') },
  { method: 'POST', path: at('plans/trips/years/:id/finish') },
  { method: 'PUT', path: at('plans/trips/years/:id'), only: ['packed', 'returned', 'after_done'] },
  { method: 'PUT', path: at('plans/trips/gear/:id'), only: ['packed', 'returned', 'after_done'] },
  { method: 'PUT', path: at('plans/trips/plan-things/:id'), only: ['returned', 'after_done'] },
];

/** Whether a request is finishing with what is already there (Done, Paid, back on the shelf, came), which stays free after the trial. */
export function isFinishing(method: string, path: string, body?: Record<string, unknown>): boolean {
  return FINISHING.some((one) => {
    if (one.method !== method || !one.path.test(path)) return false;
    if (!one.only) return true;
    const sent = body ? Object.keys(body) : [];
    return sent.length > 0 && sent.every((key) => (one.only as readonly string[]).includes(key));
  });
}

/**
 * Setting a project Finished, or taking that back, sends the whole project again (name, kind, status, date, notes). It counts as
 * finishing only when nothing but the status differs from what is kept, and either the new or the old status is Finished.
 */
export function finishesProject(body: Record<string, unknown> | undefined, kept: Record<string, unknown> | null | undefined): boolean {
  if (!body || !kept || body.status === kept.status) return false;
  if (body.status !== 'done' && kept.status !== 'done') return false;
  const same = (a: unknown, b: unknown) => (a ?? '') === (b ?? '');
  return ['name', 'activity', 'due_on', 'notes'].every((key) => same(body[key], kept[key]));
}

/** In /api/shopping, what the owner kept free: SNAP tags. Prices, trips, stores and coupons are covered. */
const FREE_SHOPPING = /^\/api\/shopping\/snap(-fix|-food)?(\/[0-9]+)?$/;

/** `asks_first`: only on the iPhone and iPad app, where the trial begins with a tap and never by itself. */
export type Held = { trial_started: string | null; unlocked: boolean; asks_first?: boolean };
export type Access = {
  /** unlocked: paid for. unstarted: nothing covered has been written yet. trial: within the trial's days. ended: after them. */
  state: 'unlocked' | 'unstarted' | 'trial' | 'ended';
  /** Whole days of trial left, counting today. 0 once it has ended; null when unlocked. */
  days_left: number | null;
  trial_days: number;
  price: string;
  /** Only there, and true, while an unstarted trial waits for the person to start it (the iPhone and iPad app). */
  asks_first?: true;
};

const DAY = 86_400_000;

export function accessNow(held: Held, now: Date): Access {
  const base = { trial_days: TRIAL_DAYS, price: PRICE };
  if (held.unlocked) return { state: 'unlocked', days_left: null, ...base };
  const began = held.trial_started ? Date.parse(held.trial_started) : NaN;
  if (Number.isNaN(began)) return { state: 'unstarted', days_left: TRIAL_DAYS, ...base, ...(held.asks_first ? { asks_first: true as const } : {}) };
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
  // Looking over a pasted answer from an AI app writes nothing either. Adding it does.
  if (path === '/api/assistant/app/read') return false;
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

export const ENDED_MESSAGE = `Your 14-day free trial of Life Is has ended. Everything you entered is still here to read and to back up. Finishing what is already here still works. Adding or changing needs the unlock (${PRICE}, once). Recipes, the week, groceries and your pantry are yours for good. Already bought it? Tap "Restore my purchase" in Settings.`;

/**
 * What to do with one request: 'go', 'start' (go, and the trial begins now), 'ask' (nothing yet: the person has to
 * start the trial or unlock first, on the iPhone and iPad app), or 'read_only' (refuse: the trial has ended and this
 * would change something).
 */
export function decide(access: Access, method: string, path: string, body?: Record<string, unknown>): 'go' | 'start' | 'ask' | 'read_only' {
  if (access.state === 'unlocked' || !isPaidPath(path) || method === 'GET') return 'go';
  // Finishing with what is already there never needs the unlock, and never starts the trial.
  if (isFinishing(method, path, body)) return 'go';
  // Taking a leftover or a batch of jars off the list is finishing with it, not using the tool.
  if (method === 'DELETE' && path.startsWith('/api/kitchen/')) return 'go';
  // Taking every prep reminder off a recipe or a meal is the only way to stop them, so it always works.
  if (method === 'PUT' && path.startsWith('/api/prep/') && body && Object.keys(body).length === 1 && Array.isArray(body.steps) && body.steps.length === 0) return 'go';
  if (access.state === 'unstarted') return access.asks_first ? 'ask' : 'start';
  return access.state === 'ended' ? 'read_only' : 'go';
}
