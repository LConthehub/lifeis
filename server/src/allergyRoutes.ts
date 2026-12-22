/**
 * The addresses for the allergy label check and swaps (/api/kitchen/allergies). What they do is core/'s allergens.ts;
 * this reads what was sent and passes it on. A kid or helper may only look (kinds.ts); an adult changes the lists.
 */
import { allergies, type Db } from '../../core/src/index.ts';
import { read, type Context, type Route } from './http.ts';

const ID = '([0-9]{1,15})';
const at = (path: string) => new RegExp(`^/api/kitchen/allergies${path.replaceAll(':id', ID)}$`);

export function allergyRoutes(db: Db): Route[] {
  const mine = (c: Context) => allergies(db, c.user.id, c.clock);
  return [
    ['GET', at(''), async (c) => ({ json: await mine(c).setup() })],
    ['PUT', at('/watch'), async (c) => ({ json: await mine(c).watch(read.text(c.body, 'allergen'), read.yesNo(c.body, 'on'), read.maybeText(c.body, 'person')) })],
    ['POST', at('/words'), async (c) => ({ status: 201, json: await mine(c).addWord(read.text(c.body, 'allergen'), read.text(c.body, 'word')) })],
    ['DELETE', at('/words/:id'), async (c) => ({ json: await mine(c).removeWord(c.id) })],
    ['PUT', at('/swaps'), async (c) => ({ json: await mine(c).setSwap(read.text(c.body, 'allergen'), read.text(c.body, 'word'), read.maybeText(c.body, 'swap')) })],
    ['POST', at('/swaps/reset'), async (c) => ({ json: await mine(c).resetSwap(read.text(c.body, 'allergen'), read.text(c.body, 'word')) })],
    ['POST', at('/meals'), async (c) => ({ json: await mine(c).textFlags(read.texts(c.body, 'texts')) })],
    ['GET', at('/recipes'), async (c) => ({ json: await mine(c).recipeIds() })],
    ['GET', at('/recipes/:id'), async (c) => ({ json: await mine(c).recipe(c.id) })],
    ['GET', at('/status'), async (c) => {
      const status = await mine(c).status();
      // The text read off a label is kept for adults.
      return { json: c.user.kind === 'adult' ? status : { ...status, foods: status.foods.map((f) => ({ ...f, text: null })) } };
    }],
    ['POST', at('/check'), async (c) => ({ json: await mine(c).check(read.text(c.body, 'text'), read.maybeWhole(c.body, 'ingredient_id')) })],
  ];
}
