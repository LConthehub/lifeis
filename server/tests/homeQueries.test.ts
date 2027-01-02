/**
 * How many database queries opening the front page costs. On the phone each query crosses into native code, so the
 * page once cost about 2,000 of them (around 7 seconds) even though the server answered at once. The budgets
 * below keep it from creeping back. The requests are the ones the pages make on load, answered by the same
 * handlers the phone app uses (frontend/src/device/answer.js), so the count is what the phone pays.
 *
 * To see where the queries go: SHOW_QUERIES=1 (the totals) or SHOW_QUERIES=2 (the most repeated ones in each request).
 */
import { beforeEach, expect, it } from 'vitest';
import { calendar, inventory, kitchen, media, migrate, projects, start, upkeep, WANTS, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
import { countQueries, type Counted } from '../../core/tests/countQueries.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';
import { fillHousehold } from '../src/demoFill.ts';

/** The requests the pages make when the front page opens (the shell, Home and its cards). */
const ON_LOAD = [
  '/api/auth/status', '/api/access', '/api/life', '/api/home', '/api/home/dont-forget', '/api/prep/coming?from=TODAY&days=2', '/api/jottings',
  '/api/assistant', '/api/garden/card', '/api/routine-day', '/api/start', '/api/start/weekly', '/api/shopping/drops', '/api/ticker', '/api/home/quick',
];

// Set from what the page costs now, with a little room. Before the fix it cost 2,066 (examples) and 1,908 (sample), 1,504 and 1,339 of them for /api/home.
// If one of these fails, a page is asking the database one question per thing again: batch it with allIn() (core/src/db.ts) instead of raising the number.
const BUDGET_EXAMPLES = 177; // nine more: what the quick buttons in the bar open (quick.ts), asked for on Home too; two more: the moving line (/api/ticker), always asked for on Home but not counted until it moved onto Home (Dec 19, 2026), its settings read in one question each; five more: which parts are on or off is read with the profile (features.ts); one more: what an AI removed, for the person in charge (dontForget.ts)
const BUDGET_HOME_EXAMPLES = 65; // two more: the dates that repeat in the week's count, and whether there is an earlier year to look back on; one more question: leftovers to eat soon; one more: which parts are on or off (features.ts); one more: jars waiting for a seal check (canning)
const BUDGET_SAMPLE = 235; // nine more for the quick buttons; two more for the moving line; seven more, for the same reason; one more for what an AI removed; one more: project steps, read for every project at once (projects.ts)
const BUDGET_HOME_SAMPLE = 110;
/** How many more questions the front page may ask when the household has grown a lot (see the last test). */
const BUDGET_GROWTH = 15;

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

it('a saved order of the cards costs the front page no more questions than the usual order', async () => {
  const me = await theOneWho();
  await fillHousehold(db, me, today(), async () => 'none');
  const usual = await measure('usual order');
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'home_card_order', ?)", [me, JSON.stringify(['week', 'things', 'jot'])]);
  const ordered = await measure('saved order');
  expect(ordered.home).toBeLessThanOrEqual(usual.home);
  expect(ordered.total).toBeLessThanOrEqual(usual.total);
  expect(ordered.home).toBeLessThan(BUDGET_HOME_SAMPLE);
});

it('the front page costs about the same when the household has many more things, jobs, projects, titles and events', async () => {
  const me = await theOneWho();
  const s = start(db, me);
  await s.interests({ wants: WANTS.map((w) => w.key) });
  await s.upkeep({ sets: ['house', 'car', 'papers', 'health', 'yard'] });
  await s.examples(true);
  await s.finish();
  const before = await measure('before growing');
  const things = inventory(db, me);
  const kind = (await things.createKind({ name: 'Tools for growing' })).find((k) => k.name === 'Tools for growing')!;
  const made: number[] = [];
  for (let n = 0; n < 40; n++) made.push((await things.createItem({ kind_id: kind.id, name: `Thing ${n}`, quantity: 3, low_at: n % 4 === 0 ? 5 : null })).id);
  for (let n = 0; n < 40; n++) await upkeep(db, me).create({ name: `Job ${n}`, every_n: 1 + (n % 3), every_unit: 'month', item_id: made[n] });
  for (let n = 0; n < 15; n++) {
    const p = await projects(db, me).createProject({ name: `Project ${n}`, status: 'active' });
    await projects(db, me).addLine(p.id, { item_id: made[n], quantity: 2 });
    await projects(db, me).addSession(p.id, { day: today(), minutes: 20 });
  }
  for (let n = 0; n < 40; n++) await media(db, me).create({ type: 'book', title: `Title ${n}` });
  for (let n = 0; n < 40; n++) await calendar(db, me).createEvent({ title: `Event ${n}`, day: today() });
  for (let n = 0; n < 20; n++) await kitchen(db, me).savePantry({ name: `Pantry thing ${n}`, quantity: 1, unit: 'cup' });
  const after = await measure('after growing');
  expect(after.home).toBeLessThan(before.home + BUDGET_GROWTH);
  expect(after.total).toBeLessThan(before.total + BUDGET_GROWTH * 2);
});
