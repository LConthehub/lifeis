/**
 * Kinds of sign-in: Adult, Kid, Helper and Family screen.
 *
 * Every sign-in made before this is an Adult. An adult can make a Kid sign-in, tied to a child who is already in the
 * household (a shared `household_members` row). A person in charge can make a Helper sign-in. Either may have an end
 * date: the day after it, the sign-in no longer works. A person in charge can also make a Family screen sign-in, for a
 * shared screen in the house (familyScreen.ts): it stays signed in while the screen is on, and reaches only that screen. Nobody changes the kind of a sign-in, their own or anyone's:
 * a sign-in is made as one kind and stays that kind.
 *
 * What each kind may reach is decided in one place on the server (server/src/kinds.ts). This file keeps who is what,
 * the end date, and the parts an adult has shared with a helper.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { NAME_SETTING, shown } from './displayName.ts';
import { familySettings, saveFamilySettings, type FamilyScreenSettings } from './familySettings.ts';
import { isInCharge } from './household.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayOrNull, stamp, todayOf, zoneKnown, zoneNow, type Clock } from './small.ts';
import { leaveTurns } from './turnKeys.ts';

/** The outside services a kid can have, and the setting each look-up reads (see lookups.ts). */
const LOOKUP_SWITCH: Record<string, string> = { books: 'lookup_books', groceries: 'lookup_groceries', titles: 'lookup_titles' };

export type SignInKind = 'adult' | 'kid' | 'helper' | 'family';

export type SignIn = {
  id: number; username: string; name: string; kind: Exclude<SignInKind, 'adult'>;
  /** The child a kid sign-in is for. */
  child_id: number | null; child: string | null;
  /** The last day the sign-in works, or null for no end. */
  ends_on: string | null; ended: boolean;
  /** For a helper: the parts an adult shared with them. */
  parts: string[];
  /** For a helper: the chores and routines an adult gave them, and whether each part still shows everything (older helpers, until something is given). */
  gives: { chores: number[]; lists: number[]; sees_all_chores: boolean; sees_all_lists: boolean };
  /** For a kid: the outside services an adult turned on for them (everything else that reaches outside is off). */
  outside: string[];
  /** For a family screen: the places it never names, and whether it shows the weather. */
  screen: FamilyScreenSettings | null;
  made_by: string | null;
};

/** The day after `ends_on` is the first day it no longer works. */
export const hasEnded = (endsOn: string | null | undefined, today: string): boolean => Boolean(endsOn) && today > endsOn!;

/**
 * The day, for the question "has this sign-in's last day passed?". The server's own clock decides the moment, and
 * the day is the one in the time zone saved in the reminder settings of the adult who made the sign-in, so a last
 * day lasts through the end of that day where the household is. Nothing a page or a helper sends is used, and
 * neither are the kid's or helper's own settings.
 *
 * The zone is believed only while the maker still exists, is still an adult whose own access hasn't ended, and
 * the zone is one this computer knows. Anything else, or any trouble reading it, gives the UTC day, as before.
 * A sign-in with no last day (and an adult) is never looked up: it returns the UTC day without a query.
 */
export async function signInDay(db: Queries, user: number, endsOn: string | null | undefined, now: Date): Promise<string> {
  const utc = now.toISOString().slice(0, 10);
  if (!endsOn) return utc;
  try {
    const maker = await db.get<{ ends_on: string | null; value: string | null }>(
      `SELECT a.ends_on, s.value FROM users u JOIN users a ON a.id = u.made_by AND a.kind = 'adult'
       LEFT JOIN user_settings s ON s.user_id = a.id AND s.key = 'reminders' WHERE u.id = ? AND u.kind != 'adult'`, [user]);
    if (!maker?.value || hasEnded(maker.ends_on, utc)) return utc;
    const zone: unknown = (JSON.parse(maker.value) as { zone?: unknown } | null)?.zone;
    return zoneKnown(zone) ? zoneNow(now, zone).day : utc;
  } catch { return utc; }
}

type Row = { id: number; kind: SignInKind; member_id: number | null; ends_on: string | null };

export async function kindOf(db: Queries, user: number): Promise<Row | undefined> {
  return db.get<Row>('SELECT id, kind, member_id, ends_on FROM users WHERE id = ?', [user]);
}

export type NewSignIn = {
  kind: Exclude<SignInKind, 'adult'>;
  username: string;
  /** The password, already scrambled by the server. */
  hash: string;
  /** The name shown. A kid's is the child's. */
  name?: string | null;
  /** For a kid: the child (a shared household member). */
  child?: number | null;
  ends_on?: string | null;
};

export function signins(db: Db, viewer: number, clock: Clock) {
  const now = () => stamp(clock());

  /** The viewer must be an adult sign-in that still works: a kid or a helper never makes or changes sign-ins. */
  async function mustBeAdult(q: Queries): Promise<void> {
    const me = await kindOf(q, viewer);
    if (!me || me.kind !== 'adult') throw new Problem(403, 'Only an adult can do that.');
  }

  /** Who may make or change this kind: any adult for a kid, a person in charge for a helper. */
  async function mayHandle(q: Queries, kind: SignInKind): Promise<void> {
    await mustBeAdult(q);
    if (kind === 'helper' || kind === 'family') {
      const what = kind === 'helper' ? 'a helper sign-in' : 'a family screen';
      if (!(await isInCharge(q, viewer)) && await q.get('SELECT 1 AS one FROM users WHERE in_charge = 1')) throw new Problem(403, `Only a person in charge can make or change ${what}. Ask one of them.`);
    } else if (kind === 'adult') throw new Problem(403, "A sign-in's kind can't be changed. Make a new sign-in instead.");
  }

  async function parts(helper: number, q: Queries = db): Promise<string[]> {
    return (await q.all<{ part: string }>('SELECT part FROM helper_shares WHERE helper_id = ? ORDER BY part', [helper])).map((r) => r.part);
  }

  async function givesOf(helper: number, q: Queries = db): Promise<SignIn['gives']> {
    const rows = await q.all<{ chore_id: number | null; routine_id: number | null }>('SELECT chore_id, routine_id FROM helper_gives WHERE helper_id = ? ORDER BY id', [helper]);
    const all = await q.all<{ part: string; scoped: number }>("SELECT part, scoped FROM helper_shares WHERE helper_id = ? AND part IN (?, ?)", [helper, CHORES_PART, LISTS_PART]);
    const open = (part: string) => all.some((r) => r.part === part && r.scoped === 0);
    return { chores: rows.flatMap((r) => (r.chore_id === null ? [] : [r.chore_id])), lists: rows.flatMap((r) => (r.routine_id === null ? [] : [r.routine_id])),
      sees_all_chores: open(CHORES_PART), sees_all_lists: open(LISTS_PART) };
  }

  return {
    /** The kid and helper sign-ins, with who each is for, when each ends and what a helper was shared. */
    async list(): Promise<SignIn[]> {
      const rows = await db.all<{ id: number; username: string; name: string; kind: SignInKind; member_id: number | null; child: string | null; ends_on: string | null; made_by: string | null }>(
        `SELECT u.id, u.username, ${shown('u')} AS name, u.kind, u.member_id, m.name AS child, u.ends_on, ${shown('b')} AS made_by
         FROM users u LEFT JOIN household_members m ON m.id = u.member_id LEFT JOIN users b ON b.id = u.made_by WHERE u.kind != 'adult' ORDER BY u.id`);
      const out: SignIn[] = [];
      for (const r of rows) {
        out.push({ id: r.id, username: r.username, name: r.name, kind: r.kind as SignIn['kind'], child_id: r.member_id, child: r.child, ends_on: r.ends_on,
          ended: hasEnded(r.ends_on, await signInDay(db, r.id, r.ends_on, clock())), parts: r.kind === 'helper' ? await parts(r.id) : [], gives: r.kind === 'helper' ? await givesOf(r.id) : { chores: [], lists: [], sees_all_chores: false, sees_all_lists: false }, outside: r.kind === 'kid' ? await servicesFor(db, r.id) : [], screen: r.kind === 'family' ? await familySettings(db, r.id) : null, made_by: r.made_by });
      }
      return out;
    },

    /** Makes a kid, helper or family screen sign-in. The kind is set here and never changed afterward. */
    async add(input: NewSignIn): Promise<number> {
      return atomic(db, async (tx) => {
        await mayHandle(tx, input.kind);
        const username = input.username;
        if (await tx.get('SELECT 1 AS taken FROM users WHERE username = ?', [username])) throw new Problem(409, 'That username is taken');
        let childId: number | null = null;
        let shownName = clean(input.name ?? null, 40);
        if (input.kind === 'kid') {
          if (input.child === null || input.child === undefined) throw new Problem(400, 'Say which child this sign-in is for.');
          const child = await tx.get<{ id: number; name: string }>(
            'SELECT id, name FROM household_members WHERE id = ? AND shared = 1 AND id NOT IN (SELECT member_id FROM care_people)', [input.child]);
          if (!child) throw new Problem(404, "That child isn't in the household.");
          if (await tx.get('SELECT 1 AS one FROM users WHERE member_id = ?', [child.id])) throw new Problem(409, `${child.name} already has a sign-in.`);
          childId = child.id;
          shownName = child.name;
        } else if (input.child !== null && input.child !== undefined) throw new Problem(400, `A ${input.kind === 'family' ? 'family screen' : 'helper'} is not tied to a child.`);
        if (!shownName && input.kind === 'helper') throw new Problem(400, "Say the helper's name.");
        if (!shownName && input.kind === 'family') shownName = 'Family screen';
        const endsOn = dayOrNull(input.ends_on ?? null);
        const made = await tx.run(
          'INSERT INTO users (username, password_hash, is_admin, in_charge, kind, member_id, ends_on, made_by, created_at) VALUES (?, ?, 0, 0, ?, ?, ?, ?, ?)',
          [username, input.hash, input.kind, childId, endsOn, viewer, now()]);
        if (shownName) await tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [made.lastId, NAME_SETTING, shownName]);
        // A family screen stays on in the family room: it is never signed out for sitting unused (it can't change this itself).
        if (input.kind === 'family') await tx.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'idle_minutes', '0')", [made.lastId]);
        return made.lastId;
      });
    },

    /**
     * Sets the last day a kid or helper sign-in works, or clears it. Setting a day that has passed ends it now, and
     * signs it out. An adult's sign-in has no end, and nobody changes their own.
     */
    async setEnd(id: number, endsOn: string | null): Promise<void> {
      await atomic(db, async (tx) => {
        const target = await kindOf(tx, id);
        if (!target || target.kind === 'adult') throw new Problem(404, "That isn't a kid or helper sign-in.");
        if (id === viewer) throw new Problem(403, "You can't change your own sign-in.");
        await mayHandle(tx, target.kind);
        const day = dayOrNull(endsOn);
        // A day already over, for the adult choosing it or by the clock every sign-in is checked against, ends it now. When only the
        // first is so (they are away from their saved zone), the day kept is the last one that clock says is over. Otherwise
        // the person could sign straight back in.
        const here = clock.today?.() ?? now().slice(0, 10);
        const checked = await signInDay(tx, id, day, clock());
        const over = hasEnded(day, checked) || hasEnded(day, here);
        await tx.run('UPDATE users SET ends_on = ? WHERE id = ?', [over && !hasEnded(day, checked) ? addDays(checked, -1) : day, id]);
        if (over) {
          await leaveTurns(tx, `u${id}`, todayOf(clock));
          await tx.run('DELETE FROM sessions WHERE user_id = ?', [id]);
        }
      });
    },

    /**
     * The outside services an adult turns on for a kid: replaces what was on. Off to begin with. The caller checks the
     * names. Any adult may, since any adult may make a kid sign-in.
     */
    async setOutside(kid: number, wanted: string[]): Promise<string[]> {
      await atomic(db, async (tx) => {
        const target = await kindOf(tx, kid);
        if (!target || target.kind !== 'kid') throw new Problem(404, "That isn't a kid sign-in.");
        await mustBeAdult(tx);
        const keep = [...new Set(wanted)];
        for (const had of await servicesFor(tx, kid)) if (!keep.includes(had)) await tx.run('DELETE FROM kid_services WHERE kid_id = ? AND service = ?', [kid, had]);
        for (const service of keep) await tx.run('INSERT OR IGNORE INTO kid_services (kid_id, service, set_by, created_at) VALUES (?, ?, ?, ?)', [kid, service, viewer, now()]);
        // The look-ups read the kid's own switch (as for anyone), so it follows the adult's: on only while the adult's is.
        for (const [service, key] of Object.entries(LOOKUP_SWITCH)) {
          if (keep.includes(service)) await tx.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, '1') ON CONFLICT(user_id, key) DO UPDATE SET value = '1'", [kid, key]);
          else await tx.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [kid, key]);
        }
      });
      return servicesFor(db, kid);
    },

    /** A family screen's settings: the places it never names, and whether it shows the weather. A person in charge changes them. */
    async setScreen(screen: number, next: Partial<FamilyScreenSettings>): Promise<FamilyScreenSettings> {
      await atomic(db, async (tx) => {
        const target = await kindOf(tx, screen);
        if (!target || target.kind !== 'family') throw new Problem(404, "That isn't a family screen sign-in.");
        await mayHandle(tx, 'family');
        const was = await familySettings(tx, screen);
        if (next.hidden_places !== undefined) {
          const mine = new Set((await tx.all<{ id: number }>('SELECT id FROM places WHERE owner_id = (SELECT made_by FROM users WHERE id = ?)', [screen])).map((p) => p.id));
          if (next.hidden_places.some((id) => !mine.has(id))) throw new Problem(400, "That place isn't one of the screen's.");
        }
        await saveFamilySettings(tx, screen, { hidden_places: next.hidden_places ?? was.hidden_places, weather: next.weather ?? was.weather });
      });
      return familySettings(db, screen);
    },

    /** The parts an adult shares with this helper: replaces what was shared. Parts are checked by the caller. */
    async shareParts(helper: number, wanted: string[]): Promise<string[]> {
      await atomic(db, async (tx) => {
        const target = await kindOf(tx, helper);
        if (!target || target.kind !== 'helper') throw new Problem(404, "That isn't a helper sign-in.");
        await mustBeAdult(tx);
        const keep = [...new Set(wanted)];
        for (const had of await parts(helper, tx)) if (!keep.includes(had)) await tx.run('DELETE FROM helper_shares WHERE helper_id = ? AND part = ?', [helper, had]);
        // Taking a part away takes what was given in it too, so sharing it again starts empty.
        if (!keep.includes(CHORES_PART)) await tx.run('DELETE FROM helper_gives WHERE helper_id = ? AND chore_id IS NOT NULL', [helper]);
        if (!keep.includes(LISTS_PART)) await tx.run('DELETE FROM helper_gives WHERE helper_id = ? AND routine_id IS NOT NULL', [helper]);
        // A part shared from now on shows only what is given in it (the chores and routines); until something is given it shows nothing.
        for (const part of keep) await tx.run('INSERT OR IGNORE INTO helper_shares (helper_id, part, shared_by, created_at, scoped) VALUES (?, ?, ?, ?, 1)', [helper, part, viewer, now()]);
      });
      return parts(helper);
    },

    /**
     * The chores and routines an adult gives this helper: replaces what was given, for each kind that is named. A helper that had
     * the part before sees all of it until this is first used for that kind; from then on only what is given. Ids that are not a
     * chore, or not a routine a helper may see (for a child or a pet), are refused.
     */
    async giveTo(helper: number, wanted: { chores?: number[]; lists?: number[] }): Promise<SignIn['gives']> {
      await atomic(db, async (tx) => {
        const target = await kindOf(tx, helper);
        if (!target || target.kind !== 'helper') throw new Problem(404, "That isn't a helper sign-in.");
        await mustBeAdult(tx);
        const shared = await parts(helper, tx);
        const kinds: ['chore_id' | 'routine_id', number[] | undefined, string[]][] = [['chore_id', wanted.chores, [CHORES_PART]], ['routine_id', wanted.lists, [LISTS_PART, 'routine-day']]];
        for (const [column, ids, partNames] of kinds) {
          if (ids === undefined) continue;
          const keep = [...new Set(ids)];
          // Only what is in a part shared with this helper can be given.
          if (keep.length > 0 && !partNames.some((part) => shared.includes(part))) throw new Problem(400, column === 'chore_id' ? 'Share the chores with them first.' : 'Share the routines with them first.');
          const choices = new Set((await choicesFor(tx))[column === 'chore_id' ? 'chores' : 'lists'].map((c) => c.id));
          if (keep.some((id) => !choices.has(id))) throw new Problem(404, column === 'chore_id' ? "One of those isn't a chore." : "One of those isn't a list a helper can be given.");
          await tx.run(`DELETE FROM helper_gives WHERE helper_id = ? AND ${column} IS NOT NULL`, [helper]);
          for (const id of keep) await tx.run(`INSERT INTO helper_gives (helper_id, ${column}, given_by, created_at) VALUES (?, ?, ?, ?)`, [helper, id, viewer, now()]);
          for (const part of partNames) await tx.run('UPDATE helper_shares SET scoped = 1 WHERE helper_id = ? AND part = ?', [helper, part]);
        }
      });
      return givesOf(helper);
    },
  };
}

/** The helper parts whose contents are given one by one: the chore list, and the routines (called lists here). */
export const CHORES_PART = 'things/upkeep';
export const LISTS_PART = 'routines';

/** What an adult may give a helper: every chore, and every routine for a child or a pet (the only ones a helper can ever see). */
export async function choicesFor(db: Queries): Promise<{ chores: { id: number; name: string }[]; lists: { id: number; name: string; who: string }[] }> {
  const chores = await db.all<{ id: number; name: string }>("SELECT id, name FROM upkeep_jobs WHERE kind = 'chore' ORDER BY name COLLATE NOCASE, id");
  const lists = await db.all<{ id: number; name: string; who: string }>(
    `SELECT r.id, r.name, COALESCE(pt.name, hm.name, '') AS who FROM routines r LEFT JOIN pets pt ON pt.id = r.for_pet LEFT JOIN household_members hm ON hm.id = r.for_member
     WHERE r.for_pet IS NOT NULL OR r.for_member IN (SELECT id FROM household_members WHERE shared = 1 AND id NOT IN (SELECT member_id FROM care_people))
     ORDER BY r.name COLLATE NOCASE, r.id`);
  return { chores, lists };
}

/** The outside services an adult turned on for this kid. */
export async function servicesFor(db: Queries, kid: number): Promise<string[]> {
  return (await db.all<{ service: string }>('SELECT service FROM kid_services WHERE kid_id = ? ORDER BY service', [kid])).map((r) => r.service);
}

/**
 * The adult whose kitchen and lists a kid or helper reads: the one who made the sign-in, or (if that adult is gone) the
 * first adult. What a kid adds to the grocery list goes in as this adult's, so every adult sees it.
 */
export async function householdAdult(db: Queries, user: number): Promise<number> {
  const made = await db.get<{ id: number }>("SELECT a.id FROM users u JOIN users a ON a.id = u.made_by AND a.kind = 'adult' WHERE u.id = ?", [user]);
  if (made) return made.id;
  return (await db.get<{ id: number }>("SELECT id FROM users WHERE kind = 'adult' ORDER BY id LIMIT 1"))?.id ?? user;
}

/** What a helper was shared, and who shared it (their name), for the helper's own start page. */
export async function sharedBy(db: Queries, helper: number): Promise<{ part: string; by: string | null }[]> {
  return db.all<{ part: string; by: string | null }>(
    `SELECT h.part, ${shown('u')} AS by FROM helper_shares h LEFT JOIN users u ON u.id = h.shared_by WHERE h.helper_id = ? ORDER BY h.part`, [helper]);
}

/** What the server asks on every request from a helper: the parts an adult shared with them. */
export async function sharedWith(db: Db, helper: number): Promise<string[]> {
  return (await db.all<{ part: string }>('SELECT part FROM helper_shares WHERE helper_id = ?', [helper])).map((r) => r.part);
}

/** Whether a kid's sign-in is tied to this child (the child's removal is refused while it is). */
export async function childHasSignIn(db: Db, member: number): Promise<boolean> {
  return Boolean(await db.get('SELECT 1 AS one FROM users WHERE member_id = ?', [member]));
}
