/**
 * The year of keeping up: jobs, bills and chores done over the months, a dog's mornings, a workout, medicines,
 * pets' weights, checkups, jottings, shared costs, savings pots and the lease. See demoYear.ts.
 */
import { checkups, jottings, medicines, pets, pots, renters, routines, splits, upkeep } from '../../core/src/index.ts';
import { addDays } from '../../core/src/small.ts';
import { coldness, pastTrips, rentDue, type Ago, type Away, type Factor, type Rng, type YearContext } from './demoYear.ts';

/** The days (counted back from today) something was done, at about every `gap` days, from `from` days ago down to `until` days ago. */
function rhythm(rng: Rng, from: number, until: number, gap: number, jitter: number, skip = 0): number[] {
  const out: number[] = [];
  for (let n = from; n > until; n -= gap + rng.between(-jitter, jitter)) if (!rng.chance(skip)) out.push(n);
  return out;
}

/** Writes many rows at once (hundreds of days of ticks one by one would take seconds). */
export async function insertMany(db: YearContext['db'], head: string, width: number, rows: (string | number | null)[][]): Promise<void> {
  for (let at = 0; at < rows.length; at += 200) {
    const part = rows.slice(at, at + 200);
    await db.run(`${head} VALUES ${part.map(() => `(${new Array(width).fill('?').join(', ')})`).join(', ')}`, part.flat());
  }
}

// ---------- keeping up: jobs, bills, chores ----------

export async function upkeepYear(c: YearContext, rng: Rng, ago: Ago, away: Away): Promise<void> {
  const jobs = upkeep(c.db, c.me, c.clock);
  const known = await jobs.list();
  const id = async (name: string) => known.find((j) => j.name === name)!.id;
  // Jobs the demo already made, with the earlier rounds before the one it kept. One round of each is late.
  const filter = await id('Change the furnace filter');
  for (const n of [277, 186 + 20]) await jobs.done(filter, { day: ago(n) }); // the second of these was three weeks late
  await jobs.done(await id('Change the oil'), { day: ago(300), reading: 56_200 });
  await jobs.done(await id('Clean the gutters'), { day: ago(330), note: 'Hank held the ladder' });
  const alarms = await id('Test the smoke alarms');
  for (const n of rhythm(rng, 43, 364, 30, 3, 0.15)) await jobs.done(alarms, { day: ago(n) });
  // Bills: what the electricity costs follows the weather, the internet is steady, and the car's papers were renewed a little late.
  const electric = await id('Electricity');
  for (let n = 24; n < 364; n += 30) { const day = ago(n); await jobs.done(electric, { day, cost_cents: 6200 + Math.round(7800 * coldness(day) ** 1.5) + rng.between(-400, 400) }); }
  const internet = await id('Internet');
  for (let n = 16; n < 364; n += 30) await jobs.done(internet, { day: ago(n), cost_cents: n > 200 ? 5500 : 6000 });
  // Rent, every 30 days or so back to the start of the year; one payment came four days late.
  const rent = await id('Rent');
  for (let k = 12; k >= 0; k -= 1) await jobs.done(rent, { day: addDays(rentDue(c.today), -30 * k + (k === 7 ? 4 : 0)), cost_cents: 135_000 });
  await jobs.done(await id('Car registration'), { day: ago(308), cost_cents: 17_500 });
  // Chores: the kids do most of them, some days are missed, and nothing is done while the family is away.
  const dishes = await id('Do the dishes');
  const room = await id('Clean your room');
  const trash = await id('Take out the trash');
  const counters = await id('Wipe the counters');
  const turns = [c.hank, c.loretta, null, c.loretta, c.hank];
  let turn = 0;
  for (let i = 364; i >= 14; i -= 1) {
    const day = ago(i);
    if (away(day)) continue;
    if (rng.chance(0.42)) { await jobs.done(dishes, { day, by_member: turns[turn % turns.length] }); turn += 1; }
    if (i % 7 === 3 && rng.chance(0.85)) await jobs.done(trash, { day, by_member: c.loretta });
    if (i % 7 === 5 && rng.chance(0.7)) await jobs.done(room, { day, by_member: c.hank });
    if (rng.chance(0.05)) await jobs.done(counters, { day });
  }
}

// ---------- routines, a workout and medicines (ticks go in directly: the pages only let the last week be changed) ----------

export async function routinesYear(c: YearContext, rng: Rng, ago: Ago, away: Away, factor: Factor): Promise<void> {
  const all = await routines(c.db, c.me, c.clock).list();
  const dog = all.find((r) => r.name === 'Dog, daily')!;
  const leg = all.find((r) => r.name === 'Leg day')!;
  const ticks: (string | number | null)[][] = [];
  const done: (string | number | null)[][] = [];
  const tick = (step: number, day: string, nums: number[] | null = null, walk: number[] | null = null) => {
    ticks.push([step, day, c.me, `${day}T13:00:00+00:00`, ...(nums ? [nums[0]!, nums[1]!, nums[2]!, 'lb', null, null, null] : walk ? [null, null, null, null, walk[0]!, walk[1]!, 'mi'] : [null, null, null, null, null, null, null])]);
  };
  const finish = (time: number, day: string) => { done.push([time, day, c.me]); };

  // George's morning: fed every day; the walk is skipped now and then, and while away somebody else minds him (not written down).
  const morning = dog.times[0]!;
  for (let i = 364; i >= 9; i -= 1) {
    const day = ago(i);
    if (away(day) || rng.chance(0.06)) continue;
    tick(morning.steps[0]!.id, day);
    if (rng.chance(0.82)) { tick(morning.steps[1]!.id, day); finish(morning.id, day); }
  }
  // Leg day: about twice a week, the weight creeping up; a gap in the summer heat and in the busiest weeks.
  const workout = leg.times[0]!;
  for (let i = 364; i >= 5; i -= 1) {
    const day = ago(i);
    if (away(day) || coldness(day) < 0.2 || (i % 7 !== 2 && i % 7 !== 5) || rng.chance(0.3) || factor(i) > 1.5) continue;
    const weight = 20 + Math.min(15, Math.floor((364 - i) / 30));
    tick(workout.steps[0]!.id, day, [3, rng.between(8, 12), weight]);
    tick(workout.steps[1]!.id, day, null, [rng.between(18, 30), Math.round((0.9 + rng.next() * 0.6) * 10) / 10]);
    tick(workout.steps[2]!.id, day);
    finish(workout.id, day);
  }
  await insertMany(c.db, 'INSERT OR IGNORE INTO routine_ticks (step_id, day, by_user, ticked_at, sets, reps, weight, weight_unit, minutes, distance, distance_unit)', 11, ticks);
  await insertMany(c.db, 'INSERT OR IGNORE INTO routine_finished (time_id, day, night, points, by_user)', 5, done.map((d) => [d[0]!, d[1]!, null, null, d[2]!]));
}

export async function medicinesYear(c: YearContext, rng: Rng, ago: Ago, away: Away): Promise<void> {
  const meds = medicines(c.db, c.me, c.clock);
  const vitamin = await meds.create({ name: 'Vitamin D', dose: '1 softgel', when_taken: 'With breakfast', left: 41, per_dose: 1, fill_size: 90, pharmacy_name: 'Main Street Pharmacy', pharmacy_phone: '555 0161', make: ['Morning'] });
  const chew = await meds.create({ name: 'Joint chew', dose: '1 chew', when_taken: 'With his breakfast', left: 6, per_dose: 1, fill_size: 60, reason: 'Stiff on cold mornings', for_pet: c.george, make: ['Morning'] });
  for (const med of [vitamin, chew]) {
    const step = (await c.db.get<{ id: number; time_id: number }>('SELECT id, time_id FROM routine_steps WHERE medicine_id = ?', [med.id]))!;
    const days: string[] = [];
    for (let i = 364; i >= 3; i -= 1) {
      const day = ago(i);
      if (rng.chance(med === vitamin ? 0.14 : 0.08) || (away(day) && med === chew)) continue;
      days.push(day);
    }
    await insertMany(c.db, 'INSERT OR IGNORE INTO routine_ticks (step_id, day, by_user, ticked_at)', 4, days.map((day) => [step.id, day, c.me, `${day}T13:05:00+00:00`]));
    await insertMany(c.db, 'INSERT OR IGNORE INTO routine_finished (time_id, day, night, points, by_user)', 5, days.map((day) => [step.time_id, day, null, null, c.me]));
  }
}

// ---------- the pets, health, jottings, splits, pots, and the lease ----------

export async function petsYear(c: YearContext, rng: Rng, ago: Ago): Promise<void> {
  const animals = pets(c.db, c.me, c.clock);
  for (let m = 11; m >= 1; m -= 1) await animals.addWeight(c.george, { value: Math.round((26.9 + (11 - m) * 0.1 + rng.next() * 0.6) * 10) / 10, unit: 'lb', day: ago(m * 30 + 12) });
  for (const n of [330, 240, 120, 30]) await animals.addWeight(c.pepper, { value: Math.round((10.4 + rng.next() * 0.5) * 10) / 10, unit: 'lb', day: ago(n) });
  const jobs = upkeep(c.db, c.me, c.clock);
  const flea = (await jobs.list()).find((j) => j.name === 'George: Flea and tick treatment')!;
  for (const n of [63, 94, 125, 155, 186, 216, 247, 277, 308, 338]) await jobs.done(flea.id, { day: ago(n + rng.between(-2, 2)) });
}

export async function healthYear(c: YearContext, ago: Ago): Promise<void> {
  const visits = checkups(c.db, c.me, c.clock);
  await visits.create({ name: 'Dentist cleaning', every_n: 6, every_unit: 'month', last_on: ago(150), cost_cents: 12_000, note: 'Ask about the sealant for Hank.' });
  await visits.create({ name: 'Eye exam', every_n: 1, every_unit: 'year', last_on: ago(300) });
  await visits.create({ name: 'Yearly physical', every_n: 1, every_unit: 'year', last_on: ago(45), cost_cents: 4_000 });
  await visits.create({ name: 'Bloodwork', every_n: 6, every_unit: 'month', last_on: ago(210), note: 'Fasting. Early morning.' }); // overdue, which a few things should be
  await visits.create({ name: 'Skin check', every_n: 1, every_unit: 'year', note: 'Never booked. Look for a place.' });
}

const JOTS: [number, string, boolean][] = [
  [350, 'Look up bus times for the field trip', true], [322, 'Fix the squeaky back door', true], [301, 'Ask Aunt Dot for the pie recipe', true], [280, 'Return the casserole dish to the Okafors', true],
  [251, 'Hank needs a new backpack before school', true], [233, 'Try the new bakery on Main Street', false], [190, 'Plant garlic when it cools off', true], [166, 'Check the date on the fire extinguisher', true],
  [128, 'Ask Loretta about band fees', true], [96, 'Replace the bathroom fan', false], [71, 'Library books due Friday', true], [40, 'Winter coat sizes for both kids', false],
  [18, 'Call about the water bill', true], [9, 'Name for the back bed: Tomato Row', false], [4, 'Figure out what to bring to the dinner at the community center', false],
];
export async function jottingsYear(c: YearContext, ago: Ago): Promise<void> {
  const notes = jottings(c.db, c.me, c.clock);
  for (const [n, text, done] of JOTS) {
    const made = await notes.add(text);
    await c.db.run('UPDATE jottings SET created_at = ?, done = ? WHERE id = ?', [`${ago(n)}T15:00:00+00:00`, done ? 1 : 0, made.id]);
  }
}

export async function splitsAndPots(c: YearContext, ago: Ago): Promise<void> {
  const trips = pastTrips(c.today);
  const share = splits(c.db, c.me, c.clock);
  const mine = { user_id: c.me, paid: true, mode: 'equal' as const };
  await share.create({ what: 'Beach cabin for the week', total_cents: 94_000, day: addDays(trips.beach.day, -30), people: [mine, { name: 'Aunt Dot', mode: 'equal' }, { name: 'Uncle Ray', mode: 'equal' }] });
  await share.create({ what: 'Pizza night with the Okafors', total_cents: 5_600, day: ago(77), people: [mine, { name: 'The Okafors', mode: 'equal' }] });
  await share.create({ what: "Hank's school trip and lunch money", total_cents: 6_200, day: ago(33), people: [mine, { user_id: c.hankUser, mode: 'equal' }] });
  await share.create({ what: 'Flowers and cards for Grandpa', total_cents: 7_200, day: ago(12), people: [mine, { name: 'Aunt Dot', mode: 'equal' }, { name: 'Uncle Ray', mode: 'equal' }] });
  // The older two are paid back; the newer two are still open.
  const page = await share.list();
  for (const s of page.splits.filter((x) => /cabin|Pizza/.test(x.what))) for (const line of s.shares.filter((l) => l.owes)) await share.settle(line.id, true);

  const saving = pots(c.db, c.me, c.clock);
  const car = await saving.create({ name: 'Car repairs' });
  for (let n = 330; n >= 30; n -= 30) {
    await saving.addLine(car.id, { day: ago(n), cents: 5_000, note: 'Set aside' });
    if (n === 150) await saving.addLine(car.id, { day: ago(140), cents: -33_400, note: 'New tires' });
  }
  const winter = await saving.create({ name: 'Winter gathering', shared_with: [c.hankUser] });
  for (const [n, cts] of [[200, 4_000], [160, 4_000], [120, 5_000], [80, 5_000], [40, 6_000]] as const) await saving.addLine(winter.id, { day: ago(n), cents: cts });
  const roof = await saving.create({ name: 'New roof, someday' });
  await saving.addLine(roof.id, { day: ago(250), cents: 25_000, note: 'Tax refund' });
  await saving.addLine(roof.id, { day: ago(60), cents: 10_000, note: 'Side work' });
}

export async function rentYear(c: YearContext, ago: Ago): Promise<void> {
  const rent = renters(c.db, c.me, c.clock);
  await rent.setLease({ start_day: ago(480), end_day: addDays(c.today, 250), rent_day: 1, deposit_cents: 135_000, landlord_name: 'Ms. Whitfield', landlord_contact: '555 0188', notice_day: addDays(c.today, 190), notice_label: 'Tell the landlord if we are staying' });
  for (const name of ['Living room', 'Kitchen', "Hank's room", 'Back porch']) await rent.addRoom(name);
  const jobs = upkeep(c.db, c.me, c.clock);
  const faucet = await jobs.create({ name: 'Kitchen faucet drips', activity: 'Home maintenance', landlord: true });
  const fan = await jobs.create({ name: 'Bathroom fan is loud', activity: 'Home maintenance', landlord: true });
  await rent.ask(fan.id);
  await rent.fixed(fan.id, ago(48));
  await c.db.run('UPDATE landlord_notes SET day = ?, body = ? WHERE job_id = ?', [ago(60), 'To: Ms. Whitfield\nRepair needed: the bathroom fan is loud\nPlease let me know when this can be fixed.', fan.id]);
  await c.db.run('UPDATE upkeep_jobs SET asked_on = ? WHERE id = ?', [ago(60), fan.id]);
  await rent.ask(faucet.id);
  await c.db.run('UPDATE landlord_notes SET day = ?, body = ? WHERE job_id = ?', [ago(23), 'To: Ms. Whitfield\nRepair needed: the kitchen faucet drips\nPlease let me know when this can be fixed.', faucet.id]);
  await c.db.run('UPDATE upkeep_jobs SET asked_on = ? WHERE id = ?', [ago(23), faucet.id]);
}
