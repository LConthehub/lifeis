/**
 * The addresses for wishlists (/api/wishlist): one list for each person in the household, for gifts spotted in a store.
 * Adults only (kinds.ts), and never reached by an API key (apiReach.ts). What they do is core/'s wishlist.ts, which keeps a
 * gift hidden from the person it is for; this reads what was sent and passes it on.
 */
import { wishlist, type Db } from '../../core/src/index.ts';
import { notUnderstood, read, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);
const sent = (c: Context, name: string) => Object.hasOwn(c.body, name);

export function wishlistRoutes(db: Db): Route[] {
  const mine = (c: Context) => wishlist(db, c.user.id, c.clock);
  return [
    ['GET', at('wishlist'), async (c) => ({ json: await mine(c).view() })],
    ['POST', at('wishlist'), async (c) => ({
      status: 201,
      json: await mine(c).add({
        user_id: read.maybeWhole(c.body, 'for_user'), member_id: read.maybeWhole(c.body, 'for_member'), label: read.maybeText(c.body, 'label'),
        cents: read.maybeWhole(c.body, 'cents'), store: read.maybeText(c.body, 'store'), sale_until: read.maybeText(c.body, 'sale_until'),
      }),
    })],
    ['PUT', at('wishlist/:id'), async (c) => {
      if (!['label', 'cents', 'store', 'sale_until'].some((n) => sent(c, n))) throw notUnderstood('sale_until');
      return {
        json: await mine(c).change(c.id, {
          ...(sent(c, 'label') ? { label: read.maybeText(c.body, 'label') } : {}), ...(sent(c, 'cents') ? { cents: read.maybeWhole(c.body, 'cents') } : {}),
          ...(sent(c, 'store') ? { store: read.maybeText(c.body, 'store') } : {}), ...(sent(c, 'sale_until') ? { sale_until: read.maybeText(c.body, 'sale_until') } : {}),
        }),
      };
    }],
    ['DELETE', at('wishlist/:id'), async (c) => ({ json: await mine(c).remove(c.id) })],
  ];
}
