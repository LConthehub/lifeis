/**
 * The addresses for nutrition from ingredients (/api/kitchen/nutrition/...): a recipe's numbers, a few recipes'
 * calories and protein for the week, the food table's search, the person's own matches (a USDA food, numbers
 * from a label, or one of their recipes), and so much of one of their foods ("weigh a single food"). What they do
 * is core/'s nutrition.ts. The phone app answers the same addresses on the device, through everydayRoutes.
 *
 * Nothing here reaches outside: the food table ships inside Life Is. An API key reaches these as part of
 * "recipes" (webhooks.ts), so Pole & Strength or a script can read a recipe's numbers with a recipes key.
 *
 * Who may do what: any sign-in that sees a recipe may read its numbers (kinds.ts: a kid reads the kitchen). Only an
 * adult may pick a match or leave a food out, because those change the numbers for everyone who cooks it.
 * Part of the unlock (core/ access.ts): reading is free like all reading; a change starts the trial.
 */
import { LABEL_NUMBERS, nutrition, type Db, type FoodMatchInput, type LabelInput } from '../../core/src/index.ts';
import { notUnderstood, read, Refusal, type Body, type Context, type Route } from './http.ts';

const ID = '([0-9]{1,15})';
const TEXT = 'This part is for adults.';

export function nutritionRoutes(db: Db): Route[] {
  const mine = (c: Context) => nutrition(db, c.user.id, c.clock);
  const adult = (c: Context) => { if (c.user.kind !== 'adult') throw new Refusal(403, TEXT); };
  return [
    ['GET', new RegExp(`^/api/kitchen/nutrition/recipes/${ID}$`), async (c) => ({ json: await mine(c).recipe(c.id) })],
    // ?ids=1,2,3: calories and protein for one serving of each (at most 100), for the week's meals and other apps.
    ['GET', /^\/api\/kitchen\/nutrition\/recipes$/, async (c) => {
      const text = c.query.get('ids') ?? '';
      if (!/^[0-9]{1,15}(,[0-9]{1,15}){0,99}$/.test(text)) throw notUnderstood('ids');
      return { json: await mine(c).recipes(text.split(',').map(Number)) };
    }],
    ['GET', /^\/api\/kitchen\/nutrition\/search$/, async (c) => ({ json: mine(c).search(c.query.get('q') ?? '') })],
    ['GET', new RegExp(`^/api/kitchen/nutrition/foods/${ID}$`), async (c) => ({ json: mine(c).food(c.id) })],
    // What one of the person's foods is counted as, and so much of it: ?quantity=150&unit=g.
    ['GET', new RegExp(`^/api/kitchen/nutrition/ingredients/${ID}$`), async (c) => {
      const said = c.query.get('quantity');
      const quantity = said === null || said === '' ? null : Number(said);
      if (quantity !== null && !(quantity > 0 && quantity < 1e6)) throw notUnderstood('quantity');
      return { json: await mine(c).ingredient(c.id, quantity, (c.query.get('unit') ?? '').slice(0, 30) || null) };
    }],
    ['GET', new RegExp(`^/api/kitchen/nutrition/matches/${ID}$`), async (c) => ({ json: await mine(c).match(c.id) })],
    // The person's match for one of their foods (the id is the food's): { usda_id } (null for "none of these"),
    // { recipe_id, makes_quantity, makes_unit }, or { label: { name, serving_quantity, serving_unit, serving_grams, values } }.
    ['PUT', new RegExp(`^/api/kitchen/nutrition/matches/${ID}$`), async (c) => {
      adult(c);
      return { json: await mine(c).setMatch(c.id, matchFrom(c.body)) };
    }],
    ['DELETE', new RegExp(`^/api/kitchen/nutrition/matches/${ID}$`), async (c) => { adult(c); return { json: await mine(c).clearMatch(c.id) }; }],
    // A label's words (typed, or read from a photo on the device) into the fields to check. Nothing is saved.
    ['POST', /^\/api\/kitchen\/nutrition\/read-label$/, async (c) => ({ json: mine(c).readLabel(read.text(c.body, 'text')) })],
    // Leave a food out of this recipe's numbers, or count it again: { ingredient_id, out }.
    ['PUT', new RegExp(`^/api/kitchen/nutrition/recipes/${ID}/leave-out$`), async (c) => {
      adult(c);
      const food = read.maybeWhole(c.body, 'ingredient_id');
      if (food === null) throw notUnderstood('ingredient_id');
      return { json: await mine(c).leaveOut(c.id, food, read.yesNo(c.body, 'out')) };
    }],
  ];
}

/** What was sent for a match, read strictly: a wrong kind of value is a 422, never quietly dropped. */
function matchFrom(body: Body): FoodMatchInput {
  if (body.label !== undefined && body.label !== null) {
    const label = read.record(body, 'label') as Body;
    const values = read.record(label, 'values') as Body;
    const out: LabelInput = {
      name: read.maybeText(label, 'name'), serving_quantity: read.maybeNumber(label, 'serving_quantity'), serving_unit: read.maybeText(label, 'serving_unit'),
      serving_grams: read.maybeNumber(label, 'serving_grams'), values: {},
    };
    for (const key of LABEL_NUMBERS) out.values![key] = read.maybeNumber(values, key);
    return { label: out };
  }
  if (body.recipe_id !== undefined && body.recipe_id !== null) {
    return { recipe_id: read.maybeWhole(body, 'recipe_id'), makes_quantity: read.maybeNumber(body, 'makes_quantity'), makes_unit: read.maybeText(body, 'makes_unit') };
  }
  if (!('usda_id' in body)) throw notUnderstood('usda_id');
  return { usda_id: read.maybeWhole(body, 'usda_id') };
}
