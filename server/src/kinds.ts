/**
 * What each kind of sign-in may reach. This is the one place that decides, and it is checked once in app.ts before
 * any address is answered, so a new page cannot forget the rule.
 *
 * Adult: everything. Kid: only the parts marked `kid: true` below. Helper: only what an adult shared by name
 * (`helper: 'read'` parts, and only those in helper_shares), read-only, plus the few check-off addresses in CHECKS.
 *
 * A part is the words after /api/: `kitchen`, or deeper (`kitchen/grocery`, `things/upkeep/members`). The longest
 * match wins. A part that is not listed is refused to a kid and a helper, and a test walks the real route table and
 * fails when a route has no row here, so a new address always gets a decision.
 */
import type { SignInKind } from '../../core/src/index.ts';

export type Rule = {
  /** May a kid reach it? Whatever a kid adds is private to them, like an adult's. */
  kid: boolean;
  /**
   * For a helper: `read` (GET, only when an adult shared this part with them), `open` (GET, always: plain
   * things like the menu), `any` (their own sign-in), or `no`.
   */
  helper: 'no' | 'read' | 'open' | 'any';
};

const no: Rule = { kid: false, helper: 'no' };
const adults = no;
/** Kids and helpers read only: shared by name for a helper. */
const kidShared: Rule = { kid: true, helper: 'read' };
/** Kids only. */
const kidOnly: Rule = { kid: true, helper: 'no' };

/**
 * Every part of the address list. Money, what is kept private (medicines, checkups, the incident log, care, jottings,
 * measures), mail, the assistant, keys, anything that reaches outside the device (lookups, weather, calendar links, AI)
 * and Settings beyond a person's own sign-in are adults only. The per-thing switch that lets a kid use an outside
 * service is a later step: for now a kid is simply refused.
 */
export const RULES: Record<string, Rule> = {
  // ----- the person's own sign-in -----
  'auth': { kid: true, helper: 'any' },
  'account': { kid: true, helper: 'open' },
  'life': { kid: true, helper: 'open' },
  'health': { kid: true, helper: 'open' },

  // ----- allowed for a kid -----
  'calendar': kidShared,
  'calendar/link': adults,
  'calendar/others': adults,
  'cooking': kidOnly,
  'prep': kidOnly,
  'kitchen': kidOnly,
  'kitchen/grocery': kidShared,
  'kitchen/recipes': kidShared,
  'kitchen/plan': kidShared,
  'kitchen/pantry': kidShared,
  'kitchen/recipes/from-web': adults,
  'media/lists': kidShared,
  'media/list': kidOnly,
  'routines': kidShared,
  'routine-day': kidShared,
  'things/upkeep': kidShared,
  'things/upkeep/members': adults,
  'things/upkeep/allowance': adults,
  'things/upkeep/points': adults,
  'things/upkeep/sets': adults,
  'things/pets': kidShared,
  'manual': kidShared,
  'manual/share': adults,
  'manual/until': adults,
  'manual/credit': adults,

  // ----- adults only -----
  'actions': adults,
  'assistant': adults,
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
  'keys': adults,
  'lookups': adults,
  'mail': adults,
  'measures': adults,
  'media': adults,
  'medicines': adults,
  'money': adults,
  'paused': adults,
  'photos': adults,
  'plans': adults,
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

/** The few addresses a helper may use to check something off (their own name goes on it), and the part each needs shared. */
export const CHECKS: { method: string; path: RegExp; part: string }[] = [
  { method: 'POST', path: /^kitchen\/grocery\/\d+\/tick$/, part: 'kitchen/grocery' },
  { method: 'POST', path: /^things\/upkeep\/\d+\/done$/, part: 'things/upkeep' },
  { method: 'PUT', path: /^routine-day\/steps\/\d+$/, part: 'routine-day' },
  { method: 'POST', path: /^media\/lists\/\d+\/watched$/, part: 'media/lists' },
];

/** The parts an adult can share with a helper by name. */
export const HELPER_PARTS: string[] = Object.entries(RULES).filter(([, r]) => r.helper === 'read').map(([key]) => key);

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

const REFUSED_FOR_KID = 'This part is for adults.';
const REFUSED_FOR_HELPER = 'This part is for adults.';

/**
 * Null when the address may be used; otherwise the plain sentence to refuse with. `shared` is what an adult shared
 * with this helper. Called for every address after sign-in, before anything else is looked at.
 */
export function refusal(kind: SignInKind, method: string, path: string, shared: string[]): string | null {
  if (kind === 'adult') return null;
  const found = ruleFor(path);
  if (kind === 'kid') return found?.rule.kid ? null : REFUSED_FOR_KID;
  if (!found) return REFUSED_FOR_HELPER;
  const { part, rule } = found;
  const reading = method === 'GET' || method === 'HEAD';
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
