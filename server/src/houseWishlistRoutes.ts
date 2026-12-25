/**
 * The addresses for the house wishlist (/api/house-wishlist): what the household wants for the house, one list for everyone.
 * Adults and kids (kinds.ts); a kid changes only what they added, which core/'s houseWishlist.ts holds. Its deletes go to the
 * trash (trashRoutes.ts). It is in no part an API key or a webhook reaches.
 */
import { houseWishlist, type Db } from '../../core/src/index.ts';
import { notUnderstood, read, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);
const sent = (c: Context, name: string) => Object.hasOwn(c.body, name);

export function houseWishlistRoutes(db: Db): Route[] {
  const mine = (c: Context) => houseWishlist(db, c.user.id, c.clock);
  const words = (c: Context) => ({
    ...(sent(c, 'label') ? { label: read.maybeText(c.body, 'label') } : {}), ...(sent(c, 'cents') ? { cents: read.maybeWhole(c.body, 'cents') } : {}),
    ...(sent(c, 'store') ? { store: read.maybeText(c.body, 'store') } : {}), ...(sent(c, 'link') ? { link: read.maybeText(c.body, 'link') } : {}),
    ...(sent(c, 'note') ? { note: read.maybeText(c.body, 'note') } : {}),
  });
  return [
    ['GET', at('house-wishlist'), async (c) => ({ json: await mine(c).view() })],
    ['POST', at('house-wishlist'), async (c) => ({ status: 201, json: await mine(c).add(words(c)) })],
    ['PUT', at('house-wishlist/:id'), async (c) => {
      if (!['label', 'cents', 'store', 'link', 'note', 'bought', 'item_id'].some((n) => sent(c, n))) throw notUnderstood('label');
      return {
        json: await mine(c).change(c.id, {
          ...words(c), ...(sent(c, 'bought') ? { bought: read.yesNo(c.body, 'bought') } : {}), ...(sent(c, 'item_id') ? { item_id: read.maybeWhole(c.body, 'item_id') } : {}),
        }),
      };
    }],
    ['DELETE', at('house-wishlist/:id'), async (c) => ({ json: await mine(c).remove(c.id) })],
  ];
}
