/**
 * The addresses for nutrition from ingredients (/api/kitchen/nutrition/...): a recipe's numbers, a few recipes'
 * calories and protein for the week, the food table's search, and the person's own matches. What they do is
 * core/'s nutrition.ts. The phone app answers the same addresses on the device, through everydayRoutes.
 *
 * Nothing here reaches outside: the food table ships inside Life Is.
 *
 * Who may do what: any sign-in that sees a recipe may read its numbers (kinds.ts: a kid reads the kitchen). Only an
 * adult may pick a match or leave a food out, because those change the numbers for everyone who cooks it.
 * Part of the unlock (core/ access.ts): reading is free like all reading; a change starts the trial.
 */
import { nutrition, type Db } from '../../core/src/index.ts';
import { notUnderstood, read, Refusal, type Context, type Route } from './http.ts';

const ID = '([0-9]{1,15})';
const TEXT = 'This part is for adults.';

export function nutritionRoutes(db: Db): Route[] {
  const mine = (c: Context) => nutrition(db, c.user.id, c.clock);
  const adult = (c: Context) => { if (c.user.kind !== 'adult') throw new Refusal(403, TEXT); };
  return [
    ['GET', new RegExp(`^/api/kitchen/nutrition/recipes/${ID}$`), async (c) => ({ json: await mine(c).recipe(c.id) })],
    // ?ids=1,2,3: calories and protein for one serving of each (at most 100), for the week's meals.
    ['GET', /^\/api\/kitchen\/nutrition\/recipes$/, async (c) => {
      const text = c.query.get('ids') ?? '';
      if (!/^[0-9]{1,15}(,[0-9]{1,15}){0,99}$/.test(text)) throw notUnderstood('ids');
      return { json: await mine(c).recipes(text.split(',').map(Number)) };
    }],
    ['GET', /^\/api\/kitchen\/nutrition\/search$/, async (c) => ({ json: mine(c).search(c.query.get('q') ?? '') })],
    ['GET', new RegExp(`^/api/kitchen/nutrition/foods/${ID}$`), async (c) => ({ json: mine(c).food(c.id) })],
    // The person's match for one of their foods (the id is the food's): a USDA food, or null for "none of these".
    ['PUT', new RegExp(`^/api/kitchen/nutrition/matches/${ID}$`), async (c) => {
      adult(c);
      if (!('usda_id' in c.body)) throw notUnderstood('usda_id');
      return { json: await mine(c).setMatch(c.id, { usda_id: read.maybeWhole(c.body, 'usda_id') }) };
    }],
    ['DELETE', new RegExp(`^/api/kitchen/nutrition/matches/${ID}$`), async (c) => { adult(c); return { json: await mine(c).clearMatch(c.id) }; }],
    // Leave a food out of this recipe's numbers, or count it again: { ingredient_id, out }.
    ['PUT', new RegExp(`^/api/kitchen/nutrition/recipes/${ID}/leave-out$`), async (c) => {
      adult(c);
      const food = read.maybeWhole(c.body, 'ingredient_id');
      if (food === null) throw notUnderstood('ingredient_id');
      return { json: await mine(c).leaveOut(c.id, food, read.yesNo(c.body, 'out')) };
    }],
  ];
}
