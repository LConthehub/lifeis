/**
 * SNAP tags: a small mark on a grocery line or a pantry food that says whether it usually counts for SNAP / EBT.
 *
 * Off until a person in charge turns it on (one setting for the whole household). Nothing is looked up or sent anywhere:
 * the tag comes from a short list of rules written here, from the USDA's general rules on food types. Food for home
 * preparation counts. Hot prepared food, alcohol, tobacco, vitamins and supplements, and things that are not food (paper
 * goods, cleaning, pet food, hygiene) do not. A food the rules can't place gets no tag: "not sure" is never a guess.
 *
 * Only a hand fix is kept: `ingredients.snap` is 'yes' or 'no' when the person said so, else empty. A hand fix wins.
 * The rules can differ by state and store, so the screens say to check at the register.
 */
import { within } from './household.ts';
import { Problem } from './problem.ts';
import { mustBeInCharge } from './household.ts';
import type { Db, Queries } from './db.ts';

export type Snap = 'yes' | 'no';

export const SNAP_ON = 'snap_on';

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const has = (list: string[], text: string) => new RegExp(`(^| )(${list.join('|')})( |$)`).test(text);

/** Things that are not food, or are food the program does not cover, by name. Checked before anything says "yes". */
const NO_NAMES: string[] = [
  // Alcohol
  'beer', 'beers', 'lager', 'ale', 'stout', 'hard cider', 'wine', 'wines', 'champagne', 'prosecco', 'vodka', 'whiskey', 'whisky', 'bourbon', 'rum', 'gin', 'tequila', 'brandy',
  'liquor', 'liqueur', 'seltzer hard', 'malt liquor', 'sake', 'mezcal', 'cognac', 'spirits',
  // Tobacco
  'cigarette', 'cigarettes', 'cigar', 'cigars', 'tobacco', 'vape', 'vapes', 'nicotine', 'rolling papers',
  // Vitamins and supplements
  'vitamin', 'vitamins', 'multivitamin', 'multivitamins', 'supplement', 'supplements', 'fish oil', 'probiotic', 'probiotics', 'melatonin', 'creatine', 'gummy vitamins', 'zinc', 'magnesium', 'iron pills',
  // Hot food, ready to eat now
  'hot food', 'hot bar', 'hot deli', 'hot meal', 'hot meals', 'hot lunch', 'hot dinner', 'hot soup',
  // Paper goods, cleaning, laundry, home
  'paper towel', 'paper towels', 'toilet paper', 'tissue', 'tissues', 'napkin', 'napkins', 'paper plates', 'paper cups', 'plastic cups', 'plastic wrap', 'foil', 'aluminum foil', 'parchment',
  'wax paper', 'trash bags', 'garbage bags', 'sandwich bags', 'freezer bags', 'zip bags', 'detergent', 'laundry', 'fabric softener', 'dryer sheets', 'bleach', 'cleaner', 'cleaning', 'disinfectant',
  'wipes', 'sponge', 'sponges', 'dish soap', 'dishwasher', 'soap', 'hand soap', 'sanitizer', 'air freshener', 'candle', 'candles', 'batteries', 'battery', 'light bulb', 'light bulbs', 'bulbs', 'matches', 'lighter',
  // Hygiene, health, baby care
  'shampoo', 'conditioner', 'toothpaste', 'toothbrush', 'mouthwash', 'floss', 'deodorant', 'razor', 'razors', 'shaving', 'lotion', 'sunscreen', 'tampons', 'pads', 'diapers', 'diaper', 'baby wipes', 'cotton balls',
  'bandages', 'band aids', 'aspirin', 'ibuprofen', 'tylenol', 'medicine', 'cough', 'cosmetics', 'makeup', 'perfume', 'lip balm',
  // Pets
  'dog food', 'cat food', 'pet food', 'cat litter', 'litter', 'dog treats', 'cat treats', 'bird seed', 'fish food', 'kibble', 'pet',
];

/** A food word before one of these is still food: vinegar, extract and the like are not drinks. */
const FOOD_IN_NO = /(wine|beer|rum|sake|gin|bourbon|brandy|liquor|liqueur)( |$)/;
const FOOD_FORMS = /(vinegar|extract|flavoring|flavouring|sauce|seasoning|marinade|mustard|jelly|jam|root beer|ginger beer|ginger ale|non alcoholic|alcohol free|zero proof|cooking spray|beer batter|butter|bread|pudding|cake|pie|cookies|ice cream|candy|chocolate|cereal|bars)/;

/** Food by name, for the places the aisle says nothing. A short list of common food types. */
const YES_NAMES: string[] = [
  // Produce
  'apple', 'apples', 'banana', 'bananas', 'orange', 'oranges', 'lemon', 'lemons', 'lime', 'limes', 'grapes', 'berries', 'strawberries', 'blueberries', 'raspberries', 'melon', 'watermelon', 'pear', 'pears', 'peach', 'peaches', 'plum', 'plums', 'mango', 'pineapple', 'avocado', 'avocados',
  'tomato', 'tomatoes', 'potato', 'potatoes', 'sweet potato', 'sweet potatoes', 'onion', 'onions', 'garlic', 'carrot', 'carrots', 'celery', 'lettuce', 'spinach', 'kale', 'cabbage', 'broccoli', 'cauliflower', 'cucumber', 'cucumbers', 'pepper', 'peppers',
  'zucchini', 'squash', 'mushroom', 'mushrooms', 'corn', 'peas', 'green beans', 'beans', 'herbs', 'cilantro', 'parsley', 'basil', 'ginger', 'salad', 'vegetables', 'fruit', 'fruits', 'produce',
  // Dairy and eggs
  'milk', 'cheese', 'yogurt', 'yoghurt', 'butter', 'cream', 'sour cream', 'eggs', 'egg', 'cottage cheese', 'cream cheese', 'half and half',
  // Meat, fish
  'chicken', 'beef', 'pork', 'turkey', 'ham', 'bacon', 'sausage', 'sausages', 'steak', 'ground beef', 'ground turkey', 'roast', 'ribs', 'lamb', 'fish', 'salmon', 'tuna', 'shrimp', 'cod', 'tilapia', 'hot dogs', 'deli meat', 'lunch meat',
  // Grains, bread, pantry
  'bread', 'rolls', 'buns', 'bagels', 'tortillas', 'pasta', 'spaghetti', 'noodles', 'rice', 'flour', 'oats', 'oatmeal', 'cereal', 'granola', 'crackers', 'sugar', 'salt', 'oil', 'olive oil', 'vegetable oil', 'vinegar', 'honey', 'syrup', 'peanut butter', 'jam', 'jelly',
  'beans', 'lentils', 'canned tomatoes', 'tomato sauce', 'broth', 'stock', 'soup', 'spices', 'baking soda', 'baking powder', 'yeast', 'cornstarch', 'nuts', 'almonds', 'peanuts', 'raisins', 'tofu', 'hummus', 'salsa', 'ketchup', 'mustard', 'mayonnaise', 'mayo',
  // Drinks and snacks
  'juice', 'orange juice', 'apple juice', 'soda', 'water', 'coffee', 'tea', 'chips', 'popcorn', 'cookies', 'candy', 'chocolate', 'ice cream', 'frozen vegetables', 'frozen fruit', 'frozen pizza', 'pizza',
];

/** Aisle names, in the words a grocery store uses. */
const NO_AISLE = /household|cleaning|clean|paper|laundry|\bpets?\b|health|beauty|toiletr|personal|hygiene|baby|pharmacy|vitamin|supplement|alcohol|\bbeer|\bwine|liquor|spirits|tobacco|general merchandise|\bhome\b|garden|cards|party|electronics|kitchenware/i;
const YES_AISLE = /produce|fruit|vegetable|dairy|egg|milk|cheese|yogurt|yoghurt|meat|poultry|seafood|fish|butcher|bakery|bread|frozen|freezer|ice cream|pantry|canned|dry goods|grain|rice|pasta|baking|spice|condiment|sauce|oil|breakfast|cereal|snack|beverage|drink|juice|soda|coffee|tea|international|ethnic|organic|natural|bulk|nuts/i;

/**
 * What the general rules say about a food: 'yes' (it counts), 'no' (it doesn't) or null (not sure).
 * `name` is the food or the line as written, `aisle` the aisle the person kept it in, when there is one.
 */
export function snapRule(name: string | null | undefined, aisle?: string | null): Snap | null {
  const text = words(name ?? '');
  const place = aisle ? aisle.trim() : '';
  // A name that says what it is wins over the aisle: "wine vinegar" in Pantry is food; a "Pantry" aisle with "dog food" is not.
  if (text) {
    const no = has(NO_NAMES, text);
    if (no) {
      // Wine vinegar, ginger beer, root beer, beer batter mix and the like are food.
      if (FOOD_IN_NO.test(text) && FOOD_FORMS.test(text)) return 'yes';
      return 'no';
    }
  }
  if (place) {
    if (/hot (food|bar|deli)/i.test(place)) return 'no';
    if (NO_AISLE.test(place)) return 'no';
    if (/prepared/i.test(place)) return null;
    if (YES_AISLE.test(place)) return 'yes';
  }
  if (text && has(YES_NAMES, text)) return 'yes';
  return null;
}

/** Whether the household turned SNAP tags on. Off unless a person in charge did. */
export async function snapOn(q: Queries): Promise<boolean> {
  return (await q.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [SNAP_ON]))?.value === '1';
}

/** Turns SNAP tags on or off for the whole household. Only a person in charge may. */
export async function setSnapOn(db: Db, user: number, on: boolean): Promise<boolean> {
  await mustBeInCharge(db, user);
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [SNAP_ON, on ? '1' : '0']);
  return on;
}

/** Whether this person may change the setting (a person in charge, or anyone when nobody is marked in charge). */
export async function mayChangeSnap(q: Queries, user: number): Promise<boolean> {
  try { await mustBeInCharge(q, user); return true; } catch { return false; }
}

/** The tag for a food: its hand fix when there is one, else the rules. */
export function snapOf(fix: string | null | undefined, name: string | null | undefined, aisle?: string | null): Snap | null {
  if (fix === 'yes' || fix === 'no') return fix;
  return snapRule(name, aisle);
}

/** A food's hand fix, kept on the food. `fix` null goes back to the usual rule. Only for a food the household has. */
export async function setSnapFix(db: Db, reach: number[], ingredientId: number, fix: Snap | null): Promise<void> {
  if (fix !== null && fix !== 'yes' && fix !== 'no') throw new Problem(400, 'Say whether it counts, does not count, or use the usual rule');
  const row = await db.get<{ id: number }>(`SELECT id FROM ingredients WHERE id = ? AND ${within('owner_id', reach)}`, [ingredientId]);
  if (!row) throw new Problem(404, "That food isn't here anymore. It may have been deleted.");
  await db.run('UPDATE ingredients SET snap = ? WHERE id = ?', [fix, ingredientId]);
}

export const SNAP_LINE = 'Rules can differ by state and store, so check at the register.';
