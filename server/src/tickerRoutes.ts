/**
 * The ticker under the top bar (/api/ticker): a person's own switch, whether the front-page tip is dealt with, and the
 * few lines it scrolls. What the lines are made of is core/'s ticker.ts. Each sign-in is given only the parts it
 * already reaches (kinds.ts): an adult all three, a kid the meals, prep and pantry the family shares, a helper none.
 */
import { featuresOff, prep, remembered, ticker, tickerLines, type Db, type TickerReach } from '../../core/src/index.ts';
import { addDays } from '../../core/src/small.ts';
import { read, type Context, type Route } from './http.ts';

const reachOf = (kind: string): TickerReach => (kind === 'helper' ? { meals: false, reminders: false, pantry: false } : { meals: true, reminders: true, pantry: true });

async function answer(db: Db, c: Context) {
  // One memory for this answer: the person's settings, and the household's, are each read in one question (db.ts).
  const q = remembered(db);
  const reach = reachOf(c.user.kind);
  // A section the household turned off adds nothing to the ticker (features.ts).
  const off = await featuresOff(q);
  if (off.includes('meals')) reach.meals = false;
  if (off.includes('pantry')) reach.pantry = false;
  const available = reach.meals || reach.reminders || reach.pantry;
  const state = await ticker(q, c.user.id).state();
  let lines: string[] = [];
  if (available && state.on) {
    const mine = prep(q, c.user.id, c.clock);
    const now = await mine.localNow();
    lines = tickerLines({
      today: now.day, time: now.time, say: state.say,
      meals: reach.meals ? await c.kitchen.listPlan(now.day, 7) : [],
      prep: reach.reminders ? await mine.due(now.day, addDays(now.day, 1)) : [],
      low: reach.pantry ? (await c.kitchen.listPantry()).low : [],
    }, reach);
  }
  return { available, on: state.on, tip_done: state.tip_done, say: state.say, lines };
}

export function tickerRoutes(db: Db): Route[] {
  return [
    ['GET', /^\/api\/ticker$/, async (c) => ({ json: await answer(db, c) })],
    ['PUT', /^\/api\/ticker$/, async (c) => {
      await ticker(db, c.user.id).set({
        ...(Object.hasOwn(c.body, 'on') ? { on: read.yesNo(c.body, 'on') } : {}),
        ...(Object.hasOwn(c.body, 'tip_done') ? { tip_done: read.yesNo(c.body, 'tip_done') } : {}),
        ...(Object.hasOwn(c.body, 'say') ? { say: read.yesNo(c.body, 'say') } : {}),
      });
      return { json: await answer(db, c) };
    }],
  ];
}
