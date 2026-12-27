/**
 * Webhooks: Life Is tells a web address you choose when something changes, so your own scripts and tools (Home Assistant,
 * a smart display) can act on it.
 *
 * What is sent is only what changed: which part of Life Is ("groceries"), whether something was added, changed or
 * deleted, its number, and when. Never a name, a note or an amount. A tool that wants more asks the API with its own key. The one exception is a reminder
 * (chores.due, chores.late, pantry.low): it also names the chore or food, and says when it is due or how much is left.
 * Each message is signed with the webhook's secret (HMAC-SHA256 of the body, in X-LifeIs-Signature), so the tool can tell
 * it came from this Life Is.
 *
 * Who hears what: a webhook belongs to one adult. It hears that adult's own changes in the parts they picked, and
 * anyone's changes to the household kitchen (groceries, pantry, meals, recipes), which every adult shares. The person
 * in charge can also make one for the whole house, which hears anyone's changes to chores, things, pets, the garden,
 * media and projects too. Guns, measures, health records, gift ideas, passwords and keys, money and mail never send
 * anything: they are not parts a webhook can pick.
 *
 * Off until someone makes one. Core never reaches out by itself: the place Life Is runs hands in its Fetcher.
 */
import type { Db, Queries } from './db.ts';
import type { Fetcher } from './connections.ts';
import { Problem } from './problem.ts';
import { kitchen } from './kitchen.ts';
import { clockInZone, todayOf, zoneKnown } from './small.ts';
import { upkeep } from './upkeep.ts';

export type HookArea = 'groceries' | 'pantry' | 'meals' | 'recipes' | 'chores' | 'things' | 'pets' | 'garden' | 'media' | 'projects' | 'calendar' | 'plans' | 'routines' | 'jottings';

/** The parts a webhook can pick, in the order Settings shows them. */
export const HOOK_AREAS: { id: HookArea; label: string }[] = [
  { id: 'groceries', label: 'Grocery list and shopping' },
  { id: 'pantry', label: 'Pantry' },
  { id: 'meals', label: 'Meals on the week' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'chores', label: 'Chores and upkeep' },
  { id: 'things', label: 'Things and places' },
  { id: 'pets', label: 'Pets' },
  { id: 'garden', label: 'Garden' },
  { id: 'media', label: 'Media' },
  { id: 'projects', label: 'Projects' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'plans', label: 'Plans' },
  { id: 'routines', label: 'Routines' },
  { id: 'jottings', label: 'Jottings' },
];
const AREA_IDS = new Set<string>(HOOK_AREAS.map((a) => a.id));

/** Every adult shares the kitchen: a change there by anyone reaches every adult's webhook that picked it. */
const SHARED = new Set<HookArea>(['groceries', 'pantry', 'meals', 'recipes']);
/** What a whole-house webhook also hears from everyone. Calendar, plans, routines and jottings can be just one person's. */
const HOUSE = new Set<HookArea>(['chores', 'things', 'pets', 'garden', 'media', 'projects']);

/**
 * Which part an address is in, by how it starts (after /api/). The first that fits wins, so the narrower comes first.
 * An address in none of them sends nothing: money, mail, health, measures, guns, gifts, settings.
 */
const AREA_PATHS: [string, HookArea | null][] = [
  ['kitchen/grocery', 'groceries'], ['kitchen/next-trip', 'groceries'], ['shopping', 'groceries'],
  ['kitchen/pantry', 'pantry'], ['kitchen/leftovers', 'pantry'],
  ['kitchen/plan', 'meals'], ['kitchen/cook', 'meals'], ['kitchen/meal-names', 'meals'], ['kitchen/mealboard', 'meals'], ['prep', 'meals'],
  ['kitchen/recipes', 'recipes'], ['kitchen/nutrition', 'recipes'], ['kitchen/cooked', 'recipes'], ['kitchen/foods', 'recipes'], ['kitchen/ingredients', 'recipes'], ['cooking', 'recipes'],
  ['things/upkeep', 'chores'],
  ['things/pets', 'pets'],
  ['things/items', 'things'], ['things/places', 'things'], ['things/donate', 'things'], ['things/donated', 'things'], ['things/kinds', 'things'], ['things/fields', 'things'], ['things/pieces', 'things'],
  ['things/uses', 'things'], ['things/documents', 'things'], ['things/packing', 'things'], ['things/catalog', 'things'], ['things/homebox', 'things'],
  ['garden', 'garden'],
  ['media', 'media'],
  ['projects', 'projects'],
  ['calendar/events', 'calendar'],
  ['plans', 'plans'],
  ['routines', 'routines'], ['routine-day', 'routines'],
  ['jottings', 'jottings'],
];

/** What a change was: the part, and added, changed or deleted. Null for an address no webhook hears. */
export function changeOf(method: string, path: string, status: number): { area: HookArea; action: 'added' | 'changed' | 'deleted' } | null {
  if (method === 'GET' || method === 'HEAD' || status >= 400) return null;
  const area = areaOf(path);
  if (!area) return null;
  return { area, action: method === 'DELETE' ? 'deleted' : status === 201 ? 'added' : 'changed' };
}

/**
 * Which part an address is in (webhooks and API keys use the same parts), or null for one in no part: money, mail,
 * health, measures, guns, gifts, settings, sign-in, keys.
 */
export function areaOf(path: string): HookArea | null {
  const rest = path.replace(/^\/api\//, '');
  // A gift line on a holiday is a gift idea: in no part, wherever its address sits.
  if (/(^|\/)gifts(\/|$)/.test(rest)) return null;
  // A wish on someone's wishlist is a gift idea too.
  if (/(^|\/)wishlist(\/|$)/.test(rest)) return null;
  const found = AREA_PATHS.find(([start]) => rest === start || rest.startsWith(start + '/'));
  return found?.[1] ?? null;
}

/** The address starts in each part, for the API's own help. */
export const AREA_STARTS: { id: HookArea; starts: string[] }[] = HOOK_AREAS.map((a) => ({ id: a.id, starts: AREA_PATHS.filter(([, x]) => x === a.id).map(([s]) => '/api/' + s) }));

export const MAX_HOOKS = 20;
const MAX_FAILS = 20;
const KEEP_DELIVERIES = 20;

/** The sentence Settings shows before a webhook is made, and on each one. */
export const hookSends = (url?: string) => {
  let host = url ?? 'the web address you give';
  try { if (url) host = new URL(url).host; } catch { /* shown as typed */ }
  return `Sends to ${host}: which part of Life Is changed, whether something was added, changed or deleted, its number, and when. Never names, notes or amounts. The one exception is a reminder that a chore is due or food is low: it has the name, and the due day or amount left. Never money.`;
};

export type HookInput = { name?: string | null; url?: string; areas?: string[]; whole_house?: boolean; on?: boolean };
export type Hook = {
  id: number; name: string; url: string; secret: string; areas: HookArea[]; whole_house: boolean; on: boolean;
  last_at: string | null; last_status: string | null; fails: number; sends: string;
  deliveries: { at: string; event: string; ok: boolean; status: number | null; note: string | null }[];
};

type HookRow = { id: number; owner_id: number; name: string; url: string; secret: string; areas: string; whole_house: number; is_on: number; last_at: string | null; last_status: string | null; fails: number };

function checkedUrl(url: string): string {
  const u = url.trim();
  if (u.length > 500) throw new Problem(400, 'That web address is too long.');
  let parsed: URL;
  try { parsed = new URL(u); } catch { throw new Problem(400, 'Give a whole web address, starting with https:// or http://.'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Problem(400, 'Give a whole web address, starting with https:// or http://.');
  if (parsed.username || parsed.password) throw new Problem(400, "Leave the user name and password out of the address. Use the secret to check it's from Life Is.");
  return parsed.toString();
}

function checkedAreas(areas: string[]): HookArea[] {
  const picked = [...new Set(areas)];
  if (picked.length === 0) throw new Problem(400, 'Pick at least one part of Life Is.');
  if (!picked.every((a) => AREA_IDS.has(a))) throw new Problem(400, 'Pick parts from the list.');
  return HOOK_AREAS.map((a) => a.id).filter((a) => picked.includes(a));
}

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const newSecret = () => 'whsec_' + hex(crypto.getRandomValues(new Uint8Array(24)));

/** The signature a receiving tool checks: HMAC-SHA256 of the exact body, with the secret, as hex. */
export async function signBody(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
}

/** Sends one message to one webhook and notes how it went. Never throws: a webhook that fails never stops anything. */
async function deliver(db: Db, hook: HookRow, fetcher: Fetcher | undefined, payload: Record<string, unknown>, now: Date): Promise<boolean> {
  const body = JSON.stringify(payload);
  const event = String(payload.event);
  let ok = false;
  let status: number | null = null;
  let note: string | null = null;
  if (!fetcher) {
    note = "This Life Is can't reach other addresses.";
  } else {
    try {
      const answer = await fetcher(hook.url, {
        'Content-Type': 'application/json', 'User-Agent': 'LifeIs-Webhook/1',
        'X-LifeIs-Event': event, 'X-LifeIs-Delivery': String(payload.delivery), 'X-LifeIs-Signature': `sha256=${await signBody(hook.secret, body)}`,
      }, { method: 'POST', body, noRedirect: true });
      status = answer.status;
      ok = status >= 200 && status < 300;
      if (!ok) note = status >= 300 && status < 400 ? 'It answered with a redirect. Give the final address.' : `It answered ${status}.`;
    } catch (problem) {
      note = /timeout|abort/i.test(String(problem)) ? 'It did not answer in time.' : 'It could not be reached.';
    }
  }
  const at = now.toISOString();
  // The count is kept by the database itself, so two messages going out at once can't miscount it.
  if (ok) await db.run("UPDATE webhooks SET last_at = ?, last_status = 'Delivered', fails = 0 WHERE id = ?", [at, hook.id]);
  else {
    await db.run(
      `UPDATE webhooks SET last_at = ?, fails = fails + 1,
         last_status = CASE WHEN fails + 1 >= ? THEN ? ELSE ? END,
         is_on = CASE WHEN fails + 1 >= ? THEN 0 ELSE is_on END
       WHERE id = ?`,
      [at, MAX_FAILS, `Turned off after ${MAX_FAILS} failed tries in a row. ${note}`, note, MAX_FAILS, hook.id]);
  }
  await db.run('INSERT INTO webhook_deliveries (hook_id, at, event, status, ok, note) VALUES (?, ?, ?, ?, ?, ?)', [hook.id, at, event, status, ok ? 1 : 0, note]);
  await db.run('DELETE FROM webhook_deliveries WHERE hook_id = ? AND id NOT IN (SELECT id FROM webhook_deliveries WHERE hook_id = ? ORDER BY id DESC LIMIT ?)', [hook.id, hook.id, KEEP_DELIVERIES]);
  return ok;
}

const deliveryId = () => hex(crypto.getRandomValues(new Uint8Array(8)));

/**
 * After a change went through: sends it to every webhook that hears it. `by` is who made the change.
 * Waits for nothing it doesn't have to; call it without awaiting from a request.
 */
export async function announce(db: Db, fetcher: Fetcher | undefined, change: { by: number; method: string; path: string; status: number; id: number | null; now: Date }): Promise<number> {
  const what = changeOf(change.method, change.path, change.status);
  if (!what) return 0;
  const hooks = await db.all<HookRow>("SELECT h.* FROM webhooks h JOIN users u ON u.id = h.owner_id WHERE h.is_on = 1 AND u.kind = 'adult'");
  const hearing = hooks.filter((hook) => hook.areas.split(',').includes(what.area)
    && (hook.owner_id === change.by || SHARED.has(what.area) || (hook.whole_house === 1 && HOUSE.has(what.area))));
  // Each webhook gets its message side by side, so one that is slow to answer never holds up the others.
  const done = await Promise.all(hearing.map((hook) => deliver(db, hook, fetcher,
    { event: `${what.area}.${what.action}`, area: what.area, action: what.action, record_id: change.id, at: change.now.toISOString(), delivery: deliveryId() }, change.now)));
  return done.filter(Boolean).length;
}

/**
 * The time zone a person saved with their morning reminders (reminders.ts), if they set one. It is what a request with no
 * browser behind it (a voice key, an API key, a webhook reminder) uses to know what "today" is for them.
 */
export async function savedZone(db: Queries, person: number): Promise<string | null> {
  const row = await db.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'reminders'", [person]);
  try {
    const zone = (JSON.parse(row?.value ?? '{}') as { zone?: unknown }).zone;
    return zoneKnown(zone) ? zone : null;
  } catch { return null; }
}

/**
 * Reminders to webhooks, looked at every few minutes: "chores.due" once when a chore comes due, "chores.late" once when
 * it is past its day, and "pantry.low" once when a food is at or under its low mark (again only after it was back over
 * it). Each is sent as any change is, plus the name and when it is due (chores) or how much is left (food). Never money:
 * bills and renewals are left out.
 */
export async function remindHooks(db: Db, fetcher: Fetcher | undefined, now: Date): Promise<number> {
  const hooks = (await db.all<HookRow>("SELECT h.* FROM webhooks h JOIN users u ON u.id = h.owner_id WHERE h.is_on = 1 AND u.kind = 'adult'"))
    .filter((h) => h.areas.split(',').some((a) => a === 'chores' || a === 'pantry'));
  if (hooks.length === 0) return 0;
  const here = () => now;
  // "Today" is the day where the person is. Their own time zone is the one saved with their morning reminders (reminders.ts),
  // when they have set one; otherwise it is the day on this computer, which a Docker install sets with TZ (docker-compose.yml).
  const clocks = new Map<number, () => Date>();
  const clockOf = async (person: number): Promise<() => Date> => {
    if (!clocks.has(person)) {
      const zone = await savedZone(db, person);
      clocks.set(person, zone ? clockInZone(here, zone) : here);
    }
    return clocks.get(person)!;
  };
  const adults = (await db.all<{ id: number }>("SELECT id FROM users WHERE kind = 'adult'")).map((r) => r.id);
  type Late = { id: number; name: string; kind: string; due: { state: string; next_day: string | null } };
  const dueOf = new Map<number, Late[]>();
  // Bills and renewals are about money, so they are never told: only chores and other upkeep.
  const dueFor = async (person: number) => {
    if (!dueOf.has(person)) dueOf.set(person, (await upkeep(db, person, await clockOf(person)).list()).filter((j) => j.mine && j.kind !== 'bill' && j.kind !== 'renewal' && (j.due.state === 'due' || j.due.state === 'overdue')));
    return dueOf.get(person)!;
  };
  let sent = 0;
  for (const hook of hooks) {
    const areas = hook.areas.split(',');
    const today = todayOf(await clockOf(hook.owner_id));
    const wanted: { event: string; area: HookArea; id: number; mark: string; extra: Record<string, unknown> }[] = [];
    if (areas.includes('chores')) {
      for (const person of hook.whole_house === 1 ? adults : [hook.owner_id]) {
        for (const job of await dueFor(person)) {
          // Due today is "chores.due", past its day is "chores.late". Each is sent once for the day it was due.
          const late = job.due.state === 'overdue';
          wanted.push({ event: late ? 'chores.late' : 'chores.due', area: 'chores', id: job.id, mark: job.due.next_day ?? today, extra: { name: job.name, due_on: job.due.next_day } });
        }
      }
    }
    let lowNow: number[] = [];
    if (areas.includes('pantry')) {
      // The kitchen is shared, so the owner's pantry is the household's.
      const lowItems = (await kitchen(db, hook.owner_id, await clockOf(hook.owner_id)).listPantry()).items.filter((p) => p.low);
      lowNow = lowItems.map((p) => p.id);
      for (const p of lowItems) wanted.push({ event: 'pantry.low', area: 'pantry', id: p.id, mark: 'low', extra: { name: p.name, amount: p.quantity, unit: p.unit, low_at: p.low_at } });
      // Back over its mark: forgotten, so the next time it runs low is told again.
      const told = await db.all<{ record_id: number }>("SELECT record_id FROM webhook_reminders WHERE hook_id = ? AND what = 'pantry.low'", [hook.id]);
      for (const t of told) if (!lowNow.includes(t.record_id)) await db.run("DELETE FROM webhook_reminders WHERE hook_id = ? AND what = 'pantry.low' AND record_id = ?", [hook.id, t.record_id]);
    }
    for (const w of wanted) {
      const before = await db.get<{ mark: string }>('SELECT mark FROM webhook_reminders WHERE hook_id = ? AND what = ? AND record_id = ?', [hook.id, w.event, w.id]);
      if (before?.mark === w.mark) continue;
      const action = w.event.split('.')[1]!;
      // Kept as told only once it got there, so one that failed is tried again on the next run.
      if (!await deliver(db, hook, fetcher, { event: w.event, area: w.area, action, record_id: w.id, ...w.extra, at: now.toISOString(), delivery: deliveryId() }, now)) continue;
      await db.run('INSERT INTO webhook_reminders (hook_id, what, record_id, mark) VALUES (?, ?, ?, ?) ON CONFLICT(hook_id, what, record_id) DO UPDATE SET mark = excluded.mark', [hook.id, w.event, w.id, w.mark]);
      sent += 1;
    }
  }
  return sent;
}

/** One adult's webhooks: made, changed, tried and deleted by them alone. */
export function webhooks(db: Db, owner: number, clock: () => Date, fetcher?: Fetcher) {
  async function row(q: Queries, id: number): Promise<HookRow> {
    const found = await q.get<HookRow>('SELECT * FROM webhooks WHERE id = ? AND owner_id = ?', [id, owner]);
    if (!found) throw new Problem(404, "That webhook isn't here anymore.");
    return found;
  }
  async function shown(r: HookRow): Promise<Hook> {
    const deliveries = await db.all<{ at: string; event: string; ok: number; status: number | null; note: string | null }>(
      'SELECT at, event, ok, status, note FROM webhook_deliveries WHERE hook_id = ? ORDER BY id DESC LIMIT ?', [r.id, KEEP_DELIVERIES]);
    return {
      id: r.id, name: r.name, url: r.url, secret: r.secret, areas: r.areas.split(',') as HookArea[], whole_house: r.whole_house === 1, on: r.is_on === 1,
      last_at: r.last_at, last_status: r.last_status, fails: r.fails, sends: hookSends(r.url),
      deliveries: deliveries.map((d) => ({ ...d, ok: d.ok === 1 })),
    };
  }
  async function inCharge(): Promise<boolean> {
    const me = await db.get<{ in_charge: number; is_admin: number }>('SELECT in_charge, is_admin FROM users WHERE id = ?', [owner]);
    return Boolean(me?.in_charge || me?.is_admin);
  }
  return {
    async list(): Promise<{ hooks: Hook[]; areas: typeof HOOK_AREAS; may_whole_house: boolean; sends: string }> {
      const rows = await db.all<HookRow>('SELECT * FROM webhooks WHERE owner_id = ? ORDER BY id', [owner]);
      return { hooks: await Promise.all(rows.map(shown)), areas: HOOK_AREAS, may_whole_house: await inCharge(), sends: hookSends() };
    },
    async make(input: HookInput): Promise<Hook> {
      if ((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM webhooks WHERE owner_id = ?', [owner]))!.n >= MAX_HOOKS) throw new Problem(400, `You have ${MAX_HOOKS} webhooks, the most there can be. Delete one first.`);
      const url = checkedUrl(input.url ?? '');
      const areas = checkedAreas(input.areas ?? []);
      const whole = Boolean(input.whole_house);
      if (whole && !(await inCharge())) throw new Problem(403, 'Only the person in charge can make a webhook for the whole house.');
      const name = (input.name ?? '').trim().slice(0, 80) || new URL(url).host;
      const made = await db.run('INSERT INTO webhooks (owner_id, name, url, secret, areas, whole_house, is_on, fails, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)',
        [owner, name, url, newSecret(), areas.join(','), whole ? 1 : 0, clock().toISOString()]);
      return shown(await row(db, made.lastId));
    },
    async change(id: number, input: HookInput): Promise<Hook> {
      const was = await row(db, id);
      const url = input.url === undefined ? was.url : checkedUrl(input.url);
      const areas = input.areas === undefined ? was.areas : checkedAreas(input.areas).join(',');
      const whole = input.whole_house === undefined ? was.whole_house === 1 : Boolean(input.whole_house);
      if (whole && was.whole_house !== 1 && !(await inCharge())) throw new Problem(403, 'Only the person in charge can make a webhook for the whole house.');
      const name = input.name === undefined ? was.name : ((input.name ?? '').trim().slice(0, 80) || new URL(url).host);
      // Turning one back on starts its count of failed tries again.
      const on = input.on === undefined ? was.is_on === 1 : input.on;
      await db.run('UPDATE webhooks SET name = ?, url = ?, areas = ?, whole_house = ?, is_on = ?, fails = CASE WHEN ? AND is_on = 0 THEN 0 ELSE fails END WHERE id = ?',
        [name, url, areas, whole ? 1 : 0, on ? 1 : 0, on ? 1 : 0, id]);
      return shown(await row(db, id));
    },
    /** A new secret: the old one stops working at once. */
    async newSecret(id: number): Promise<Hook> {
      await row(db, id);
      await db.run('UPDATE webhooks SET secret = ? WHERE id = ?', [newSecret(), id]);
      return shown(await row(db, id));
    },
    async remove(id: number): Promise<void> {
      await row(db, id);
      await db.run('DELETE FROM webhooks WHERE id = ?', [id]);
    },
    /** Sends a test message now, and says how it went. */
    async test(id: number): Promise<Hook> {
      const r = await row(db, id);
      const now = clock();
      await deliver(db, r, fetcher, { event: 'test', area: null, action: null, record_id: null, at: now.toISOString(), delivery: deliveryId() }, now);
      return shown(await row(db, id));
    },
  };
}
