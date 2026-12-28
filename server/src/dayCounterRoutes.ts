/**
 * The addresses for day counts (/api/day-counters): how long since a day, or until one. What they do is core/'s dayCounters.ts.
 * Adults add and change; a kid only looks at the shared ones (kinds.ts). A delete goes to the trash (trashRoutes.ts). It is in no
 * part an API key or a webhook reaches.
 */
import { dayCounters, type Db } from '../../core/src/index.ts';
import { read, type Body, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

const counterFrom = (body: Body) => ({
  name: read.text(body, 'name'), day: read.text(body, 'day'),
  // Left out: just for the person (a new one) or as it was (a change).
  ...(Object.hasOwn(body, 'just_me') ? { just_me: read.yesNo(body, 'just_me') } : {}),
});

export function dayCounterRoutes(db: Db): Route[] {
  const mine = (c: Context) => dayCounters(db, c.user.id, c.clock);
  return [
    ['GET', at('day-counters'), async (c) => ({ json: await mine(c).view() })],
    ['POST', at('day-counters'), async (c) => ({ status: 201, json: await mine(c).add(counterFrom(c.body)) })],
    ['PUT', at('day-counters/:id'), async (c) => ({ json: await mine(c).change(c.id, counterFrom(c.body)) })],
    ['DELETE', at('day-counters/:id'), async (c) => (await mine(c).remove(c.id), { status: 204 })],
    ['POST', at('day-counters/:id/again'), async (c) => ({ json: await mine(c).again(c.id) })],
    ['DELETE', at('day-counters/:id/again'), async (c) => ({ json: await mine(c).undoAgain(c.id) })],
  ];
}
