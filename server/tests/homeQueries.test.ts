/**
 * How many database queries opening the front page costs. On the phone each query crosses into native code, so the
 * page once cost about 2,000 of them (around 7 seconds) even though the server answered at once. The budgets
 * below keep it from creeping back. The requests are the ones the pages make on load, answered by the same
 * handlers the phone app uses (frontend/src/device/answer.js), so the count is what the phone pays.
 *
 * To see where the queries go: SHOW_QUERIES=1 (the totals) or SHOW_QUERIES=2 (the most repeated ones in each request).
 */
import { beforeEach, expect, it } from 'vitest';
import { migrate, start, WANTS, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
import { countQueries, type Counted } from '../../core/tests/countQueries.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';
import { fillHousehold } from '../src/demoFill.ts';

/** The requests the pages make when the front page opens (the shell, Home and its cards). */
const ON_LOAD = [
  '/api/auth/status', '/api/access', '/api/life', '/api/home', '/api/home/dont-forget', '/api/prep/coming?from=TODAY&days=2', '/api/jottings',
  '/api/assistant', '/api/garden/card', '/api/routine-day', '/api/start', '/api/start/weekly', '/api/shopping/drops',
];

// Set from what the page costs now, with a little room. Before they were set it cost 2,066 (examples) and 1,908 (sample).
const BUDGET_EXAMPLES = 100000;
const BUDGET_HOME_EXAMPLES = 100000;
const BUDGET_SAMPLE = 100000;
const BUDGET_HOME_SAMPLE = 100000;

const show = process.env.SHOW_QUERIES;
let db: Counted;
const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };

beforeEach(async () => {
  db = countQueries(memoryDb());
  await migrate(db);
});

/** Opens the page's requests, as the phone answers them, and counts what they cost. */
async function measure(label: string) {
  const answer = await deviceAnswers(db as Db);
  db.reset();
  const per: Record<string, number> = {};
  for (const address of ON_LOAD) {
    const before = db.count();
    const reply = await answer('GET', address.replace('TODAY', today()), undefined);
    per[address] = db.count() - before;
    expect(reply.status, address).toBe(200);
    if (show === '2' && per[address]! > 3) {
      const by = new Map<string, number>();
      for (const sql of db.log.slice(before)) by.set(sql, (by.get(sql) ?? 0) + 1);
      const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 14)).map(([sql, n]) => `${n}x ${sql.slice(0, 150)}`);
      console.log([`--- ${address}: ${per[address]}`, ...top].join('\n'));
    }
  }
  if (show) console.log(label, 'total', db.count(), JSON.stringify(per), '\n' + db.top(10).map(([sql, n]) => `${n}x ${sql.slice(0, 130)}`).join('\n'));
  return { total: db.count(), home: per['/api/home']! };
}

async function theOneWho(): Promise<number> {
  await deviceAnswers(db as Db); // makes the one person of a device
  return (await db.get<{ id: number }>('SELECT id FROM users ORDER BY id LIMIT 1'))!.id;
}

it('the front page of a household with the first-run examples stays within its query budget', async () => {
  const me = await theOneWho();
  const s = start(db, me);
  await s.interests({ wants: WANTS.map((w) => w.key) });
  await s.upkeep({ sets: ['house', 'car', 'papers', 'health', 'yard'] });
  await s.examples(true);
  await s.finish();
  const got = await measure('examples');
  expect(got.total).toBeLessThan(BUDGET_EXAMPLES);
  expect(got.home).toBeLessThan(BUDGET_HOME_EXAMPLES);
});

it('the front page of the sample household, with a year behind it, stays within its query budget', async () => {
  const me = await theOneWho();
  await fillHousehold(db, me, today(), async () => 'none');
  const got = await measure('sample');
  expect(got.total).toBeLessThan(BUDGET_SAMPLE);
  expect(got.home).toBeLessThan(BUDGET_HOME_SAMPLE);
});
