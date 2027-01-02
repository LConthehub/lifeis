/**
 * What each kind of sign-in may reach. This is the one place that decides, and it is checked once in app.ts before
 * any address is answered, so a new page cannot forget the rule.
 *
 * Adult: everything. Kid: the parts marked `kid: true` below, to look at. A kid changes only what is marked `kidOwn`
 * (their own things: lists they make, timers, their own password and look) and the few addresses in KID_ADDS and CHECKS
 * (adding to the grocery list, checking off a chore, a routine step or a grocery). A part with `kidPaths` (the collection)
 * opens to a kid only at the addresses listed there, whatever the method. Helper: only what an adult shared by
 * name (`helper: 'read'` parts, and only those in helper_shares), read-only, plus the few check-off addresses in CHECKS.
 *
 * A part is the words after /api/: `kitchen`, or deeper (`kitchen/grocery`, `things/upkeep/members`). The longest
 * match wins. A part that is not listed is refused to a kid and a helper, and a test walks the real route table and
 * fails when a route has no row here, so a new address always gets a decision.
 */
import { BOOK_SERVICE, GROCERY_SERVICE, TITLE_SERVICES, type SignInKind } from '../../core/src/index.ts';

export type Rule = {
  /** May a kid look at it (GET)? */
  kid: boolean;
  /** May a kid also add and change it? Only for their own things: what they add is private to them, like an adult's. */
  kidOwn?: boolean;
  /** When set, a kid reaches only these addresses (the words after /api/, with the method) and no others under this part. */
  kidPaths?: { method: string; path: RegExp }[];
  /** An outside service (see core/src/lookups.ts): a kid reaches it only while an adult has turned this one on for them. */
  service?: string;
  /**
   * For a helper: `read` (GET, only when an adult shared this part with them), `open` (GET, always: plain
   * things like the menu), `any` (their own sign-in), or `no`.
   */
  helper: 'no' | 'read' | 'open' | 'any';
};

const no: Rule = { kid: false, helper: 'no' };
const adults = no;
/** A kid looks, and a helper looks at it when an adult shared it with them by name. */
const kidShared: Rule = { kid: true, helper: 'read' };
/** A kid looks. A helper does not reach it. */
const kidOnly: Rule = { kid: true, helper: 'no' };
/** A kid's own things: they add and change them, and what they add is theirs. */
const kidOwn: Rule = { kid: true, kidOwn: true, helper: 'no' };

/**
 * Every part of the address list. Money, what is kept private (medicines, checkups, the incident log, care, jottings,
 * measures), mail, the assistant, keys, anything that reaches outside the device (lookups, weather, calendar links, AI)
 * and Settings beyond a person's own sign-in are adults only. The one exception is the few look-ups a kid may use once an
 * adult has turned that service on for that kid (`service`).
 */
export const RULES: Record<string, Rule> = {
  // ----- a family screen's own addresses (familyScreenRoutes.ts). Only a family screen reaches them. -----
  'family-screen': no,
  // The TV screen's copy, locked and sent by the page to a paired TV (tvScreenRoutes.ts). Adults only.
  'tv-screen': adults,

  // ----- the person's own sign-in -----
  'auth': { kid: true, kidOwn: true, helper: 'any' },
  'account': { kid: true, kidOwn: true, helper: 'open' },
  'life': { kid: true, kidOwn: true, helper: 'open' },
  // Which sections are on or off. A kid or helper reads them with their life profile; changing them is for adults (and then only a person in charge).
  'features': adults,
  // "What's new" after an update tells of the adults' pages.
  'whats-new': adults,
  'health': { kid: true, kidOwn: true, helper: 'open' },
  // The ticker's own switch and its lines; the lines hold only what that sign-in already reaches (tickerRoutes.ts).
  'ticker': { kid: true, kidOwn: true, helper: 'any' },
  // What you deleted yourself, for 30 days. A helper deletes nothing, so has none.
  'trash': kidOwn,

  // ----- allowed for a kid: the family's everyday parts, to look at -----
  'calendar': kidOnly,
  'calendar/link': adults,
  'calendar/others': adults,
  'plans': kidOnly,
  'plans/holidays': adults,
  // Gift wishlists: a wish for someone is hidden from them, so a kid or helper reaches none (core/src/wishlist.ts).
  'wishlist': adults,
  // The house wishlist: a kid sees it and adds; core (houseWishlist.ts) lets them change and remove only what they added, and never mark it bought.
  'house-wishlist': kidOwn,
  // Day counts: a kid looks at the ones an adult shared (core/src/dayCounters.ts keeps the just-me ones to their maker).
  'day-counters': kidOnly,
  'plans/trips': adults,
  'cooking': kidOwn,
  // A kid reads a recipe's steps with their amounts (GET only) and keeps their own place (cooking/places, under cooking). Fixing a step and adding a note change the recipe for everyone, so a kid cannot.
  'cooking/recipes': kidOnly,
  'prep': kidOnly,
  'kitchen': kidOnly,
  'kitchen/grocery': kidShared,
  // Which planned meals each line is for: that is the week's plan, so a helper shared only the list does not get it.
  'kitchen/grocery/needs': kidOnly,
  'kitchen/recipes': kidOnly,
  'kitchen/plan': kidOnly,
  'kitchen/pantry': kidOnly,
  'kitchen/recipes/from-web': adults,
  // The allergy setup holds the names typed for each allergen and the words and swaps lists: adults only. A kid still sees the flags on recipes and the status.
  'kitchen/allergies': adults,
  'kitchen/allergies/recipes': kidOnly,
  'kitchen/allergies/status': kidOnly,
  'kitchen/allergies/meals': kidOnly,
  // Recipes from a book (an epub): the switch and the import are for adults, and only on a Life Is the person hosts.
  'kitchen/book-import': adults,
  'kitchen/mealboard': adults,
  // Planning two weeks of dinners is for adults, like the meals themselves.
  'kitchen/two-weeks': adults,
  // The household's collection: a kid looks at what is not for grown-ups only, and checks a copy out to themselves and back in. Never add, change, rate or delete,
  // and no prices (core/ media.ts KidView decides what they are shown; this decides which addresses they may call).
  'media': {
    kid: true, helper: 'no',
    kidPaths: [
      { method: 'GET', path: /^media$/ }, { method: 'GET', path: /^media\/\d+$/ }, { method: 'GET', path: /^media\/\d+\/cover$/ },
      { method: 'GET', path: /^media\/barcode$/ }, { method: 'GET', path: /^media\/out$/ },
      { method: 'POST', path: /^media\/copies\/\d+\/check-(out|in)$/ },
      // Checking out a stack (themself only), taking back their own scan, and their own turns (core/ media.ts).
      { method: 'POST', path: /^media\/scan$/ }, { method: 'POST', path: /^media\/turns\/\d+\/undo$/ },
      { method: 'GET', path: /^media\/history$/ }, { method: 'GET', path: /^media\/\d+\/history$/ },
    ],
  },
  'media/lists': kidOwn,
  'media/list': kidOwn,
  'routines': kidShared,
  'routine-day': { kid: true, kidOwn: true, helper: 'read' },
  'things/upkeep': kidShared,
  'things/upkeep/members': adults,
  'things/upkeep/allowance': adults,
  'things/upkeep/points': adults,
  'things/upkeep/sets': adults,
  'things/upkeep/people': adults,
  'things/upkeep/starters': adults,
  'things/upkeep/turns': adults,
  'things/catalog': adults,
  'things/upkeep/scores': adults,
  'things/upkeep/chart': adults,
  'things/pets': kidShared,
  'manual': kidShared,
  'manual/share': adults,
  'manual/until': adults,
  'manual/credit': adults,

  // ----- outside services: a kid reaches one only while an adult has turned that one on for them -----
  'lookups/book': { kid: true, service: 'books', helper: 'no' },
  'lookups/product': { kid: true, service: 'groceries', helper: 'no' },
  'lookups/title': { kid: true, service: 'titles', helper: 'no' },

  // ----- adults only -----
  'actions': adults,
  'assistant': adults,
  'backup': adults,
  'backup-copy': adults,
  'busy': adults,
  'care': adults,
  'check-ins': adults,
  'checkups': adults,
  'connector': adults,
  'export': adults,
  'first-step': adults,
  'garden': adults,
  'home': adults,
  'home-services': adults,
  'household': adults,
  'incidents': adults,
  'jottings': adults,
  // The story of a thing, recipe, project, plan or pet, and looking back at a day or a year (rememberRoutes.ts). They read across
  // the adults' pages, jottings included, so adults only.
  'story': adults,
  'look-back': adults,
  'keys': adults,
  'webhooks': adults,
  'api-keys': adults,
  'lookups': adults,
  'mail': adults,
  'measures': adults,
  'medicines': adults,
  // The home's power, water and gas meters: every adult's, like the bills they belong with.
  'meters': adults,
  'money': adults,
  'paused': adults,
  'photos': adults,
  'pots': adults,
  'privacy': adults,
  'projects': adults,
  'recalls': adults,
  'reminders': adults,
  'search': adults,
  'security': adults,
  'shopping': adults,
  'splits': adults,
  'start': adults,
  'tags': adults,
  'things': adults,
  'users': adults,
  'voice': adults,
  'weather': adults,
  'your-data': adults,
};

/**
 * What a kid may add, beyond their own things: onto the family's grocery list. The allergy flags on meals typed by name are
 * asked for with a POST (the names go in the body) but only read: nothing is added.
 */
export const KID_ADDS: { method: string; path: RegExp }[] = [
  { method: 'POST', path: /^kitchen\/grocery$/ },
  { method: 'POST', path: /^kitchen\/grocery\/paste(\/read)?$/ },
  { method: 'POST', path: /^kitchen\/allergies\/meals$/ },
];

/** Addresses under a part a kid may look at that a kid still never opens (what a plan costs is money). */
export const KID_NEVER: RegExp[] = [/^plans\/\d+\/cost$/];

/** The outside services an adult can turn on for a kid, by the name the Settings page shows. The words say what is sent (see core/src/lookups.ts).
 *  Owner's manuals are not here: they are looked for on a thing's page, and Things is an adult's part. */
export const KID_SERVICES: { key: string; name: string; sends: string }[] = [
  { key: 'books', name: BOOK_SERVICE.name, sends: BOOK_SERVICE.sends },
  { key: 'groceries', name: GROCERY_SERVICE.name, sends: GROCERY_SERVICE.sends },
  { key: 'titles', name: TITLE_SERVICES.name, sends: TITLE_SERVICES.sends },
];

/** The few addresses a helper or a kid may use to check something off (their own name goes on it), and the part a helper needs shared. */
export const CHECKS: { method: string; path: RegExp; part: string }[] = [
  { method: 'POST', path: /^kitchen\/grocery\/\d+\/tick$/, part: 'kitchen/grocery' },
  { method: 'POST', path: /^things\/upkeep\/\d+\/done$/, part: 'things/upkeep' },
  { method: 'PUT', path: /^routine-day\/steps\/\d+$/, part: 'routine-day' },
];

/** The parts an adult can share with a helper by name. */
export const HELPER_PARTS: string[] = Object.entries(RULES).filter(([, r]) => r.helper === 'read').map(([key]) => key);

/** What an adult picks from when sharing with a helper: the words shown, and the parts that open together. */
export const HELPER_SHARES: { key: string; label: string; parts: string[] }[] = [
  { key: 'grocery', label: 'The grocery list', parts: ['kitchen/grocery'] },
  { key: 'chores', label: 'The chore list', parts: ['things/upkeep'] },
  { key: 'routines', label: "The routines for the kids and pets (a pet's feeding, a bedtime)", parts: ['routines', 'routine-day'] },
  { key: 'manual', label: 'The house manual', parts: ['manual'] },
  { key: 'pets', label: 'The pets, with their feeding, vet and notes', parts: ['things/pets'] },
];

/** What an address starts with, as the words after /api/: `kitchen/grocery/12/tick` gives ['kitchen', 'grocery', '12', 'tick']. */
const words = (path: string): string[] => path.replace(/^\/api\//, '').split('/').filter(Boolean);

/** The row that decides this address: the longest part that begins it. Null when no part is listed. */
export function ruleFor(path: string): { part: string; rule: Rule } | null {
  const w = words(path);
  for (let n = w.length; n >= 1; n -= 1) {
    const part = w.slice(0, n).join('/');
    const rule = RULES[part];
    if (rule) return { part, rule };
  }
  return null;
}

/**
 * A family screen reaches its own page and nothing else: not Settings (not even its own password or idle time), not
 * money, health, the household or anything private. It is an allowlist, so a new address is refused to it by default.
 */
export const FAMILY_REACHES: { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^family-screen$/ },
  { method: 'GET', path: /^family-screen\/find$/ },
  { method: 'POST', path: /^family-screen\/grocery$/ },
  { method: 'POST', path: /^family-screen\/grocery\/\d{1,15}\/tick$/ },
  { method: 'GET', path: /^auth\/status$/ },
  { method: 'POST', path: /^auth\/logout$/ },
  { method: 'POST', path: /^auth\/active$/ },
  { method: 'GET', path: /^account$/ },
];
const REFUSED_FOR_FAMILY = 'A family screen shows only its own page.';
const REFUSED_FOR_KID = 'This part is for adults.';
const REFUSED_FOR_HELPER = 'This part is for adults.';

/**
 * Null when the address may be used; otherwise the plain sentence to refuse with. `shared` is what an adult shared
 * with this helper, or, for a kid, the outside services an adult turned on for them. Called for every address after
 * sign-in, before anything else is looked at.
 */
export function refusal(kind: SignInKind, method: string, path: string, shared: string[]): string | null {
  if (kind === 'adult') return null;
  if (kind === 'family') return FAMILY_REACHES.some((r) => r.method === method && r.path.test(words(path).join('/'))) ? null : REFUSED_FOR_FAMILY;
  const found = ruleFor(path);
  const reading = method === 'GET' || method === 'HEAD';
  if (kind === 'kid') {
    if (!found?.rule.kid) return REFUSED_FOR_KID;
    const here = words(path).join('/');
    if (KID_NEVER.some((never) => never.test(here))) return REFUSED_FOR_KID;
    if (found.rule.service && !shared.includes(found.rule.service)) return 'An adult has not turned that on for you.';
    if (found.rule.kidPaths) return found.rule.kidPaths.some((k) => k.method === method && k.path.test(here)) ? null : REFUSED_FOR_KID;
    if (reading || found.rule.kidOwn) return null;
    return CHECKS.some((c) => c.method === method && c.path.test(here)) || KID_ADDS.some((a) => a.method === method && a.path.test(here)) ? null : REFUSED_FOR_KID;
  }
  if (!found) return REFUSED_FOR_HELPER;
  const { part, rule } = found;
  if (rule.helper === 'any') return null;
  if (rule.helper === 'open') return reading ? null : 'A helper can look but not change things.';
  const checking = CHECKS.find((c) => c.method === method && c.path.test(words(path).join('/')));
  if (checking) return shared.includes(checking.part) ? null : 'That has not been shared with you.';
  if (rule.helper === 'read') {
    if (!reading) return 'A helper can look and check things off, but not add, change or remove.';
    return shared.includes(part) ? null : 'That has not been shared with you.';
  }
  return REFUSED_FOR_HELPER;
}
