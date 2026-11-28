/**
 * Fills the demo household's year: what the family ate, bought, read, did and kept up with over the last 12 months,
 * and a few months of plans ahead. See demoYear.ts for why it is all worked out from today and a fixed seed.
 */
import { kitchen, media, money } from '../../core/src/index.ts';
import { addDays } from '../../core/src/small.ts';
import { bigSeason, pastTrips, SAMPLE_RECIPES, seeded, SHELVES, type Ago, type Away, type Factor, type Rng, type YearContext } from './demoYear.ts';
import { calendarYear, gardenYear, moneyYear, plansYear, projectsYear, tripsYear } from './demoYearLife.ts';
import { healthYear, jottingsYear, medicinesYear, petsYear, rentYear, routinesYear, splitsAndPots, upkeepYear } from './demoYearHome.ts';

const cents = (dollars: number) => Math.round(dollars * 100);

export async function fillYear(c: YearContext): Promise<void> {
  const { db, me, today, clock } = c;
  const rng = seeded(20260101);
  const ago = (n: number) => addDays(today, -n);
  const trips = pastTrips(today);
  const away = (day: string) => [trips.spot, trips.beach, trips.deer, trips.springBreak].some((t) => day >= t.day && day <= t.end);
  // Each week is busy, slow or ordinary, drawn once so the year has a shape: weeks of 1.0 are usual.
  const weekFactor = Array.from({ length: 54 }, () => rng.pick([0.45, 0.6, 0.8, 1, 1, 1, 1, 1.2, 1.4, 1.7]));
  const factor = (daysAgo: number) => weekFactor[Math.floor(daysAgo / 7)]!;

  const timed = async (name: string, step: () => Promise<void>) => { const t = Date.now(); await step(); if (process.env.DEMO_TIMING) console.log('  year:', name, Date.now() - t, 'ms'); };
  await timed('meals', () => recipesAndMeals(c, rng, ago, away, factor));
  await timed('collection', () => collection(c, rng, ago));
  await timed('spending', () => spending(c, rng, ago, away, factor));
  await timed('upkeep', () => upkeepYear(c, rng, ago, away));
  await timed('routines', () => routinesYear(c, rng, ago, away, factor));
  await timed('medicines', () => medicinesYear(c, rng, ago, away));
  await timed('pets', () => petsYear(c, rng, ago));
  await timed('checkups', () => healthYear(c, ago));
  await timed('jottings', () => jottingsYear(c, ago));
  await timed('splits and pots', () => splitsAndPots(c, ago));
  await timed('lease', () => rentYear(c, ago));
  await timed('trips', () => tripsYear(c));
  await timed('projects', () => projectsYear(c, ago));
  await timed('calendar', () => calendarYear(c, ago));
  await timed('plans', () => plansYear(c, ago));
  await timed('garden', () => gardenYear(c, ago));
  await timed('money', () => moneyYear(c, ago, rng));
}


// ---------- eating ----------

async function recipesAndMeals(c: YearContext, rng: Rng, ago: Ago, away: Away, factor: Factor): Promise<void> {
  const k = kitchen(c.db, c.me, c.clock);
  const made = [];
  for (const r of SAMPLE_RECIPES) made.push(await k.createRecipe(r));
  const tagOf = (i: number) => SAMPLE_RECIPES[i]!.tags[0]!;
  const dinners = made.filter((_, i) => !/breakfast|baking|side|dessert/.test(tagOf(i)));
  const breakfasts = made.filter((_, i) => tagOf(i) === 'breakfast');
  let turn = 0;
  for (let i = 364; i >= 1; i -= 1) {
    const day = ago(i);
    if (away(day)) continue;
    // Busy weeks mean takeout and leftovers, so fewer dinners are written down; slow weeks have more.
    if (rng.chance(0.55 / Math.max(0.6, factor(i) ** 0.5))) {
      await k.addPlan({ day, meal: 'dinner', recipe_id: dinners[turn % dinners.length]!.id });
      turn += rng.between(1, 4);
    }
    if (breakfasts.length && rng.chance(0.12)) await k.addPlan({ day, meal: 'breakfast', recipe_id: rng.pick(breakfasts).id });
  }
  // A few more dinners ahead of today (the days after the three the demo already has).
  for (const [offset, at] of [[3, 0], [4, 7], [5, 13], [6, 21], [8, 30]] as const) await k.addPlan({ day: addDays(c.today, offset), meal: 'dinner', recipe_id: dinners[at]!.id });
}

// ---------- the collection ----------

async function collection(c: YearContext, rng: Rng, ago: Ago): Promise<void> {
  const shelf = media(c.db, c.me, c.clock);
  const formats: Record<string, string[]> = { book: ['Paperback', 'Paperback', 'Hardcover', 'eBook', 'Audiobook'], film: ['DVD', 'DVD', 'Blu-ray', 'Digital'], music: ['Vinyl', 'CD', 'CD', 'Digital'], game: ['Board game'], show: ['DVD', 'Digital'] };
  const homes = [c.places.living!, c.places.living!, c.places.bookshelf!, c.places.kitchen!];
  const made: { id: number; type: string }[] = [];
  for (const [type, list] of Object.entries(SHELVES)) {
    for (const [title, creator, year] of list) {
      const game = type === 'game' && (creator === 'Nintendo' || creator === 'ConcernedApe');
      const created = await shelf.create({ type, title, creator: creator || null, year: Number(year) },
        { format: game ? 'Disc' : rng.pick(formats[type]!), place_id: type === 'book' ? c.places.bookshelf! : rng.pick(homes) });
      made.push({ id: created.id, type });
    }
  }
  // The year's reading, watching and listening: some of it written down with the day, some starred.
  const logged = made.filter((m) => m.type !== 'game' || rng.chance(0.4));
  for (let n = 0; n < 70; n += 1) {
    const m = rng.pick(logged);
    await shelf.log(m.id, { day: ago(rng.between(2, 360)), note: rng.chance(0.2) ? rng.pick(['Family night', 'On a rainy day', 'Hank picked it', 'Loretta picked it', 'Second time through']) : null });
  }
  for (let n = 0; n < 40; n += 1) await shelf.rate(rng.pick(made).id, rng.pick([3, 3.5, 4, 4, 4.5, 5]));
}

// ---------- spending ----------

const STORES = ['Food Lion', 'Harris Teeter', 'Costco', 'Aldi', 'Farmers market', 'Food Lion', 'Harris Teeter'];
const FUN = ['Movie night', 'Bowling', 'Ice cream', 'Mini golf', 'Pizza out', 'Arcade', 'Used bookstore', 'Pancake breakfast', 'Skating rink'];
const HOUSE = ['Hardware store', 'Light bulbs', 'Trash bags', 'Paint and brushes', 'Cleaning supplies', 'Plumber, small repair', 'Garden center'];

async function spending(c: YearContext, rng: Rng, ago: Ago, away: Away, factor: Factor): Promise<void> {
  const spend = money(c.db, c.me, c.clock);
  const cats = Object.fromEntries((await spend.month()).categories.map((x: { name: string; id: number }) => [x.name, x.id]));
  const car = (await spend.addCategory({ name: 'Car', monthly_cents: cents(160) })).id;
  const kids = (await spend.addCategory({ name: 'Kids', monthly_cents: cents(120) })).id;
  const health = (await spend.addCategory({ name: 'Health', monthly_cents: cents(80) })).id;
  const gifts = (await spend.addCategory({ name: 'Gifts', monthly_cents: cents(50) })).id;
  for (let i = 364; i >= 1; i -= 1) {
    const day = ago(i);
    const big = bigSeason(day);
    const gone = away(day);
    const busy = factor(i);
    // Groceries: about two trips a week, more and bigger in the busy weeks and at the end of the year; none while away.
    if (!gone && rng.chance(0.3 * Math.min(1.6, busy))) {
      const base = rng.between(3800, 15500);
      await spend.addEntry({ label: rng.pick(STORES), cents: Math.round(base * (big ? 1.5 : 1) * Math.min(1.3, 0.8 + busy / 4)), category_id: cats.Groceries, day });
    }
    if (rng.chance(0.085)) await spend.addEntry({ label: rng.pick(HOUSE), cents: rng.between(900, 9800), category_id: cats.House, day });
    if (rng.chance(0.1 * Math.min(1.5, busy))) await spend.addEntry({ label: rng.pick(FUN), cents: rng.between(1200, 7400) * (gone ? 2 : 1), category_id: cats.Fun, day });
    if (rng.chance(0.07)) await spend.addEntry({ label: 'Gas', cents: rng.between(3200, 6400), category_id: car, day });
    if (rng.chance(0.012)) await spend.addEntry({ label: rng.pick(['Oil change', 'New wiper blades', 'Tire rotation', 'Car wash']), cents: rng.between(1800, 8900), category_id: car, day });
    if (rng.chance(0.045)) await spend.addEntry({ label: rng.pick(['Pharmacy', 'Doctor copay', 'Dentist copay', 'Eye drops']), cents: rng.between(1000, 6500), category_id: health, day });
    if (rng.chance(0.04)) await spend.addEntry({ label: rng.pick(['School supplies', 'Sneakers', 'Field trip', 'Team fees', 'Lunch account']), cents: rng.between(900, 5800), category_id: kids, day });
    if (big && rng.chance(0.4)) await spend.addEntry({ label: rng.pick(['A scarf for Maya', 'Chess clock', 'Photo book', 'Board game for the kids', 'Wrapping paper and cards', 'Candles', 'Mittens', 'Puzzle']), cents: rng.between(1500, 9800), category_id: gifts, day });
    if (big && rng.chance(0.15)) await spend.addEntry({ label: rng.pick(['Cookie ingredients', 'Extra groceries for company', 'Tree lights, a spare string']), cents: rng.between(1800, 7200), category_id: cats.House, day });
  }
}
