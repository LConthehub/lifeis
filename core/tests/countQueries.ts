/**
 * Wraps a Db so every query that goes through it is counted, for tests that guard how many round trips a page
 * costs. On the phone each one crosses into native code and answers later, so a page that asks for thousands is slow
 * there even when the server never notices.
 */
import type { Db, Queries, Tx } from '../src/db.ts';

export type Counted = Db & {
  /** Every query so far, in order (the SQL, with the spaces squeezed). */
  log: string[];
  /** The number of queries so far. */
  count(): number;
  /** Forgets the count and the log. */
  reset(): void;
  /** The queries so far grouped by their SQL, most often first. */
  top(n?: number): [string, number][];
};

export function countQueries(db: Db): Counted {
  const log: string[] = [];
  const note = (sql: string) => { log.push(sql.replace(/\s+/g, ' ').trim()); };
  const wrap = <Q extends Queries>(q: Q): Q => ({
    ...q,
    get: (sql: string, params?: never) => { note(sql); return q.get(sql, params); },
    all: (sql: string, params?: never) => { note(sql); return q.all(sql, params); },
    run: (sql: string, params?: never) => { note(sql); return q.run(sql, params); },
  }) as Q;
  const counted = wrap(db) as Counted;
  counted.begin = async (): Promise<Tx> => {
    const tx = await db.begin();
    return { ...wrap(tx), commit: () => tx.commit(), rollback: () => tx.rollback() };
  };
  counted.log = log;
  counted.count = () => log.length;
  counted.reset = () => { log.length = 0; };
  counted.top = (n = 15) => {
    const by = new Map<string, number>();
    for (const sql of log) by.set(sql, (by.get(sql) ?? 0) + 1);
    return [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  };
  return counted;
}
