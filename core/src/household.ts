/**
 * Household people: the adults who sign in to this Life Is, and the children and pets they share.
 *
 * Children (people with no sign-in, `household_members`) and pets belong to the whole household, not to one sign-in:
 * their rows have `shared = 1`, and any adult sees them, adds them, renames them and uses them. Only a person in
 * charge (`users.in_charge`) removes one. There can be more than one person in charge, never none: the last one
 * cannot step down. A person cared for (care.ts) is not shared: they stay private to whoever added them.
 *
 * The kitchen and the calendar are household-wide too (see `reachOf` below). Everything else (things, lists, projects,
 * medicines, money and so on) still belongs to the sign-in that made it.
 *
 * If two adults each already had their own copy of the same child or pet, `joinOffers` finds them, and `join` puts
 * them into one (the older one is kept) and moves everything that pointed at the other over to it. Never silently:
 * the page asks first, and "Keep apart" is remembered.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { shown } from './displayName.ts';
import { Problem } from './problem.ts';
import { labelKey } from './small.ts';
import { turnKeys } from './turnKeys.ts';

/** Part of a WHERE clause: this member or pet is the viewer's own, or belongs to the whole household. Give it the viewer. */
export const SEEN = '(owner_id = ? OR shared = 1)';

/**
 * The kitchen and the calendar are household-wide: every adult sees and changes the same grocery list, pantry, meals,
 * recipes, stores, prices, coupons, calendar events, yearly dates, plans, holidays and traditions. Each row still
 * records the sign-in that added it (`owner_id`); nothing is moved or merged. An event or plan marked `just_me` is seen
 * only by the sign-in that made it. A kid or a helper reads what the adults share (their own rows too, and never an
 * adult's just-me ones): what they may do with it is decided by server/src/kinds.ts. A phone app with one person sees
 * only their own.
 *
 * `reachOf` says whose rows a sign-in sees. `within` and `seenWhere` turn that into part of a WHERE clause. `sharing`
 * wraps a part (kitchen, calendar, plans...) so each call first looks up who is in reach and hands it to the part.
 */
export async function reachOf(q: Queries, user: number): Promise<number[]> {
  const me = await q.get<{ kind: string; made_by: number | null }>('SELECT kind, made_by FROM users WHERE id = ?', [user]);
  // A kid or helper sign-in an adult made (signins.ts always records who) reads what the adults share. One that no adult made reads only its own.
  if (!me || (me.kind !== 'adult' && me.made_by === null)) return [user];
  const others = await q.all<{ id: number }>("SELECT id FROM users WHERE kind = 'adult' AND id != ? ORDER BY id", [user]);
  return [user, ...others.map((r) => r.id)];
}

const whole = (ids: number[]): string => ids.map((id) => { if (!Number.isInteger(id)) throw new Error('A sign-in number is a whole number'); return id; }).join(', ');

/** Part of a WHERE clause: the column belongs to someone in reach. */
export const within = (column: string, ids: number[]): string => `${column} IN (${whole(ids)})`;

/** Part of a WHERE clause for events and plans: the viewer's own, or an adult's that is not marked just for them. */
export const seenWhere = (column: string, justMe: string, viewer: number, ids: number[]): string =>
  `(${column} = ${whole([viewer])} OR (${justMe} = 0 AND ${within(column, ids)}))`;

/**
 * Wraps a part's public methods: before each call, `reach` is set to the sign-ins in reach. A member that is not
 * a function, or is named in `plain` (it answers at once, with nothing to look up), is passed through as it is. The
 * part's other methods must all return a promise.
 */
export function sharing<T extends object>(q: Queries, user: number, reach: (ids: number[]) => void, part: T, plain: string[] = []): T {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(part)) {
    out[name] = typeof value === 'function' && !plain.includes(name)
      ? async (...args: unknown[]) => { reach(await reachOf(q, user)); return (value as (...a: unknown[]) => unknown).apply(out, args); }
      : value;
  }
  return out as T;
}

export type Adult = { id: number; name: string; in_charge: boolean; you: boolean; is_admin: boolean; turned_off: boolean };
export type Kind = 'person' | 'pet';
export type Person = { id: number; name: string; kind: Kind; species: string | null; added_by: string; can_remove: boolean };
export type JoinOffer = {
  /** Both copies: the one that is kept, then the one that goes. */
  keep: number; drop: number; kind: Kind; name: string;
  /** The other adult, who has the other copy. */
  other: string; sentence: string;
};

const APART = 'household_join_apart';

export async function isInCharge(q: Queries, user: number): Promise<boolean> {
  return Boolean(await q.get('SELECT 1 AS one FROM users WHERE id = ? AND in_charge = 1', [user]));
}

/** Stops anyone who is not a person in charge. Used before a child or pet is removed. */
export async function mustBeInCharge(q: Queries, user: number): Promise<void> {
  // A copy with nobody marked in charge (made before this existed) is not locked: it can't be asked of anyone.
  if (!(await isInCharge(q, user)) && await q.get('SELECT 1 AS one FROM users WHERE in_charge = 1')) throw new Problem(403, 'Only a person in charge can remove someone from the household. Ask one of them.');
}

export function household(db: Db, viewer: number) {
  async function adults(q: Queries = db): Promise<Adult[]> {
    const rows = await q.all<{ id: number; name: string; in_charge: number; is_admin: number; turned_off_at: string | null }>(
      `SELECT u.id, ${shown('u')} AS name, u.in_charge, u.is_admin, u.turned_off_at FROM users u WHERE u.kind = 'adult' ORDER BY u.id`);
    return rows.map((r) => ({ id: r.id, name: r.name, in_charge: r.in_charge === 1, you: r.id === viewer, is_admin: r.is_admin === 1, turned_off: Boolean(r.turned_off_at) }));
  }

  async function apart(): Promise<Set<string>> {
    const row = await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [viewer, APART]);
    try { return new Set((JSON.parse(row?.value ?? '[]') as unknown[]).filter((x): x is string => typeof x === 'string')); } catch { return new Set(); }
  }

  type Copy = { id: number; owner_id: number; name: string; species: string | null; adder: string };

  async function copies(kind: Kind): Promise<Copy[]> {
    return kind === 'person'
      ? db.all<Copy>(`SELECT m.id, m.owner_id, m.name, NULL AS species, ${shown('u')} AS adder FROM household_members m JOIN users u ON u.id = m.owner_id
          WHERE m.shared = 1 AND m.id NOT IN (SELECT member_id FROM care_people) ORDER BY m.id`)
      : db.all<Copy>(`SELECT p.id, p.owner_id, p.name, p.species, ${shown('u')} AS adder FROM pets p JOIN users u ON u.id = p.owner_id WHERE p.shared = 1 ORDER BY p.id`);
  }

  return {
    /** Everyone who signs in, and who is in charge. */
    adults,

    /** The children and pets everyone shares, with who added them and whether this adult may remove them. */
    async people(): Promise<Person[]> {
      const mayRemove = await isInCharge(db, viewer);
      const out: Person[] = [];
      for (const kind of ['person', 'pet'] as const) {
        for (const c of await copies(kind)) {
          out.push({ id: c.id, name: c.name, kind, species: c.species, added_by: c.adder, can_remove: mayRemove });
        }
      }
      return out.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    },

    /** Makes an adult a person in charge, or not. A person in charge does it for others; anyone may step down themselves. */
    async setInCharge(user: number, inCharge: boolean): Promise<Adult[]> {
      await atomic(db, async (tx) => {
        const target = await tx.get<{ in_charge: number }>("SELECT in_charge FROM users WHERE id = ? AND kind = 'adult'", [user]);
        if (!target) throw new Problem(404, "That person isn't here");
        if (!inCharge && user === viewer) {
          if (target.in_charge !== 1) return;
          if (((await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE in_charge = 1 AND id != ?', [viewer]))?.n ?? 0) === 0) {
            throw new Problem(409, "You are the only person in charge, so you can't step down. Make someone else a person in charge first.");
          }
        } else {
          await mustBeInCharge(tx, viewer);
          if (!inCharge && target.in_charge === 1 &&
            ((await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE in_charge = 1 AND id != ?', [user]))?.n ?? 0) === 0) {
            throw new Problem(409, "There has to be one person in charge, so that can't be undone. Make someone else a person in charge first.");
          }
        }
        await tx.run('UPDATE users SET in_charge = ? WHERE id = ?', [inCharge ? 1 : 0, user]);
      });
      return adults();
    },

    /**
     * Copies of the same child or pet (the same name, and the same kind) that two adults each added, where one of
     * them is the viewer's. Pets of two different kinds of animal are not the same pet. A pair the viewer chose to
     * keep apart is left out.
     */
    async joinOffers(): Promise<JoinOffer[]> {
      const skipped = await apart();
      const offers: JoinOffer[] = [];
      for (const kind of ['person', 'pet'] as const) {
        const all = await copies(kind);
        for (const mine of all.filter((c) => c.owner_id === viewer)) {
          for (const theirs of all.filter((c) => c.owner_id !== viewer && labelKey(c.name) === labelKey(mine.name))) {
            if (kind === 'pet' && mine.species && theirs.species && mine.species !== theirs.species) continue;
            const keep = Math.min(mine.id, theirs.id);
            const drop = Math.max(mine.id, theirs.id);
            if (skipped.has(`${kind}:${keep}:${drop}`)) continue;
            if (offers.some((o) => o.kind === kind && o.keep === keep && o.drop === drop)) continue;
            const kept = mine.id === keep ? mine : theirs; // the older copy's spelling is the one that stays
            offers.push({ keep, drop, kind, name: kept.name, other: theirs.adder, sentence: `You and ${theirs.adder} both have ${kept.name}. Join them into one?` });
          }
        }
      }
      return offers;
    },

    /** Keeps two copies apart: the offer is not made again. */
    async keepApart(kind: Kind, keep: number, drop: number): Promise<void> {
      const set = await apart();
      set.add(`${kind}:${Math.min(keep, drop)}:${Math.max(keep, drop)}`);
      await db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [viewer, APART, JSON.stringify([...set])]);
    },

    /**
     * Joins two copies into the older one: everything that pointed at the other copy now points at the kept one, and
     * what the kept one lacks (a pet's breed, vet and so on) is filled in from the other. Only a pair that is offered
     * to the viewer can be joined.
     */
    async join(kind: Kind, keep: number, drop: number): Promise<void> {
      const offered = (await this.joinOffers()).find((o) => o.kind === kind && o.keep === keep && o.drop === drop);
      if (!offered) throw new Problem(404, 'Those two are not offered to join anymore.');
      await atomic(db, async (tx) => {
        if (kind === 'person') {
          for (const sql of [
            'UPDATE upkeep_jobs SET assigned_member = ? WHERE assigned_member = ?',
            'UPDATE upkeep_done SET done_member = ? WHERE done_member = ?',
            'UPDATE medicines SET for_member = ? WHERE for_member = ?',
            'UPDATE routines SET for_member = ? WHERE for_member = ?',
            'UPDATE holiday_people SET member_id = ? WHERE member_id = ?',
            'UPDATE holiday_gifts SET for_member = ? WHERE for_member = ?',
            'UPDATE wishlist_items SET for_member = ? WHERE for_member = ?',
            'UPDATE media_copies SET lent_member = ? WHERE lent_member = ?',
            'UPDATE media_turns SET member_id = ? WHERE member_id = ?',
            'UPDATE users SET member_id = ? WHERE member_id = ?',
          ]) await tx.run(sql, [keep, drop]);
          // The people a chore takes turns between are kept as a list of keys ("m3"), each once.
          for (const j of await tx.all<{ id: number; turns: string }>('SELECT id, turns FROM upkeep_jobs WHERE turns IS NOT NULL')) {
            const keys = turnKeys(j.turns);
            if (!keys.includes(`m${drop}`)) continue;
            const joined = [...new Set(keys.map((k) => (k === `m${drop}` ? `m${keep}` : k)))];
            await tx.run('UPDATE upkeep_jobs SET turns = ? WHERE id = ?', [joined.length >= 2 ? JSON.stringify(joined) : null, j.id]);
          }
          await tx.run('UPDATE upkeep_done SET turn_of = ? WHERE turn_of = ?', [`m${keep}`, `m${drop}`]);
          // What each adult has marked as paid is kept by the child's number, in that adult's settings.
          for (const s of await tx.all<{ user_id: number; value: string | null }>("SELECT user_id, value FROM user_settings WHERE key = 'allowance_paid'")) {
            try {
              const paid = JSON.parse(s.value ?? '{}') as Record<string, unknown>;
              if (!(String(drop) in paid)) continue;
              if (!(String(keep) in paid)) paid[String(keep)] = paid[String(drop)];
              delete paid[String(drop)];
              await tx.run("UPDATE user_settings SET value = ? WHERE user_id = ? AND key = 'allowance_paid'", [JSON.stringify(paid), s.user_id]);
            } catch { /* a value that is not JSON says nobody was paid */ }
          }
          await tx.run('DELETE FROM household_members WHERE id = ?', [drop]);
        } else {
          for (const sql of [
            'UPDATE pet_weights SET pet_id = ? WHERE pet_id = ?',
            'UPDATE upkeep_jobs SET pet_id = ? WHERE pet_id = ?',
            'UPDATE medicines SET for_pet = ? WHERE for_pet = ?',
            'UPDATE routines SET for_pet = ? WHERE for_pet = ?',
          ]) await tx.run(sql, [keep, drop]);
          await tx.run("UPDATE OR IGNORE tag_links SET target_id = ? WHERE kind = 'pet' AND target_id = ?", [keep, drop]);
          await tx.run("DELETE FROM tag_links WHERE kind = 'pet' AND target_id = ?", [drop]);
          // The kept one keeps what it has; what it lacks comes from the other.
          for (const col of ['species', 'breed', 'born_on', 'microchip', 'vet_name', 'vet_phone', 'food', 'note']) {
            await tx.run(`UPDATE pets SET ${col} = (SELECT d.${col} FROM pets d WHERE d.id = ?) WHERE id = ? AND ${col} IS NULL`, [drop, keep]);
          }
          await tx.run('UPDATE pets SET photo_type = (SELECT d.photo_type FROM pets d WHERE d.id = ?), photo = (SELECT d.photo FROM pets d WHERE d.id = ?) WHERE id = ? AND photo_type IS NULL', [drop, drop, keep]);
          await tx.run('DELETE FROM pets WHERE id = ?', [drop]);
        }
      });
    },
  };
}

export type Household = ReturnType<typeof household>;
