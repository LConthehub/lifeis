/**
 * The addresses for "Plan 2 weeks" (/api/kitchen/two-weeks). What they do is core/'s twoWeeks.ts. For adults only
 * (kinds.ts). Nothing is written except by "put", which only adds dinners to days that have none.
 */
import { twoWeeks, type Db } from '../../core/src/index.ts';
import { queryNumber, read, type Route } from './http.ts';

export function twoWeekRoutes(db: Db): Route[] {
  return [
    ['GET', /^\/api\/kitchen\/two-weeks$/, async (c) => ({ json: await twoWeeks(db, c.user.id, c.clock).picker(c.query.get('start'), queryNumber(c.query, 'days')) })],
    ['POST', /^\/api\/kitchen\/two-weeks\/gaps$/, async (c) => ({ json: await twoWeeks(db, c.user.id, c.clock).gaps(read.wholes(c.body, 'recipe_ids')) })],
    ['POST', /^\/api\/kitchen\/two-weeks\/put$/, async (c) => ({
      json: await twoWeeks(db, c.user.id, c.clock).put(read.records(c.body, 'dinners').map((d) => ({
        day: read.text(d, 'day'), recipe_id: read.maybeWhole(d, 'recipe_id'), title: read.maybeText(d, 'title'),
      }))),
    })],
  ];
}
