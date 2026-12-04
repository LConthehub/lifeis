/**
 * The addresses for cooking mode (/api/cooking/recipes and /api/cooking/places): what each step of a recipe uses,
 * a person's own fix for a step, their place in a dish, and the note for next time. What they do is core/'s
 * cookingMode.ts. The phone app answers the same addresses on the device, through everydayRoutes.
 *
 * Who may do what: any sign-in may read a recipe's steps with their amounts and keep their own place. Only an
 * adult may save or clear a step's fix, or add a note to a recipe, because those change the recipe for everyone
 * who cooks it. kinds.ts says the same before an address is looked at; the checks here are the second lock.
 * A recipe a person may not see is "not here" to them, for every address below.
 */
import { cookingMode, type Db } from '../../core/src/index.ts';
import { queryNumber, read, Refusal, type Context, type Route } from './http.ts';

const ID = '([0-9]{1,15})';
const STEP = '([0-9]{1,15})';
const TEXT = 'This part is for adults.';

export function cookingModeRoutes(db: Db): Route[] {
  const mine = (c: Context) => cookingMode(db, c.user.id, c.clock);
  const adult = (c: Context) => { if (c.user.kind !== 'adult') throw new Refusal(403, TEXT); };
  /** The step's number in the address: .../recipes/12/steps/3/fix. */
  const stepIn = (c: Context) => Number(/\/steps\/([0-9]+)\/fix$/.exec(c.path)![1]);
  const usesFrom = (c: Context) => read.records(c.body, 'uses').map((one) => ({ name: read.text(one, 'name'), amount: read.maybeText(one, 'amount') }));
  return [
    // Each step with the ingredients it uses and how much, for ?servings=N (the recipe's own when left out).
    ['GET', new RegExp(`^/api/cooking/recipes/${ID}/steps$`), async (c) => ({ json: await mine(c).stepAmounts(c.id, queryNumber(c.query, 'servings')) })],
    ['PUT', new RegExp(`^/api/cooking/recipes/${ID}/steps/${STEP}/fix$`), async (c) => { adult(c); return { json: await mine(c).fixStep(c.id, stepIn(c), usesFrom(c)) }; }],
    ['DELETE', new RegExp(`^/api/cooking/recipes/${ID}/steps/${STEP}/fix$`), async (c) => { adult(c); return { json: await mine(c).clearFix(c.id, stepIn(c)) }; }],
    ['POST', new RegExp(`^/api/cooking/recipes/${ID}/note$`), async (c) => { adult(c); return { status: 201, json: await mine(c).addNote(c.id, read.text(c.body, 'note')) }; }],

    // The person's own places: every dish they have open, and one dish.
    ['GET', /^\/api\/cooking\/places$/, async (c) => ({ json: await mine(c).listPlaces() })],
    ['GET', new RegExp(`^/api/cooking/places/${ID}$`), async (c) => ({ json: { place: await mine(c).getPlace(c.id) } })],
    ['PUT', new RegExp(`^/api/cooking/places/${ID}$`), async (c) => ({
      json: await mine(c).savePlace(c.id, {
        step: read.maybeWhole(c.body, 'step'), servings: read.maybeNumber(c.body, 'servings'),
        checked_ingredients: read.wholes(c.body, 'checked_ingredients'), checked_steps: read.wholes(c.body, 'checked_steps'),
        meal_plan_id: read.maybeWhole(c.body, 'meal_plan_id'), updated_at: read.text(c.body, 'updated_at'),
      }),
    })],
    ['DELETE', new RegExp(`^/api/cooking/places/${ID}$`), async (c) => (await mine(c).clearPlace(c.id), { status: 204 })],
    // Done cooking: forgets this dish only. A note for next time, when sent, is added to the recipe (adults only).
    ['POST', new RegExp(`^/api/cooking/places/${ID}/done$`), async (c) => {
      const note = read.maybeText(c.body, 'note');
      if (note?.trim()) adult(c);
      return { json: await mine(c).finish(c.id, note) };
    }],
  ];
}
