/**
 * The one door between Life Is and its database.
 *
 * The kitchen (and every section after it) is written against the Db interface below, never against a
 * particular SQLite library. Each place Life Is runs then supplies its own Db:
 *   - the self-hosted server: SQLCipher through a Node library, where a query answers at once;
 *   - the phone and tablet app: SQLCipher through Capacitor, where every query crosses into native code
 *     and answers later (a Promise);
 *   - the tests: a plain in-memory SQLite.
 * Because the phone can only answer later, everything here has to be async, even where the server could
 * answer at once.
 */

/** A value SQLite can hold. Bytes (a Uint8Array) are for pictures. */
export type Value = string | number | null | Uint8Array;

/** A row as it comes back: column name -> value. */
export type Row = Record<string, Value>;

/** What a write did: the id of the row it added (only meaningful after an INSERT), and how many rows it touched. */
export type Written = { lastId: number; changes: number };

/** Reading and writing. `?` in the SQL is filled from params, in order. */
export interface Queries {
  /** The first matching row, or undefined when there is none. */
  get<T extends Row = Row>(sql: string, params?: Value[]): Promise<T | undefined>;
  /** Every matching row, in the order the SQL asks for. */
  all<T extends Row = Row>(sql: string, params?: Value[]): Promise<T[]>;
  /** An INSERT, UPDATE or DELETE. */
  run(sql: string, params?: Value[]): Promise<Written>;
}

/**
 * Several writes that all happen or none do. Everything inside the transaction goes through this, not
 * through the Db it came from, and it must end with commit() or rollback(): until then, the Db's own
 * reads and writes wait. After either, it can't be used again.
 */
export interface Tx extends Queries {
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

export interface Db extends Queries {
  /** Starts a transaction. Waits for one already open to end. */
  begin(): Promise<Tx>;
}

/** Does the work in a transaction: kept if it finishes, undone if it throws. */
export async function atomic<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.begin();
  let result: T;
  try {
    result = await work(tx);
  } catch (problem) {
    await tx.rollback();
    throw problem;
  }
  await tx.commit();
  return result;
}

/**
 * One query for many ids, a few hundred at a time (a phone's SQLite takes only so many `?`). Put `{IN}` in the SQL
 * where the ids go, inside its own brackets: `WHERE job_id IN ({IN})`. `before` are the values for any `?` ahead of it.
 * The rows come back chunk after chunk, so ask for an ORDER BY that does not depend on the chunks.
 */
export async function allIn<T extends Row>(q: Queries, sql: string, ids: number[], before: Value[] = []): Promise<T[]> {
  const out: T[] = [];
  for (let at = 0; at < ids.length; at += 400) {
    const part = ids.slice(at, at + 400);
    out.push(...await q.all<T>(sql.replace('{IN}', part.map(() => '?').join(',')), [...before, ...part]));
  }
  return out;
}

/**
 * A Db for the length of one page's reading: a question asked a second time with the same words and the same values
 * is answered from memory, not sent to the database again (on a phone each one crosses into native code). Anything
 * written, through it or through a transaction it began, forgets everything remembered, so a read after a change
 * always sees the change. Meant to be made fresh for each page load and dropped with it; it is not for keeping.
 */
export function remembered(db: Db): Db {
  let kept = new Map<string, unknown>();
  const key = (kind: string, sql: string, params: Value[]) => `${kind}\u0000${sql}\u0000${JSON.stringify(params, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v))}`;
  const copy = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
  // A person's settings are read one key at a time all over; the first such question brings in all of theirs, and the rest are answered from that.
  const SETTING = 'SELECT value FROM user_settings WHERE user_id = ? AND key = ?';
  const settings = new Map<number, Map<string, string | null>>();
  const setting = async (user: number, name: string): Promise<{ value: string | null } | undefined> => {
    if (!settings.has(user)) {
      settings.set(user, new Map((await db.all<{ key: string; value: string | null }>('SELECT key, value FROM user_settings WHERE user_id = ?', [user])).map((r) => [r.key, r.value])));
    }
    const all = settings.get(user)!;
    return all.has(name) ? { value: all.get(name)! } : undefined;
  };
  // The household's settings are the same: the first question brings in every one, and the rest are answered from that.
  const HOUSEHOLD = 'SELECT value FROM settings WHERE key = ?';
  let household: Map<string, string | null> | null = null;
  const householdSetting = async (name: string): Promise<{ value: string | null } | undefined> => {
    household ??= new Map((await db.all<{ key: string; value: string | null }>('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
    return household.has(name) ? { value: household.get(name)! } : undefined;
  };
  const ask = async <T>(kind: 'get' | 'all', sql: string, params: Value[], fetch: () => Promise<T>): Promise<T> => {
    const k = key(kind, sql, params);
    if (kept.has(k)) return copy(kept.get(k) as T);
    const answer = await fetch();
    kept.set(k, copy(answer));
    return answer;
  };
  return {
    get: <T extends Row>(sql: string, params: Value[] = []) => (sql === SETTING && typeof params[0] === 'number' && typeof params[1] === 'string'
      ? (setting(params[0], params[1]) as Promise<T | undefined>)
      : sql === HOUSEHOLD && typeof params[0] === 'string' ? (householdSetting(params[0]) as Promise<T | undefined>)
      : ask('get', sql, params, () => db.get<T>(sql, params))),
    all: <T extends Row>(sql: string, params: Value[] = []) => ask('all', sql, params, () => db.all<T>(sql, params)),
    run: async (sql: string, params: Value[] = []) => { kept = new Map(); settings.clear(); household = null; return db.run(sql, params); },
    async begin(): Promise<Tx> {
      kept = new Map();
      settings.clear();
      household = null;
      const tx = await db.begin();
      const forget = () => { kept = new Map(); settings.clear(); household = null; };
      return {
        get: (sql, params) => tx.get(sql, params), all: (sql, params) => tx.all(sql, params),
        run: async (sql, params) => { forget(); return tx.run(sql, params); },
        commit: async () => { forget(); return tx.commit(); }, rollback: async () => { forget(); return tx.rollback(); },
      };
    },
  };
}
