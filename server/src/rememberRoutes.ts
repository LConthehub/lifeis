/**
 * The addresses for a home that remembers: the story of one thing, recipe, project, plan or pet (core/'s story.ts), and
 * looking back at a day, at today's date in earlier years, and at a year (core/'s lookBack.ts). Each answers only for the
 * signed-in person, with what that person can already see on the pages themselves. Nothing is looked up or sent anywhere.
 * An API key reaches none of them: they are in no part a key can be given. Nor does a kid or a helper sign-in (kinds.ts).
 */
import { lookBack, storyOf, TIE_KINDS, type Db } from '../../core/src/index.ts';
import type { Route } from './http.ts';

const ID = '([0-9]{1,15})';

export function rememberRoutes(db: Db): Route[] {
  return [
    // /api/story/thing/12: the kind is the third part of the address, the id the last.
    // /api/look-back?day=2045-03-05: that one day. /api/look-back/today: today's date in earlier years (?short=1 for Home).
    ['GET', /^\/api\/look-back$/, async (c) => ({ json: await lookBack(db, c.user.id, c.clock).day(c.query.get('day')) })],
    ['GET', /^\/api\/look-back\/today$/, async (c) => ({ json: await lookBack(db, c.user.id, c.clock).sameDay(c.query.get('short') === '1') })],
    ['GET', new RegExp(`^/api/look-back/year/${ID}$`), async (c) => ({ json: await lookBack(db, c.user.id, c.clock).year(c.id) })],
    ['GET', new RegExp(`^/api/story/(?:${TIE_KINDS.join('|')})/${ID}$`), async (c) => ({ json: await storyOf(db, c.user.id, c.path.split('/')[3], c.id, c.clock) })],
  ];
}
