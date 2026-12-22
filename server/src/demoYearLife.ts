/**
 * The year of doing and planning: three trips already taken, projects (one paused and picked back up), the calendar,
 * plans (a bigger crop of them at the end of the year), the garden, and the money coming in and set aside. See demoYear.ts.
 */
import { budget, calendar, garden, kitchen, outdoorTrips, plans, projects } from '../../core/src/index.ts';
import { addDays } from '../../core/src/small.ts';
import { lastWith, pastTrips, type Ago, type Rng, type YearContext } from './demoYear.ts';

// ---------- the three trips, already taken ----------

export async function tripsYear(c: YearContext): Promise<void> {
  const out = outdoorTrips(c.db, c.me, c.clock);
  const past = pastTrips(c.today);
  const all = await out.list();
  const planOf = (name: string, day: string) => all.find((t) => t.name === name)!.years.find((y) => y.day === day)!.plan_id;
  const chili = (await kitchen(c.db, c.me, c.clock).listRecipes({ q: 'Campfire chili' }))[0];

  const spot = planOf('Spot fishing', past.spot.day);
  await out.setYear(spot, { water: 'The pier', notes_next: 'Get there before sunrise. The cooler needs to be bigger.' });
  for (const label of ['Bloodworms', 'A cooler', 'Sweet tea']) await out.addGear(spot, { part: 'fishing', label });
  for (const [fish, length, kept, day] of [['Spot', 9, true, 0], ['Spot', 10, true, 0], ['Spot', 8, true, 0], ['Spot', 11, true, 1], ['Croaker', 12, true, 1], ['Spot', 7, false, 1], ['Pinfish', 6, false, 0]] as const) {
    await out.addCatch(spot, { fish, day: addDays(past.spot.day, day), water: 'The pier', length_inches: length, kept, lure: 'Bloodworms' });
  }
  await out.finish(spot, 'They were running at dawn. A fish fry that night, and plenty left for the freezer.');

  const beach = planOf('Outer Banks beach week', past.beach.day);
  await out.setYear(beach, { campground: 'Salty Pines Campground', site: '14', confirmation: 'SP-19877', check_in: past.beach.day, check_out: past.beach.end, notes_next: 'Bring a second tarp. Book the same site early.' });
  await out.fillGear(beach, 'camping');
  await out.addGear(beach, { part: 'camping', label: 'Beach umbrella' });
  if (chili) await out.addMeal(beach, { recipe_id: chili.id, day: addDays(past.beach.day, 1), meal: 'dinner' });
  await out.finish(beach, 'Rained two days. The kids learned to play cards. Best week of the year.');

  const deer = planOf('Deer hunting trip', past.deer.day);
  for (const label of ['Blaze orange vest', 'Hand warmers', 'Tree stand harness', 'Thermos of coffee']) await out.addGear(deer, { part: 'hunting', label });
  await out.addHarvest(deer, { animal: 'Doe', day: addDays(past.deer.day, 1), place: 'The back forty', tag_number: 'T-48213', weight_lb: 112, note: 'Tagged, cleaned and in the freezer by noon.' });
  await out.finish(deer, 'Check the stand straps before the first morning.');
}

// ---------- projects ----------

async function sessionOn(c: YearContext, project: number, day: string, minutes: number, note: string, media?: string): Promise<void> {
  const worked = projects(c.db, c.me, c.clock);
  const found = media ? await c.db.get<{ id: number }>('SELECT id FROM media WHERE owner_id = ? AND title = ?', [c.me, media]) : undefined;
  await worked.addSession(project, { day, minutes, note, ...(found ? { media_ids: [found.id] } : {}) });
}

export async function projectsYear(c: YearContext, ago: Ago): Promise<void> {
  const making = projects(c.db, c.me, c.clock);
  const dates = (id: number, started: string | null, finished: string | null, touched: string) => c.db.run('UPDATE projects SET started_on = ?, finished_on = ?, created_at = ?, updated_at = ? WHERE id = ?', [started, finished, `${started ?? touched}T10:00:00+00:00`, `${touched}T10:00:00+00:00`, id]);

  // A bookshelf for Hank: started, stalled for months when the wood glue ran out and the weeks got busy, picked back up, finished.
  const shelf = await making.createProject({ name: "Hank's bookshelf", activity: 'Woodworking', status: 'active', due_on: ago(100) });
  await making.spend(shelf.id, { label: 'Pine boards', cents: 6_120, day: ago(335) });
  for (const [n, minutes, note] of [[330, 120, 'Cut the boards'], [322, 90, 'Sanded everything'], [315, 150, 'Built the frame'], [308, 60, 'Ran out of wood glue']] as const) await sessionOn(c, shelf.id, ago(n), minutes, note, n === 315 ? 'Abbey Road' : undefined);
  await making.updateProject(shelf.id, { name: "Hank's bookshelf", activity: 'Woodworking', status: 'paused', due_on: ago(100), notes: 'Waiting on wood glue, and on a free weekend.' });
  await dates(shelf.id, ago(335), null, ago(305));
  await making.updateProject(shelf.id, { name: "Hank's bookshelf", activity: 'Woodworking', status: 'active', due_on: ago(90) });
  await making.spend(shelf.id, { label: 'Wood glue, screws and stain', cents: 2_340, day: ago(118) });
  for (const [n, minutes, note] of [[116, 90, 'Back at it: glued the shelves in'], [104, 120, 'Stain, first coat'], [97, 80, 'Second coat and the back panel']] as const) await sessionOn(c, shelf.id, ago(n), minutes, note, n === 104 ? 'Kind of Blue' : undefined);
  await making.updateProject(shelf.id, { name: "Hank's bookshelf", activity: 'Woodworking', status: 'done', due_on: ago(90), notes: 'It leans a little. Hank loves it.' });
  await dates(shelf.id, ago(335), ago(90), ago(90));

  const porch = await making.createProject({ name: 'Repaint the porch', activity: 'Painting', status: 'active' });
  await making.spend(porch.id, { label: 'Paint and brushes', cents: 8_450, day: ago(255) });
  for (const [n, minutes, note] of [[252, 180, 'Scraped and primed'], [246, 200, 'First coat'], [239, 160, 'Second coat. Done.']] as const) await sessionOn(c, porch.id, ago(n), minutes, note);
  await making.updateProject(porch.id, { name: 'Repaint the porch', activity: 'Painting', status: 'done' });
  await dates(porch.id, ago(252), ago(239), ago(239));

  // A quilt that goes slowly, a few evenings every month or two, with something on in the background.
  const quilt = await making.createProject({ name: 'Quilt for Grandpa', activity: 'Sewing', status: 'active', due_on: addDays(c.today, 120) });
  for (const [n, minutes, note, media] of [[205, 60, 'Picked the fabrics', undefined], [170, 90, 'Cut 120 squares', 'Gilmore Girls'], [139, 75, 'Sewed the first rows', undefined], [101, 90, 'Rows four to nine', 'The Great British Baking Show'],
    [64, 60, 'Joined the top half', undefined], [31, 100, 'Finished the top', 'Ted Lasso']] as const) await sessionOn(c, quilt.id, ago(n), minutes, note, media);
  await dates(quilt.id, ago(205), null, ago(31));

  // The summer dress the demo already has: an earlier evening to pick the pattern.
  const dress = (await making.listProjects()).find((p) => p.name === 'Linen summer dress');
  if (dress) {
    await sessionOn(c, dress.id, ago(25), 45, 'Chose the pattern, traced it out');
    // It was started before its first evening of work, not on the day the demo was made.
    await c.db.run("UPDATE projects SET started_on = ? WHERE id = ? AND started_on > ?", [ago(27), dress.id, ago(25)]);
  }
}

// ---------- the calendar, and plans, with a bigger crop at the end of the year ----------

const PAST_EVENTS: [number, string, string | null][] = [
  [345, "Parent-teacher conferences", '16:00'], [330, 'Dentist: Hank', '15:30'], [310, 'School picnic', '11:00'], [287, 'Car inspection', '08:30'], [261, "Hank's soccer banquet", '18:00'], [240, 'Field trip day', null],
  [226, 'Spring concert', '18:30'], [204, 'Dentist: Loretta', '14:00'], [188, 'Last day of school', null], [166, 'Band recital', '19:00'], [150, 'Vet: George and Pepper', '10:30'], [131, 'Furnace service', '09:00'],
  [117, 'Back to school night', '18:00'], [98, 'Hank meets his teacher', '15:00'], [84, 'Library book sale', '10:00'], [70, 'Picture day', null], [55, 'Hank starts band', '15:15'], [42, 'Dentist: Charlie', '08:15'],
  [28, 'Book club at our house', '19:00'], [16, 'Parent night at school', '18:00'], [7, 'Eye doctor: Loretta', '16:00'],
];
const COMING_EVENTS: [number, string, string | null][] = [
  [9, 'Furnace tune-up', '09:00'], [26, 'Parent-teacher conferences', '16:30'], [33, 'Library book sale', '10:00'], [40, 'Oil change', '08:00'], [52, "Hank's orthodontist", '14:30'],
  [63, "Vet: George's check-up", '10:30'], [75, 'Spring recital', '19:00'], [84, "Loretta's band trip", null],
];

export async function calendarYear(c: YearContext, ago: Ago): Promise<void> {
  const cal = calendar(c.db, c.me, c.clock);
  for (const [n, title, time] of PAST_EVENTS) await cal.createEvent({ title, day: ago(n), ...(time ? { time } : {}) });
  for (const [n, title, time] of COMING_EVENTS) await cal.createEvent({ title, day: addDays(c.today, n), ...(time ? { time } : {}), ...(n === 84 ? { end_day: addDays(c.today, 86) } : {}) });
  await cal.createEvent({ title: "Grandpa's birthday", day: `1946-${addDays(c.today, 61).slice(5)}`, yearly: true });
}

export async function plansYear(c: YearContext, ago: Ago): Promise<void> {
  const planning = plans(c.db, c.me, c.clock);
  const cookies = (await kitchen(c.db, c.me, c.clock).listRecipes({ q: 'Chocolate chip cookies' }))[0];
  const gatherings: [number, string, string[]][] = [[220, 'Spring cookout', ['food', 'guests', 'tasks']], [185, 'School picnic potluck', ['food', 'guests']], [97, 'Neighbors potluck', ['food', 'guests', 'tasks']]];
  for (const [n, name, parts] of gatherings) {
    const made = await planning.create({ name, start_day: ago(n), parts });
    await planning.addFood(made.id, { label: n === 220 ? 'Burgers and corn' : 'A dish each' });
    if (n === 97) await planning.addItem(made.id, { kind: 'task', label: 'Borrow folding chairs from the Okafors' });
  }
  // The weeks around the end of the year hold more: a cookie swap, an open house, a wrapping night, and a long break at home.
  const start = lastWith(addDays(c.today, 100), 340);
  for (const first of [start, addDays(start, -364)]) {
    if (first < addDays(c.today, -364)) continue;
    const swap = await planning.create({ name: 'Cookie swap', start_day: addDays(first, 6), parts: ['food', 'guests', 'tasks'] });
    await planning.setWhenWhere(swap.id, { start_time: '14:00', place: 'Our house' });
    if (cookies) await planning.addItem(swap.id, { kind: 'recipe', ref_id: cookies.id, day: addDays(first, 5), meal: 'dinner' });
    for (const label of ['Buy two dozen small boxes', 'Make the sign-up list']) await planning.addItem(swap.id, { kind: 'task', label });
    const house = await planning.create({ name: "Neighbors' open house", start_day: addDays(first, 13), parts: ['food', 'guests'] });
    await planning.setWhenWhere(house.id, { start_time: '16:00', end_time: '19:00', place: 'Our house' });
    await planning.addFood(house.id, { label: 'Cheese and crackers' });
    await planning.addFood(house.id, { label: 'Cider', brought_by: 'The Okafors' });
    await planning.create({ name: 'Gift wrapping night', start_day: addDays(first, 12), parts: ['tasks'] });
    const rest = await planning.create({ name: 'Winter break at home', start_day: addDays(first, 16), end_day: addDays(first, 27), parts: ['tasks', 'food'] });
    for (const label of ['Movie night every other evening', 'One day trip to the lake', 'Clear out the hall closet']) await planning.addItem(rest.id, { kind: 'task', label });
  }
  const club = await planning.create({ name: 'Book club at our house', start_day: addDays(c.today, 30), parts: ['food', 'guests'] });
  await planning.addFood(club.id, { label: 'Soup and bread' });
}

// ---------- the garden, and the money coming in ----------

export async function gardenYear(c: YearContext, ago: Ago): Promise<void> {
  const yard = garden(c.db, c.me, c.clock);
  const plants = await yard.list();
  const find = (name: string) => plants.find((p) => p.name === name)!;
  for (const n of [10, 7, 4]) await yard.water(find('Basil').id, { day: ago(n) });
  for (const n of [14, 10, 6, 2]) await yard.water(find('Okra').id, { day: ago(n) });
  for (const [n, amount] of [[30, 1.2], [20, 1.8], [9, 2.1]] as const) await yard.harvest(find('Collards').id, { day: ago(n), amount, unit: 'lb' });
  await yard.harvest(find('Fig tree').id, { day: ago(150), amount: 4, unit: 'lb', note: 'The birds got the rest' });
  await yard.harvest(find('Fig tree').id, { day: ago(141), amount: 6, unit: 'lb', note: 'Made jam' });
  await yard.harvest(find('Blueberries').id, { day: ago(172), amount: 2.5, unit: 'lb' });
}

export async function moneyYear(c: YearContext, ago: Ago, rng: Rng): Promise<void> {
  const plan = budget(c.db, c.me, c.clock);
  await plan.addIncome({ name: 'Side work', cents: 45_000, every: 'monthly', start_day: ago(330) });
  await plan.addBill({ name: 'Phones', cents: 11_000, every_n: 1, every_unit: 'month', first_due: addDays(c.today, 17), autopay: true });
  await plan.addBill({ name: 'Renter insurance', cents: 14_400, every_n: 1, every_unit: 'year', first_due: addDays(c.today, 140) });
  const fund = await plan.addGoal({ name: 'Emergency fund', target_cents: 300_000 });
  for (let n = 320; n >= 20; n -= 30) await plan.putAside(fund.id, { day: ago(n), cents: rng.between(8_000, 15_000) });
  const trip = await plan.addGoal({ name: 'Next summer, a week away', target_cents: 120_000, by_day: addDays(c.today, 200) });
  for (const n of [90, 60, 30]) await plan.putAside(trip.id, { day: ago(n), cents: 10_000 });
}
