/**
 * The addresses for the next-trip list and for putting cold food last on the grocery list (/api/kitchen/next-trip and
 * /api/kitchen/cold-last). They belong to the kitchen, so they stay free. What they do is core/'s nextTrip.ts and
 * coldLast.ts; this reads what was sent and passes it on. The sale days read from the savings book are in /api/shopping.
 */
import { nextTrip, type Db } from '../../core/src/index.ts';
import { notUnderstood, read, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/kitchen/${path.replaceAll(':id', ID)}$`);
const sent = (c: Context, name: string) => Object.hasOwn(c.body, name);

export function nextTripRoutes(db: Db): Route[] {
  const mine = (c: Context) => nextTrip(db, c.user.id, c.clock);
  return [
    ['GET', at('next-trip'), async (c) => ({ json: await mine(c).view() })],
    // A line of today's list moves here (grocery_id), or something typed is put here (label). The day its sale ends is optional.
    ['POST', at('next-trip'), async (c) => ({
      status: 201,
      json: await mine(c).add({ grocery_id: read.maybeWhole(c.body, 'grocery_id'), label: read.maybeText(c.body, 'label'), sale_until: read.maybeText(c.body, 'sale_until') }),
    })],
    ['PUT', at('next-trip/:id'), async (c) => {
      if (!sent(c, 'sale_until')) throw notUnderstood('sale_until');
      return { json: await mine(c).setSale(c.id, read.maybeText(c.body, 'sale_until')) };
    }],
    ['POST', at('next-trip/:id/now'), async (c) => ({ json: await mine(c).bringNow(c.id) })],
    ['DELETE', at('next-trip/:id'), async (c) => ({ json: await mine(c).remove(c.id) })],
    ['PUT', at('cold-last'), async (c) => ({ json: await mine(c).setColdLast(read.yesNo(c.body, 'on')) })],
  ];
}
