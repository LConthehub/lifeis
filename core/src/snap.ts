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

/** Lower case, accents taken off ("jamón" is "jamon", "pañales" is "panales"), anything else but letters and digits a space. */
const words = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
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

// ---------- Spanish ----------
// The same rules for groceries typed in Spanish, written without accents (words() takes them off). A word that is also a
// word in English, or a different thing in the two languages, is not listed by itself: "pan" (a cookware pan in English),
// "sal", "te", "cola" and "vela" get no tag alone (the aisle can still say). "pan" counts in a longer name that makes the
// meaning clear ("pan integral", "pan de caja"); a bare "pan" needs its aisle.

const NO_NAMES_ES: string[] = [
  // Alcohol
  'cerveza', 'cervezas', 'vino', 'vinos', 'vino tinto', 'vino blanco', 'ginebra', 'ron (blanco|oscuro|dorado|anejo|anejado|de cana|con coca)', '(de|con|al) ron', 'licor', 'licores', 'aguardiente', 'bebidas alcoholicas',
  // Tobacco
  'cigarro', 'cigarros', 'cigarrillo', 'cigarrillos', 'tabaco', 'puros', 'papel para fumar',
  // Vitamins and supplements
  'vitamina', 'vitaminas', 'multivitaminico', 'suplemento', 'suplementos', 'aceite de pescado', 'probioticos', 'melatonina', 'creatina',
  // Hot food
  'comida caliente', 'comida preparada caliente',
  // Paper goods, cleaning, laundry, home
  'papel higienico', 'papel de bano', 'papel sanitario', 'toallas de papel', 'toalla de papel', 'servilleta', 'servilletas', 'panuelos desechables', 'kleenex',
  'platos de papel', 'vasos de papel', 'vasos desechables', 'platos desechables', 'papel aluminio', 'papel de aluminio', 'papel encerado', 'papel film', 'plastico adherente',
  'bolsas de basura', 'bolsas para basura', 'bolsas de plastico', 'bolsas para sandwich', 'bolsas ziploc',
  'detergente', 'suavizante', 'suavizante de telas', 'cloro', 'blanqueador', 'limpiador', 'limpiadores', 'desinfectante', 'toallitas desinfectantes', 'jabon', 'jabones', 'jabon de manos',
  'jabon liquido', 'jabon para trastes', 'jabon de trastes', 'lavavajillas', 'esponja', 'esponjas', 'estropajo', 'desodorante ambiental', 'ambientador', 'velas', 'pilas', 'baterias', 'focos', 'bombillas', 'fosforos', 'cerillos', 'encendedor',
  // Hygiene, health, baby care
  'champu', 'shampoo', 'acondicionador', 'pasta dental', 'pasta de dientes', 'cepillo de dientes', 'enjuague bucal', 'hilo dental', 'desodorante', 'rastrillo', 'rastrillos', 'crema de afeitar', 'crema corporal', 'locion', 'protector solar', 'bloqueador solar',
  'tampones', 'toallas sanitarias', 'panales', 'panal', 'toallitas humedas', 'algodon', 'curitas', 'banditas', 'aspirina', 'ibuprofeno', 'medicina', 'medicinas', 'medicamento', 'jarabe para la tos', 'maquillaje', 'perfume', 'balsamo labial',
  // Pets
  'comida para perros', 'comida para perro', 'comida de perro', 'comida para gatos', 'comida para gato', 'comida de gato', 'comida para mascotas', 'alimento para perros', 'alimento para gatos', 'alimento para mascotas', 'arena para gatos', 'arena de gato', 'premios para perros', 'premios para gatos',
  // Not food, though the word is
  'aceite de motor', 'aceite para motor',
];

const FOOD_IN_NO_ES = /(^| )(vino|cerveza|ron|ginebra|licor)( |$)/;
/** Whole words only ("España" is not "pan"). A sweet or a bread counts when the name starts with it: "helado de ron" is food, "licor de chocolate" is not. */
const FOOD_FORMS_ES = /(^| )(vinagre|vinagres|extracto|extractos|saborizante|saborizantes|salsa|salsas|condimento|condimentos|aderezo|aderezos|mostaza|cerveza de raiz|cerveza de jengibre|sin alcohol)( |$)|^(mezcla|jalea|mermelada|mantequilla|pan|panes|pastel|pasteles|galletas|helado|helados|chocolate|chocolates|cereal|barras)( |$)/;

const YES_NAMES_ES: string[] = [
  // Produce
  'manzana', 'manzanas', 'platano', 'platanos', 'banana', 'bananas', 'naranja', 'naranjas', 'limon', 'limones', 'lima', 'limas', 'uva', 'uvas', 'fresa', 'fresas', 'moras', 'arandanos', 'frambuesas', 'sandia', 'melon', 'pera', 'peras', 'durazno', 'duraznos', 'melocoton', 'ciruela', 'ciruelas', 'mango', 'mangos', 'pina', 'papaya', 'aguacate', 'aguacates',
  'tomate', 'tomates', 'jitomate', 'jitomates', 'papa', 'papas', 'patata', 'patatas', 'camote', 'camotes', 'batata', 'cebolla', 'cebollas', 'ajo', 'ajos', 'zanahoria', 'zanahorias', 'apio', 'lechuga', 'espinaca', 'espinacas', 'repollo', 'brocoli', 'coliflor', 'pepino', 'pepinos',
  'chile', 'chiles', 'jalapeno', 'jalapenos', 'pimiento', 'pimientos', 'calabaza', 'calabacita', 'calabacitas', 'calabacin', 'hongos', 'champinones', 'setas', 'elote', 'elotes', 'maiz', 'chicharos', 'guisantes', 'ejotes', 'judias verdes', 'cilantro', 'perejil', 'albahaca', 'jengibre', 'ensalada',
  'verdura', 'verduras', 'vegetales', 'fruta', 'frutas', 'frutas y verduras', 'hierbas',
  // Dairy and eggs
  'leche', 'leche entera', 'leche descremada', 'queso', 'quesos', 'queso fresco', 'queso crema', 'queso rallado', 'requeson', 'yogur', 'yogurt', 'mantequilla', 'crema', 'crema agria', 'media crema', 'huevo', 'huevos', 'lacteos',
  // Meat, fish
  'pollo', 'pechuga de pollo', 'pechugas de pollo', 'muslos de pollo', 'alitas de pollo', 'carne', 'carne molida', 'carne de res', 'carne de puerco', 'carne de cerdo', 'res', 'puerco', 'cerdo', 'chuleta', 'chuletas', 'bistec', 'costillas', 'jamon', 'tocino', 'salchicha', 'salchichas', 'chorizo', 'pavo', 'cordero',
  'pescado', 'salmon', 'atun', 'camaron', 'camarones', 'bacalao', 'tilapia', 'carnes', 'mariscos',
  // Grains, bread, pantry
  'pan de [a-z]+', 'pan integral', 'pan blanco', 'pan bimbo', 'pan tajado', 'pan dulce', 'pan de caja', 'pan molido', 'pan tostado', 'pan de hamburguesa', 'pan para hot dog', 'bolillo', 'bolillos', 'bagels', 'tortilla', 'tortillas', 'tortillas de harina', 'tortillas de maiz', 'pasta', 'espagueti', 'fideos', 'macarrones',
  'arroz', 'arroz blanco', 'arroz integral', 'harina', 'harina de trigo', 'avena', 'cereal', 'granola', 'galletas', 'galletas saladas', 'azucar', 'sal de mesa', 'sal de mar', 'sal kosher', 'aceite', 'aceite de oliva', 'aceite vegetal', 'aceite de cocinar', 'vinagre', 'miel', 'mantequilla de cacahuate', 'mermelada', 'jalea',
  'frijol', 'frijoles', 'frijoles negros', 'frijoles refritos', 'lentejas', 'garbanzos', 'caldo', 'caldo de pollo', 'sopa', 'sopas', 'especias', 'polvo para hornear', 'bicarbonato', 'levadura', 'maicena', 'nueces', 'almendras', 'cacahuates', 'pasas', 'tofu', 'salsa', 'salsa picante', 'catsup', 'ketchup', 'mostaza', 'mayonesa',
  // Drinks and snacks
  'jugo', 'jugo de naranja', 'jugo de manzana', 'refresco', 'refrescos', 'agua', 'agua mineral', 'cafe', 'papas fritas', 'botanas', 'palomitas', 'helado', 'helados', 'dulces', 'chocolate', 'pizza congelada', 'verduras congeladas',
];

const NO_AISLE_ES = /limpieza|hogar|papel|lavander[ií]a|mascotas?|salud|belleza|higiene|cuidado personal|\bbebes?\b|farmacia|vitaminas|suplementos|alcohol|cervezas?|vinos?|licor|tabaco/i;
const YES_AISLE_ES = /frutas|verduras|l[aá]cteos|huevos|leche|quesos?|carnes?|pollo|pescado|mariscos|panader[ií]a|congelados?|despensa|enlatados|granos|arroz|abarrotes|especias|condimentos|salsas|aceites|desayuno|cereales|botanas|bebidas|jugos|refrescos|internacional|org[aá]nico|a granel|nueces/i;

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
    const no = has(NO_NAMES, text) || has(NO_NAMES_ES, text) || /^ron( (?!s )|$)/.test(text);   // "ron" first is rum ("Ron Bacardi"); later in a name it may be a person's ("Uncle Ron's sauce")
    if (no) {
      // Wine vinegar, ginger beer, root beer, beer batter mix and the like are food.
      if (FOOD_IN_NO.test(text) && FOOD_FORMS.test(text)) return 'yes';
      if (FOOD_IN_NO_ES.test(text) && FOOD_FORMS_ES.test(text)) return 'yes';
      return 'no';
    }
  }
  if (place) {
    if (/hot (food|bar|deli)/i.test(place)) return 'no';
    if (NO_AISLE.test(place) || NO_AISLE_ES.test(place)) return 'no';
    if (/prepared|preparad/i.test(place)) return null;
    if (YES_AISLE.test(place) || YES_AISLE_ES.test(place)) return 'yes';
  }
  if (text && (has(YES_NAMES, text) || has(YES_NAMES_ES, text))) return 'yes';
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
