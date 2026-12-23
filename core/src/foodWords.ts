/**
 * Which food a line means: a step past units.parseLine().
 *
 * units.parseLine() reads the amount, the unit and the words after them. Those words are often more than the
 * food: "2 large eggs", "1 cup chopped onion", "2 boneless, skinless chicken breasts", "One 15-ounce can black
 * beans", "juice of 1 lemon". This file reads them the rest of the way, so "large eggs" and "eggs" are one food
 * in the pantry and on the grocery list.
 *
 * Nothing here guesses. A word is dropped only when it says how the food is sized, cut, warmed or chosen, never
 * when it could name a different food: "ground beef", "brown sugar", "fresh basil" and "red onion" stay as they
 * are. The dropped words are kept as the line's note, for whoever shops or cooks. Two foods that only might be
 * the same ("red onion" and "onion") are never joined here: mayBeSame() names them, and the person is asked.
 *
 * units.parseLine() and units.nameKey() are not changed by any of this: their answers are stored, and pinned by
 * tests/units.golden.json. The word lists below are plain data: add to them freely, with a test in
 * tests/foodWords.test.ts for each new kind of line.
 */
import * as units from './units.ts';

export type FoodLine = {
  quantity: number | null;
  unit: string | null;
  /** The food itself: "eggs" for "2 large eggs", "chicken breasts" for "2 boneless, skinless chicken breasts". */
  name: string;
  /** The food as the line names it, describing words and all ("large eggs"). Other names are remembered by this. */
  said: string;
  /** The words that were set aside because they only describe: ["large"], ["boneless", "skinless"]. */
  describing: string[];
  /** The rest of what the line says, for whoever shops or cooks: "large, beaten", "15 oz", "to taste". */
  note: string | null;
  /** The note without the describing words, for a place that shows the food as it was said ("large eggs"). */
  other: string | null;
};

const list = (text: string) => text.split(',').map((word) => word.trim().replace(/\s+/g, ' ')).filter(Boolean);

// ---------- words that describe a food, and never name one ----------

/** How big. These matter to whoever shops. */
const SIZES = list('large, small, medium, big, extra large, medium sized, large sized, small sized, good sized, medium large, medium small');
/** How it is cut or readied at home. Left alone for food that comes in a can or a jar ("1 can diced tomatoes"). */
const PREP = list(`chopped, diced, minced, sliced, cubed, grated, shredded, peeled, pitted, seeded, deseeded, cored, trimmed, halved,
  quartered, melted, softened, beaten, whisked, sifted, packed, heaping, heaped, rounded, scant, divided, rinsed, drained, washed,
  cleaned, thawed, defrosted, cooled, chilled, warmed, torn, crumbled, julienned, zested, juiced, squeezed, separated, scrubbed,
  shelled, shucked, deveined, butterflied, pounded, smashed, snipped, stemmed, hulled, husked, deboned, skinned, cut, cut up, broken,
  shaved, freshly ground, freshly cracked`);
const HOW = list('finely, coarsely, roughly, thinly, thickly, lightly, freshly, very, loosely, firmly, tightly, gently, well');
const STATE = list('cold, warm, lukewarm, boiling, ripe, overripe, room temperature, at room temperature, ice cold, day old, uncooked');
/** How it was chosen. These matter to whoever shops. */
const CHOSEN = list('good quality, best quality, high quality, store bought, homemade, organic, free range, pure, favorite, your favorite');
/** The cut of meat. These matter to whoever shops. */
const CUTS = list('boneless, skinless, bone in, skin on');

const DESCRIBING = new Set([...SIZES, ...PREP, ...HOW, ...STATE, ...CHOSEN, ...CUTS]);
const AT_HOME = new Set([...PREP, ...HOW]);
const FOR_SHOPPER = new Set([...SIZES, ...CHOSEN, ...CUTS]);

/** Names that hold a describing word and are one thing all the same: never taken apart. */
const WHOLE_NAMES = new Set(list(`cold cuts, cold brew, diced tomatoes, chopped tomatoes, peeled tomatoes, sliced bread, shredded wheat,
  minced beef, minced meat, medium grain, small curd, large curd, chopped liver, well done`));

const JOINING = new Set(['and', 'or', '&', '']);
/** Units that mean the food is bought packed, so how it is cut is part of what it is. */
const PACKS = new Set(['can', 'tin', 'jar', 'package', 'packet', 'bag', 'box', 'bottle', 'carton', 'container', 'tub', 'pouch', 'tube']);

/** One word as the lists have it: lower case, no punctuation at the ends, a hyphen as a space. */
const tidyWord = (word: string) => word.toLowerCase().replace(/^[^a-z0-9%&]+|[^a-z0-9%&]+$/g, '').replace(/[-‐-―]+/g, ' ');

/** A name's words, sorted into the ones that are the food and the ones that only describe it. */
function sortWords(name: string, packed: boolean): { kept: string[]; dropped: string[] } {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  const tidy = tokens.map(tidyWord);
  const drops = (phrase: string) => DESCRIBING.has(phrase) && !(packed && AT_HOME.has(phrase));
  const whole = tokens.map(() => false);
  for (let i = 0; i < tokens.length; i += 1) {
    for (const size of [3, 2]) {
      if (i + size <= tokens.length && WHOLE_NAMES.has(tidy.slice(i, i + size).join(' '))) for (let j = i; j < i + size; j += 1) whole[j] = true;
    }
  }
  const out = tokens.map(() => false);
  const dropped: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    let took = 0;
    for (const size of [3, 2, 1]) {
      if (i + size > tokens.length || whole.slice(i, i + size).some(Boolean)) continue;
      const phrase = tidy.slice(i, i + size).join(' ');
      // One written word can be two ("thinly-sliced"): it describes when every part does.
      if (phrase && (drops(phrase) || (size === 1 && phrase.includes(' ') && phrase.split(' ').every(drops)))) { took = size; break; }
    }
    if (took === 0) { i += 1; continue; }
    dropped.push(tidy.slice(i, i + took).join(' '));
    for (let j = i; j < i + took; j += 1) out[j] = true;
    i += took;
  }
  // "peeled and diced potatoes": the "and" between two describing words goes with them.
  for (let c = 0; c < tokens.length; c += 1) {
    if (out[c] || !JOINING.has(tidy[c]!)) continue;
    let left = c - 1;
    while (left >= 0 && !out[left] && JOINING.has(tidy[left]!)) left -= 1;
    let right = c + 1;
    while (right < tokens.length && (out[right] || JOINING.has(tidy[right]!))) right += 1;
    if (left < 0 || out[left] || right >= tokens.length) out[c] = true;
  }
  return { kept: tokens.filter((_, at) => !out[at]), dropped };
}

/**
 * A food's name without the words that only describe it: "eggs" for "Large eggs", "chicken breasts" for
 * "boneless, skinless chicken breasts". A name that is nothing but describing words comes back as it was.
 * `packed` is for food bought in a can, jar or bag: how it is cut is then part of what it is.
 */
export function plainName(name: string, packed = false): { name: string; describing: string[] } {
  const { kept, dropped } = sortWords(name, packed);
  const plain = kept.join(' ').replace(/^[\s,;:]+|[\s,;:]+$/g, '');
  if (dropped.length === 0 || !/[a-z0-9]/i.test(plain)) return { name: name.trim(), describing: [] };
  return { name: plain, describing: dropped };
}

/** Whether some words only describe, and name no food at all ("boneless", "finely chopped"). */
function onlyDescribes(text: string): boolean {
  const { kept, dropped } = sortWords(text, false);
  return dropped.length > 0 && !/[a-z0-9]/i.test(kept.join(''));
}

/** The describing words whoever shops would want to see: the size, the cut of meat, how it was chosen. */
export function forShopper(describing: string[]): string[] {
  return describing.filter((word) => FOR_SHOPPER.has(word));
}

/** Letters without their accents, so "jalapeño" and "jalapeno" are one food. units.nameKey() alone would not see it. */
const plainLetters = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** The key a food is compared by: its name without describing words or accents, as units.nameKey() makes it. */
export function foodKey(name: string): string {
  return units.nameKey(plainLetters(plainName(name).name));
}

// ---------- reading a line ----------

const F = '½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞';
// The numbers units.parseLine() reads at the start of a line, so the words after them can be looked at.
const NUMBER = `(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?\\s*[${F}]|\\d+(?:[.,]\\d+)?|[${F}])`;
const LEADING = new RegExp(`^\\s*${NUMBER}(?:\\s*(?:-|–|to)\\s*${NUMBER})?\\s*`);

const WORD_NUMBERS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};
const COUNT_WORD = `(${Object.keys(WORD_NUMBERS).join('|')})`;

const SIZE_UNIT = '(fl\\.?\\s*oz|fluid\\s+ounces?|ounces?|oz|pounds?|lbs?|kilograms?|kg|grams?|g|milliliters?|millilitres?|ml|liters?|litres?|l|inch(?:es)?|in|cm)';
const TO = '(?:\\s*-?\\s*(?:to|–|-)\\s*\\d+(?:[.,]\\d+)?)?';
// "1 15-ounce can", "2 6 oz fillets": how many, then the size of each.
const COUNTED_SIZE = new RegExp(`^(\\d+)\\s+(\\d+(?:[.,]\\d+)?${TO})\\s*-?\\s*${SIZE_UNIT}\\b\\.?[\\s-]+`, 'i');
// "15-ounce can", "4-pound chicken", "1-inch piece ginger": the size of one, always with a hyphen.
const ONE_SIZE = new RegExp(`^(\\d+\\s+\\d+/\\d+|\\d+(?:[.,/]\\d+)?${TO})\\s*-\\s*${SIZE_UNIT}\\b\\.?[\\s-]+`, 'i');

// Words for a pack or a piece that units.parseLine() does not take as a unit.
// Left out on purpose: "rib", "strip" and "cube" ("2 rib eye steaks", "2 strip steaks" and "2 cube steaks" are foods).
const MORE_UNITS = /^(bottles?|cartons?|containers?|tubs?|blocks?|logs?|bars?|pouch(?:es)?|loaf|loaves|ears?|envelopes?|drops?|bulbs?|knobs?|chunks?|sheets?|wedges?|bricks?|tubes?)\s+(?:of\s+)?(\S.*)$/i;
// A piece named before one food only: "2 ribs celery", "4 strips bacon".
const UNIT_BEFORE: [RegExp, string][] = [
  [/^ribs?\s+(?:of\s+)?(celery)$/i, 'stalk'],
  [/^(?:strips?|rashers?)\s+(?:of\s+)?(bacon)$/i, 'slice'],
];
const singular = (word: string) => {
  const w = word.toLowerCase();
  if (w === 'loaves') return 'loaf';
  if (w === 'pouches') return 'pouch';
  return w.endsWith('s') ? w.slice(0, -1) : w;
};

// "3 garlic cloves" is three cloves of garlic. Only for the pairs named here: "2 bay leaves" and "2 cinnamon sticks" are foods.
const UNIT_AFTER: [RegExp, string][] = [
  [/^(garlic)\s+cloves?$/i, 'clove'],
  [/^(celery)\s+(?:stalks?|ribs?|sticks?)$/i, 'stalk'],
  [/^(thyme|rosemary|parsley|mint|dill|cilantro|oregano|tarragon|sage|basil)\s+sprigs?$/i, 'sprig'],
  [/^(basil|sage|mint|lettuce|kale|cabbage|spinach)\s+(?:leaf|leaves)$/i, 'leaf'],
  [/^(bacon)\s+(?:slices?|strips?|rashers?)$/i, 'slice'],
  [/^(bread)\s+slices?$/i, 'slice'],
  [/^(corn)\s+ears?$/i, 'ear'],
];

// What is said after the food, without a comma: "flour plus more for dusting", "carrots cut into sticks".
const TAIL = /\s+(?:cut\s+(?:into|in|crosswise|lengthwise)|sliced\s+(?:into|in|crosswise|lengthwise)|chopped\s+into|torn\s+into|broken\s+into|at\s+room\s+temperature|plus\s+(?:more|extra|additional)|for\s+(?:serving|garnish|garnishing|dusting|greasing|frying|drizzling|sprinkling|brushing|rolling|topping|coating|the\s+pan)|to\s+(?:serve|garnish|finish)|if\s+(?:needed|desired|you\s+like)|such\s+as|or\s+(?:more\s+)?to\s+taste|or\s+as\s+needed)\b.*$/i;

/**
 * A recipe line that lists choices: "1 lb ground meat: turkey or beef or chicken". Before the colon is the amount (and
 * a label); after it, the foods, any one of which will do. Null for any other line (a colon with no "or" after it is
 * only a note). Nothing is guessed from the words themselves: the choices are what the person typed.
 */
export function readChoices(line: string): { head: string; choices: string[] } | null {
  const text = units.pointAmount(line.trim());
  const colon = text.indexOf(':');
  if (colon < 1) return null;
  const tail = text.slice(colon + 1).trim();
  if (!/\sor\s/i.test(tail)) return null;
  const choices = tail.split(/\s*,\s*(?:or\s+)?|\s+or\s+/i).map((one) => one.trim().replace(/[.;]+$/, '')).filter(Boolean)
    .filter((one) => !/^(?:to\s+taste|more|less|as\s+needed|as\s+desired|if\s+(?:needed|desired))$/i.test(one));
  if (choices.length < 2 || choices.length > 8 || choices.some((one) => one.length > 80 || /^[\d¼-¾⅐-⅞]/.test(one))) return null;
  // Before the colon must be an amount and a food ("1 lb ground meat"), not a label ("Note", "Salt").
  const head = text.slice(0, colon).trim();
  if (!/^(?:[-•*]\s+)?[\d¼-¾⅐-⅞]\s*(?:[\d/.¼-¾⅐-⅞]+\s*)*(?:[a-z]*\.?\s+)?[a-z]/i.test(head)) return null;
  return { head, choices };
}

/**
 * The amount, the unit and the food read from a line of a recipe or a grocery list. The line itself is never
 * changed: this only works out what it means. Where the reading is unsure, it reads less, not more.
 */
export function readLine(text: string): FoodLine {
  const notes: string[] = [];
  let line = units.pointAmount(text.trim().replace(/^[-•*·]\s+/, ''));
  let vague = false;

  // "juice of 1 lemon" is one lemon.
  const from = /^(?:the\s+)?((?:finely\s+)?(?:grated\s+)?(?:juice|zest|peel|rind)(?:\s+and\s+(?:juice|zest))?)\s+(?:of|from)\s+(\S.*)$/i.exec(line);
  if (from) { notes.push(`${from[1]!.toLowerCase()} of`); line = from[2]!; }

  // "about 2 cups", "scant 1 cup"
  const loosely = new RegExp(`^(about|approximately|approx\\.?|roughly|around|nearly|almost|at least|up to|scant|heaping|heaped|generous)\\s+(?=\\.?[\\d${F}]|an?\\s|half\\s|${COUNT_WORD}\\s)`, 'i').exec(line);
  if (loosely) { notes.push(loosely[1]!.toLowerCase()); line = units.pointAmount(line.slice(loosely[0].length)); }

  // Numbers written as words. "half and half" is a food, not a number.
  line = line
    .replace(new RegExp(`^${COUNT_WORD}\\s+and\\s+(?:a|one)\\s+half\\b`, 'i'), (_all, n: string) => `${WORD_NUMBERS[n.toLowerCase()]} 1/2`)
    .replace(/^(?:a|one)\s+half\b(?!\s*(?:and|&|-))(?:\s+(?:of\s+)?an?\b)?/i, '1/2')
    .replace(/^half\s+(?:of\s+)?an?\s+/i, '1/2 ')
    .replace(/^half\s+(?!and\b|&)/i, '1/2 ')
    .replace(/^(?:a|one)\s+quarter\b(?:\s+(?:of\s+)?an?\b)?/i, '1/4')
    .replace(/^(?:a\s+)?couple(?:\s+of)?\s+/i, '2 ')
    .replace(new RegExp(`^${COUNT_WORD}\\b(?=\\s)`, 'i'), (_all, n: string) => WORD_NUMBERS[n.toLowerCase()]!);

  // "an onion" is one. "a little oil" and "some oil" have no amount.
  const some = /^(?:(an?)\s+(little|few|bit|splash|drizzle|squeeze|touch|glug|sprinkle|sprinkling|good|generous)|(some|plenty|lots))\b\s*(?:of\s+)?(\S.*)$/i.exec(line);
  const article = /^an?\s+(\S.*)$/i.exec(line);
  if (some) {
    vague = true;
    notes.push((some[1] ? `${some[1]} ${some[2]}` : some[3]!).toLowerCase());
    line = some[4]!;
  } else if (article) {
    line = `1 ${article[1]}`;
  }

  // The size of one, before the food: kept as a note, and the count is what is read.
  const counted = COUNTED_SIZE.exec(line);
  const one = counted ? null : ONE_SIZE.exec(line);
  if (counted) {
    notes.push(`${counted[2]!.replace(/\s+/g, ' ')} ${units.canonical(counted[3]!)}`);
    line = `${counted[1]} ${line.slice(counted[0].length)}`;
  } else if (one) {
    notes.push(`${one[1]!.replace(/\s+/g, ' ')} ${units.canonical(one[2]!)}`);
    line = `1 ${line.slice(one[0].length)}`;
  }

  // "2 large cloves garlic", "1 heaping cup flour": the word between the number and the unit describes the measure.
  const lead = LEADING.exec(line);
  if (lead) {
    const measure = /^(heaping|heaped|rounded|scant|level|generous|packed|full|good|large|small|medium|big|whole)\s+(\S.*)$/i.exec(line.slice(lead[0].length));
    if (measure) {
      const after = units.parseLine(`1 ${measure[2]}`);
      if (after.unit !== null && after.name) { notes.push(measure[1]!.toLowerCase()); line = `${lead[0]}${measure[2]}`; }
    }
  }

  const parsed = units.parseLine(vague ? `1 ${line}` : line);
  let quantity = vague ? null : parsed.quantity;
  let unit = parsed.unit;
  let name = parsed.name;
  let rest = parsed.note ?? '';

  // "1 cup plus 2 tablespoons flour" is one amount.
  const more = /^(?:plus|and|\+)\s+(\S.*)$/i.exec(name);
  if (more && quantity !== null && unit !== null) {
    const second = units.parseLine(more[1]!);
    const added = second.quantity !== null && second.unit !== null ? units.convert(second.quantity, second.unit, unit) : null;
    if (added !== null && second.name) { quantity += added; name = second.name; }
  }

  // "2 boneless, skinless chicken breasts": the words before the comma only describe; the food comes after it.
  const before: string[] = [];
  let first = name;
  let later = rest;
  while (first && later && onlyDescribes(first)) {
    const comma = later.indexOf(',');
    before.push(first);
    first = (comma === -1 ? later : later.slice(0, comma)).trim();
    later = comma === -1 ? '' : later.slice(comma + 1).trim();
  }
  if (before.length > 0 && first && !onlyDescribes(first)) { name = `${before.join(', ')} ${first}`; rest = later; }

  // "2 bottles beer", "4 ears of corn"
  if (quantity !== null && unit === null) {
    const pack = MORE_UNITS.exec(name);
    if (pack) { unit = singular(pack[1]!); name = pack[2]!; }
  }

  const tail = TAIL.exec(name);
  if (tail && tail.index > 0) { notes.push(tail[0].trim()); name = name.slice(0, tail.index); }

  const said = name.replace(/\s+/g, ' ').trim();
  const plain = plainName(said, unit !== null && PACKS.has(unit));
  name = plain.name;

  if (quantity !== null && unit === null) {
    for (const [shape, piece] of [...UNIT_AFTER, ...UNIT_BEFORE]) {
      const pair = shape.exec(name);
      if (pair) { name = pair[1]!; unit = piece; break; }
    }
  }

  const join = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(', ') || null;
  return {
    quantity, unit, name: name || parsed.name, said: said || parsed.name, describing: plain.describing,
    note: join([...notes, ...plain.describing, rest]), other: join([...notes, rest]),
  };
}

// ---------- the same food under another name ----------

/**
 * Names that are one food. Only true other names: a different wording, spelling or country's word for the same
 * thing on the shelf. Never a food that is merely close ("unsalted butter" and "butter" are asked about).
 */
const SAME_FOOD: string[][] = [
  ['flour', 'all-purpose flour', 'AP flour', 'plain flour', 'white flour'],
  ['sugar', 'granulated sugar', 'white sugar', 'white granulated sugar'],
  ['powdered sugar', "confectioners' sugar", "confectioner's sugar", 'confectioners sugar', 'icing sugar'],
  ['green onions', 'scallions', 'spring onions'],
  ['cilantro', 'cilantro leaves', 'fresh cilantro', 'fresh coriander', 'coriander leaves'],
  ['chickpeas', 'garbanzo beans', 'garbanzos', 'chick peas'],
  ['baking soda', 'bicarbonate of soda', 'bicarb soda', 'sodium bicarbonate'],
  ['cornstarch', 'corn starch'],
  ['heavy cream', 'heavy whipping cream'],
  ['zucchini', 'courgette'],
  ['eggplant', 'aubergine'],
  ['arugula', 'rocket'],
  ['rutabaga', 'swede'],
  ['snow peas', 'mangetout'],
  ['bell pepper', 'capsicum', 'sweet bell pepper'],
  ['ground beef', 'minced beef', 'beef mince', 'hamburger meat'],
  ['chicken broth', 'chicken stock'],
  ['beef broth', 'beef stock'],
  ['vegetable broth', 'vegetable stock', 'veggie broth', 'veggie stock'],
  ['vanilla extract', 'vanilla', 'vanilla essence'],
  ['black pepper', 'ground black pepper'],
  ['cinnamon', 'ground cinnamon'],
  ['cumin', 'ground cumin'],
  ['nutmeg', 'ground nutmeg'],
  ['allspice', 'ground allspice'],
  ['turmeric', 'ground turmeric'],
  ['paprika', 'ground paprika'],
  ['salt', 'table salt'],
  ['water', 'tap water', 'hot water', 'filtered water'],
  ['ice', 'ice cubes'],
  ['eggs', 'whole eggs'],
  ['parmesan', 'parmesan cheese', 'parmigiano reggiano', 'parmigiano'],
  ['cheddar', 'cheddar cheese'],
  ['mozzarella', 'mozzarella cheese'],
  ['feta', 'feta cheese'],
  ['ricotta', 'ricotta cheese'],
  ['gruyere', 'gruyere cheese'],
  ['provolone', 'provolone cheese'],
  ['gouda', 'gouda cheese'],
  ['monterey jack', 'monterey jack cheese'],
  ['yogurt', 'yoghurt'],
  ['chili powder', 'chilli powder'],
  ['ketchup', 'catsup', 'tomato ketchup'],
  ['mayonnaise', 'mayo'],
  ['barbecue sauce', 'bbq sauce', 'barbeque sauce'],
  ['worcestershire sauce', 'worcestershire'],
  ['dijon mustard', 'dijon'],
  ['soy sauce', 'soya sauce'],
  ['hot sauce', 'hot pepper sauce'],
  ['romaine lettuce', 'romaine', 'cos lettuce'],
  ['iceberg lettuce', 'iceberg'],
  ['cremini mushrooms', 'crimini mushrooms', 'baby bella mushrooms', 'baby bellas'],
  ['oats', 'rolled oats', 'old-fashioned oats', 'old-fashioned rolled oats'],
  ['spaghetti', 'spaghetti pasta'],
  ['penne', 'penne pasta'],
  ['linguine', 'linguine pasta'],
  ['fettuccine', 'fettuccine pasta'],
  ['rigatoni', 'rigatoni pasta'],
  ['orzo', 'orzo pasta'],
  ['macaroni', 'elbow macaroni', 'elbow pasta'],
  ['lasagna noodles', 'lasagne noodles', 'lasagna sheets', 'lasagne sheets'],
  ['peanut butter', 'creamy peanut butter', 'smooth peanut butter'],
];

const SAME_KEYS = new Map<string, string[]>();
for (const names of SAME_FOOD) {
  const keys = [...new Set(names.map((name) => units.nameKey(plainLetters(name))))];
  for (const key of keys) SAME_KEYS.set(key, keys);
}

/** A food's key and the keys of its other names, the usual name first. Just the key when it has no other names. */
export function sameFoodKeys(key: string): string[] {
  return SAME_KEYS.get(key) ?? [key];
}

/** Foods a recipe names that nobody shops for. A person can still say otherwise for their own. */
export function neverBought(key: string): boolean {
  const usual = sameFoodKeys(key)[0];
  return usual === 'water' || usual === 'ice';
}

// ---------- two foods that might be the same ----------

/** Words that say which sort of a food, where the food is still that food or close: asked about, never assumed. */
const SORT_WORDS = new Set(list(`red, yellow, white, green, brown, black, purple, golden, fresh, dried, dry, frozen, canned, jarred, bottled,
  unsalted, salted, low, reduced, sodium, fat, free, nonfat, full, whole, skim, part, virgin, extra, light, lite, dark, plain, raw,
  roasted, toasted, smoked, cooked, baby, ground, lean, sharp, mild, aged, seedless, sweetened, unsweetened, instant, quick, cooking,
  old, fashioned, rolled, long, short, grain, thick, thin, center, sea, table, fine, coarse, flaky, firm, silken, soft, hard, sweet, hot`));
/** With any other word in front, these are a different food ("peanut butter" is not butter): never asked about. */
const NEVER_A_SORT_OF = new Set(list(`butter, milk, cream, sugar, flour, sauce, juice, powder, paste, pepper, bean, pea, nut, seed, extract,
  vinegar, syrup, water, wine, salt, leaf, zest, peel, sprout, chip, crumb, flake, soup, mix, seasoning, dressing, jam, jelly, bread,
  roll, bun, cake, pie, meat, fat, food`));
/** Names that look like a sort of something and are not. */
const NOT_A_SORT = list(`brown sugar, sweet potato, green onion, spring onion, green bean, sour cream, ice cream, whipped cream, cream cheese,
  cottage cheese, hot sauce, hot dog, hot chocolate, white chocolate`).map((name) => units.nameKey(name).split(' '));

const endsWith = (words: string[], end: string[]) => end.length <= words.length && end.every((word, at) => words[words.length - end.length + at] === word);

/**
 * Whether the food with the longer name might be the food with the shorter one, said with more words: "red
 * onion" and "onion", "low-sodium chicken broth" and "chicken broth", "russet potatoes" and "potatoes". Both are
 * keys from foodKey(). True is never a reason to join them: it is a reason to ask.
 */
export function mayBeSame(longKey: string, shortKey: string): boolean {
  const long = longKey.split(' ').filter(Boolean);
  const short = shortKey.split(' ').filter(Boolean);
  if (short.length === 0 || long.length <= short.length || !endsWith(long, short)) return false;
  if (NOT_A_SORT.some((name) => endsWith(long, name) && name.length > short.length && endsWith(name, short))) return false;
  const extra = long.slice(0, long.length - short.length);
  if (extra.every((word) => SORT_WORDS.has(word) || /^\d+$/.test(word))) return true;
  return !NEVER_A_SORT_OF.has(short[short.length - 1]!);
}

/** How two foods stand, by their names alone: the same food, maybe the same (ask), or nothing to say. */
export function alike(nameA: string, nameB: string): 'same' | 'maybe' | null {
  const a = foodKey(nameA);
  const b = foodKey(nameB);
  if (!a || !b) return null;
  if (a === b || sameFoodKeys(a).includes(b)) return 'same';
  // "low-sodium chicken broth" may be "chicken stock": the shorter one is tried under each of its names.
  const sortOf = (long: string, short: string) => sameFoodKeys(short).some((key) => mayBeSame(long, key));
  return sortOf(a, b) || sortOf(b, a) ? 'maybe' : null;
}
