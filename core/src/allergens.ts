/**
 * Allergy label check and swaps.
 *
 * A household picks the food allergens it watches (off until one is picked). Each allergen has a built-in list of
 * ingredient words, including the hidden names ("whey" for dairy). The household can add its own words. A recipe line
 * that holds a watched word is flagged, with a swap when there is one. A label (typed, pasted, or read off a photo on
 * the device by the page) is checked against the same words.
 *
 * Life Is looks for the words a household chose. It can miss small print. It never says a food is safe, free of
 * something, or fine to eat: only which watched words were found, and the day the check was made.
 *
 * Nothing here reaches outside the device. The swaps are a starting list: a household changes them, and the change is
 * kept for the household while the built-in list stays as it was.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { clean, labelKey, stamp, todayOf, type Clock } from './small.ts';

export const ALLERGY_LINE = 'Life Is looks for the words you choose. It can miss small print. Always read the label.';
export const CHECK_AGAIN = 'Labels change, so check it each time.';

export type Allergen = {
  key: string;
  label: string;
  /** The words and phrases to look for. */
  words: string[];
  /** Phrases that hold a word but are not the allergen ("peanut butter" is not dairy). */
  except: string[];
  /** A swap for a word, in plain words. */
  swaps: Record<string, string>;
};

export const ALLERGENS: Allergen[] = [
  {
    key: 'dairy', label: 'Dairy',
    words: ['milk', 'dairy', 'butter', 'cream', 'cheese', 'whey', 'casein', 'caseinate', 'lactose', 'ghee', 'curd', 'curds', 'lactalbumin', 'lactoglobulin', 'buttermilk', 'milkfat', 'butterfat', 'butteroil', 'milkpowder', 'yogurt', 'yoghurt', 'kefir',
      'sour cream', 'half and half', 'ice cream', 'gelato', 'custard', 'ricotta', 'mozzarella', 'parmesan', 'cheddar', 'mascarpone', 'paneer', 'creme fraiche', 'milk powder', 'evaporated milk', 'condensed milk',
      'creamer', 'brie', 'feta', 'gouda', 'provolone', 'romano', 'gruyere', 'camembert', 'halloumi', 'milk solids', 'quark', 'skyr', 'asiago',
      'goldfish', 'pancake mix'],
    except: ['peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'seed butter', 'sunflower seed butter', 'cocoa butter', 'shea butter', 'apple butter', 'coconut butter', 'butter beans', 'butter bean',
      'butter lettuce', 'butter bean', 'coconut milk', 'almond milk', 'oat milk', 'soy milk', 'rice milk', 'cashew milk', 'hemp milk', 'pea milk', 'coconut cream', 'cream of coconut', 'cream of tartar',
      'cream of wheat', 'cream of rice', 'cream soda', 'milk thistle', 'dairy free butter', 'dairy free milk', 'dairy free cheese', 'dairy free cream', 'dairy free yogurt', 'dairy free', 'non dairy', 'dairy farm', 'dairy farmer', 'bean curd', 'nut milk', 'oat cream'],
    swaps: {
      'milk': 'oat milk or soy milk, same amount',
      'butter': 'olive oil or a dairy-free spread, same amount',
      'cream': 'coconut cream, same amount',
      'sour cream': 'a dairy-free sour cream or plain soy yogurt, same amount',
      'half and half': 'oat cream or coconut cream, same amount',
      'cheese': 'a dairy-free cheese, same amount, or leave it out',
      'cheddar': 'a dairy-free cheese, same amount, or leave it out',
      'mozzarella': 'a dairy-free cheese, same amount, or leave it out',
      'parmesan': 'nutritional yeast, a little less than the amount',
      'ricotta': 'mashed firm tofu with a squeeze of lemon, same amount',
      'yogurt': 'a coconut or soy yogurt, same amount',
      'yoghurt': 'a coconut or soy yogurt, same amount',
      'buttermilk': 'oat milk with 1 tbsp lemon juice or vinegar for each cup, left to sit 5 minutes',
      'ghee': 'olive oil or coconut oil, same amount',
      'ice cream': 'a dairy-free frozen dessert',
      'evaporated milk': 'canned coconut milk, same amount',
      'condensed milk': 'sweetened condensed coconut milk, same amount',
    },
  },
  {
    key: 'eggs', label: 'Eggs',
    words: ['egg', 'albumin', 'albumen', 'ovalbumin', 'lysozyme', 'mayonnaise', 'meringue', 'mayo', 'ovomucoid', 'ovomucin', 'ovovitellin', 'eggnog', 'aioli', 'egg white', 'egg yolk', 'yolk', 'custard', 'dried egg', 'egg powder', 'eggwhite', 'eggyolk', 'livetin', 'vitellin', 'pancake mix'],
    except: ['egg free', 'egg replacer', 'eggless', 'egg free mayo', 'vegan mayonnaise', 'vegan mayo', 'egg noodle free'],
    swaps: {
      'egg': 'for baking, 1 tbsp ground flax stirred into 3 tbsp water for each egg, or 1/4 cup applesauce',
      'egg white': 'aquafaba (the liquid from a can of chickpeas), 3 tbsp for each white',
      'egg yolk': 'for sauces, 1 tbsp of oil with a little mustard for each yolk',
      'mayonnaise': 'an egg-free mayonnaise or mashed avocado, same amount',
      'mayo': 'an egg-free mayonnaise or mashed avocado, same amount',
      'meringue': 'whipped aquafaba (the liquid from a can of chickpeas)',
      'aioli': 'an egg-free mayonnaise with garlic',
      'eggnog': 'a plant-based nog',
    },
  },
  {
    key: 'peanuts', label: 'Peanuts',
    words: ['peanut', 'groundnut', 'arachis', 'goober', 'peanut flour', 'peanut oil', 'peanut butter', 'monkey nut', 'arachis oil', 'peanutbutter', 'ground nut', 'peanutoil', 'peanutflour',
      'satay', 'trail mix', 'granola', 'mixed nuts', 'nut mix', 'skippy', 'jif', 'peter pan', 'planters', 'nutter butter', 'reese', 'reeses',
      'snickers', 'pad thai', 'mole', 'mazapan'],
    except: ['peanut free'],
    swaps: {
      'satay': 'a sauce made with sunflower seed butter',
      'trail mix': 'a mix of sunflower seeds, pumpkin seeds and dried fruit',
      'peanut': 'sunflower seeds or pumpkin seeds, same amount',
      'peanut butter': 'sunflower seed butter, same amount',
      'peanut oil': 'canola oil or sunflower oil, same amount',
    },
  },
  {
    key: 'tree-nuts', label: 'Tree nuts',
    words: ['almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'brazil nut', 'pine nut', 'tree nut', 'nut', 'praline', 'marzipan', 'gianduja', 'filbert', 'chestnut', 'nutella', 'nut butter', 'nut flour', 'almond flour', 'almond milk', 'almond extract', 'almondmilk', 'treenut', 'pignoli',
      'pesto', 'pine kernel', 'trail mix', 'mixed nuts', 'nut mix', 'granola', 'nougat', 'frangipane', 'amaretti', 'amaretto', 'baklava', 'planters'],
    except: ['water chestnut', 'water chestnuts', 'nut free'],
    swaps: {
      'pesto': 'a pesto made with sunflower seeds instead of pine nuts, same amount',
      'pine kernel': 'sunflower seeds, same amount',
      'trail mix': 'a mix of sunflower seeds, pumpkin seeds and dried fruit',
      'almond': 'sunflower seeds, same amount',
      'walnut': 'sunflower seeds or pumpkin seeds, same amount',
      'pecan': 'sunflower seeds, same amount',
      'almond milk': 'oat milk, same amount',
      'almond flour': 'sunflower seed flour or oat flour, same amount',
      'nut butter': 'sunflower seed butter, same amount',
      'pine nut': 'sunflower seeds, same amount',
    },
  },
  {
    key: 'wheat', label: 'Wheat',
    words: ['wheat', 'wheatflour', 'wheatgerm', 'flour', 'semolina', 'spelt', 'farina', 'durum', 'couscous', 'bulgur', 'seitan', 'gluten', 'bread', 'breadcrumbs', 'pasta', 'noodle', 'spaghetti', 'macaroni', 'kamut', 'einkorn', 'farro', 'graham', 'panko', 'cracker', 'tortilla', 'bran', 'wheat germ', 'orzo', 'udon', 'pita', 'bagel', 'naan', 'wheatstarch', 'triticale', 'emmer', 'barley', 'rye',
      'bun', 'malt', 'beer', 'soy sauce', 'shoyu', 'oats', 'oatmeal'],
    except: ['almond flour', 'coconut flour', 'rice flour', 'corn flour', 'oat flour', 'chickpea flour', 'tapioca flour', 'potato flour', 'cassava flour', 'buckwheat flour', 'sorghum flour', 'gluten free flour',
      'gluten free bread', 'gluten free pasta', 'gluten free breadcrumbs', 'gluten free', 'rice noodle', 'rice noodles', 'corn tortilla', 'corn tortillas', 'rice pasta', 'corn pasta', 'rice cracker', 'rice crackers', 'oat bran', 'rice bran', 'sweet potato flour', 'nut flour', 'seed flour', 'bean flour'],
    swaps: {
      'flour': 'a gluten-free flour blend, same amount',
      'bread': 'gluten-free bread',
      'breadcrumbs': 'gluten-free breadcrumbs or crushed rice cereal',
      'panko': 'crushed rice cereal or gluten-free breadcrumbs',
      'pasta': 'rice pasta or corn pasta',
      'spaghetti': 'rice pasta or corn pasta',
      'macaroni': 'rice pasta or corn pasta',
      'noodle': 'rice noodles',
      'couscous': 'rice or quinoa, same amount',
      'tortilla': 'corn tortillas',
      'cracker': 'rice crackers',
    },
  },
  {
    key: 'soy', label: 'Soy',
    words: ['soy', 'soya', 'soybean', 'edamame', 'tofu', 'tempeh', 'miso', 'tamari', 'shoyu', 'natto', 'textured vegetable protein', 'soy sauce', 'soy lecithin', 'soy milk', 'soy flour', 'bean curd', 'tvp', 'soyabean', 'soybeanoil', 'soylecithin', 'soyflour', 'soysauce'],
    except: ['soy free'],
    swaps: {
      'soy sauce': 'coconut aminos, same amount',
      'soy': 'coconut aminos, same amount',
      'tamari': 'coconut aminos, same amount',
      'soy milk': 'oat milk, same amount',
      'tofu': 'chickpeas or white beans, same amount',
      'miso': 'a little salt and a splash of broth',
    },
  },
  {
    key: 'fish', label: 'Fish',
    words: ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'halibut', 'trout', 'anchovy', 'sardine', 'mackerel', 'haddock', 'bass', 'snapper', 'herring', 'pollock', 'catfish', 'fish sauce', 'worcestershire', 'fish oil', 'surimi', 'swordfish', 'mahi', 'flounder', 'perch', 'pike', 'carp', 'eel', 'grouper', 'monkfish', 'bonito', 'codfish', 'whitefish', 'roe', 'caviar', 'dashi', 'hake', 'sole', 'swai', 'whiting', 'basa', 'turbot'],
    except: ['fish free', 'sole distributor', 'sole source', 'sole importer', 'sole manufacturer'],
    swaps: {
      'fish sauce': 'a little soy sauce and lime juice, if soy is fine for you',
      'worcestershire': 'a little balsamic vinegar with a pinch of salt',
      'anchovy': 'capers, chopped',
    },
  },
  {
    key: 'shellfish', label: 'Shellfish',
    words: ['shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crawfish', 'crayfish', 'clam', 'mussel', 'oyster', 'scallop', 'squid', 'calamari', 'abalone', 'krill', 'langoustine', 'oyster sauce', 'cockle', 'whelk', 'octopus', 'cuttlefish', 'crustacean', 'mollusk', 'mollusc', 'crabmeat', 'lobstermeat', 'shell fish'],
    except: ['crab apple', 'crab apples', 'oyster mushroom', 'oyster mushrooms', 'king oyster mushroom', 'shellfish free', 'oyster cracker', 'oyster crackers'],
    swaps: {
      'oyster sauce': 'a little soy sauce with a pinch of sugar, if soy is fine for you',
    },
  },
  {
    key: 'sesame', label: 'Sesame',
    words: ['sesame', 'tahini', 'benne', 'gomasio', 'sesame oil', 'sesame seed', 'sesame paste', 'halvah', 'halva', 'hummus', 'hummous', 'houmous', 'hommus'],
    except: ['sesame free'],
    swaps: {
      'tahini': 'sunflower seed butter, same amount',
      'sesame oil': 'a little olive oil',
      'sesame': 'poppy seeds or leave them out',
    },
  },
];

// ---------- Spanish label words (US and Mexican labels) ----------
// Accents do not matter: matching strips them, so "maní" and "mani" are the same word. A plural is found from the singular.
const NO = (...what: string[]) => what.flatMap((w) => [`sin ${w}`, `libre de ${w}`]);
const SPANISH: Record<string, { words: string[]; except: string[] }> = {
  dairy: {
    words: ['leche', 'lactea', 'grasa butirica', 'mantequilla', 'crema', 'queso', 'suero', 'suero de leche', 'caseina', 'caseinato', 'lactosa', 'lactosuero', 'lacteo', 'yogur', 'nata', 'requeson', 'helado', 'leche en polvo', 'crema agria',
      'media crema', 'queso crema', 'crema de leche', 'natilla', 'cuajada', 'leche condensada', 'leche evaporada'],
    except: ['leche de coco', 'leche de almendra', 'leche de avena', 'leche de soya', 'leche de soja', 'leche de arroz', 'leche de anacardo', 'leche de nuez', 'crema de coco', 'crema de tartaro', 'crema de trigo',
      'crema de arroz', 'crema de cacahuate', 'crema de almendra', 'crema de avellana', 'nata de coco', 'mantequilla de cacahuate', 'mantequilla de mani', 'mantequilla de almendra', 'mantequilla de nuez',
      'mantequilla de cacao', 'mantequilla de karite', 'mantequilla de anacardo', ...NO('leche', 'lactosa', 'lacteos')],
  },
  eggs: {
    words: ['huevo', 'yema', 'claras', 'clara de huevo', 'mayonesa', 'merengue', 'albumina', 'ovoalbumina', 'lisozima', 'ovomucoide', 'ponche de huevo', 'huevo en polvo'],
    except: ['mayonesa vegana', ...NO('huevo')],
  },
  peanuts: {
    words: ['cacahuate', 'cacahuete', 'mani', 'aceite de cacahuate', 'mezcla de frutos secos', 'mazapan', 'mole'],
    except: NO('cacahuate', 'cacahuete', 'mani'),
  },
  'tree-nuts': {
    words: ['pesto', 'turron', 'baklava', 'nuez', 'almendra', 'maranon', 'anacardo', 'pistache', 'pistacho', 'avellana', 'pacana', 'pecana', 'pinon', 'castana', 'marzapan', 'mazapan', 'frutos secos', 'fruto seco', 'nuez de la india', 'nuez de brasil', 'nuez de castilla'],
    except: ['nuez moscada', 'castana de agua', ...NO('nueces', 'nuez', 'frutos secos')],
  },
  wheat: {
    words: ['trigo', 'harina', 'cebada', 'centeno', 'semola', 'cuscus', 'espelta', 'salvado', 'fideo', 'espagueti', 'macarron', 'pan blanco', 'pan integral', 'pan molido', 'pan rallado', 'pan de caja', 'pan tostado',
      'pan dulce', 'pan de trigo', 'empanizador', 'galleta'],
    except: ['trigo sarraceno', 'harina de trigo sarraceno', 'harina de maiz', 'harina de arroz', 'harina de almendra', 'harina de coco', 'harina de avena', 'harina de garbanzo', 'harina de tapioca', 'harina de papa',
      'harina de yuca', 'harina de nixtamal', 'tortilla de maiz', 'pasta de arroz', 'fideos de arroz', 'galleta de arroz', 'pan sin gluten', 'pasta sin gluten', 'galleta sin gluten', 'harina sin gluten',
      'tortilla sin gluten', 'fideo sin gluten', ...NO('gluten', 'trigo')],
  },
  soy: {
    words: ['soja'],
    except: NO('soya', 'soja'),
  },
  fish: {
    words: ['pescado', 'atun', 'bacalao', 'sardina', 'anchoa', 'caballa', 'trucha', 'merluza', 'huachinango', 'mojarra', 'robalo', 'lubina', 'arenque', 'abadejo', 'pez espada', 'bagre', 'salsa inglesa', 'salsa de pescado',
      'aceite de pescado', 'pez'],
    except: ['se basa', 'basa en', ...NO('pescado')],
  },
  shellfish: {
    words: ['mariscos', 'marisco', 'camaron', 'gamba', 'langostino', 'cangrejo', 'jaiba', 'langosta', 'almeja', 'mejillon', 'ostion', 'ostra', 'vieira', 'calamar', 'pulpo', 'sepia', 'abulon', 'crustaceo', 'molusco',
      'salsa de ostion', 'salsa de ostra'],
    except: ['hongo ostra', 'hongos ostra', 'seta ostra', 'setas ostra', ...NO('mariscos', 'marisco')],
  },
  sesame: {
    words: ['ajonjoli', 'sesamo', 'tahina', 'tahin', 'semilla de ajonjoli', 'aceite de ajonjoli'],
    except: NO('ajonjoli', 'sesamo'),
  },
};
for (const a of ALLERGENS) {
  const more = SPANISH[a.key];
  if (!more) continue;
  a.words.push(...more.words);
  a.except.push(...more.except);
}
// A Spanish word gets the swap of its English twin.
const TWINS: Record<string, [string, string][]> = {
  dairy: [['leche', 'milk'], ['mantequilla', 'butter'], ['crema', 'cream'], ['queso', 'cheese'], ['yogur', 'yogurt'], ['helado', 'ice cream']],
  eggs: [['huevo', 'egg'], ['mayonesa', 'mayonnaise'], ['merengue', 'meringue']],
  wheat: [['harina', 'flour'], ['galleta', 'cracker']],
  soy: [['soja', 'soy']],
  sesame: [['tahina', 'tahini']],
};
for (const a of ALLERGENS) for (const [spanish, english] of TWINS[a.key] ?? []) if (a.swaps[english]) a.swaps[spanish] = a.swaps[english]!;

const byKey = new Map(ALLERGENS.map((a) => [a.key, a]));
export const allergenOf = (key: string): Allergen | undefined => byKey.get(key);

// ---------- matching ----------

/** The text with joined and wide letters written plainly ("ﬁsh" is "fish"), marks and invisible characters taken out, in lowercase. */
function plain(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/[\ufb00-\ufb06\uff01-\uff5e]/g, (c) => c.normalize('NFKC')).normalize('NFD').replace(/[\u0300-\u036f\u200c\u200d\u2060]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ı/g, 'i').replace(/(?<=[a-z])['’‘](?=[a-z])/g, '').replace(/half\s*&\s*half/g, 'half and half');
}

/** Lowercase letters and digits only, in words: "Butter-milk (2%)" becomes ["butter", "milk", "2"]. */
export function tokens(text: string): string[] {
  return plain(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** The same word, allowing a plural on the text's side: milk and milks, berry and berries, egg and eggs. */
function same(seen: string, wanted: string): boolean {
  if (seen === wanted || seen === `${wanted}s` || seen === `${wanted}es`) return true;
  // Spanish: nuez, nueces.
  if (wanted.endsWith('z') && seen === `${wanted.slice(0, -1)}ces`) return true;
  return wanted.length > 2 && wanted.endsWith('y') && seen === `${wanted.slice(0, -1)}ies`;
}

/** Every word that `same` would call the same as this one, so a word is looked up instead of compared with each in the list. */
function wordsOf(seen: string): string[] {
  const out = [seen];
  if (seen.endsWith('s')) out.push(seen.slice(0, -1));
  if (seen.endsWith('es')) out.push(seen.slice(0, -2));
  if (seen.endsWith('ces')) out.push(`${seen.slice(0, -3)}z`);
  if (seen.endsWith('ies')) out.push(`${seen.slice(0, -3)}y`);
  return out;
}

/** A word as a photo reader can mistake it: 0 for o, 1 or l for i, rn for m ("M1LK", "rnilk"). Two that come out alike are taken as the same. */
const blurred = (word: string): string => word.replace(/0/g, 'o').replace(/[1l]/g, 'i').replace(/rn/g, 'm');

/** What stands between two words: nothing but a space or a hyphen, a new line, the end of a sentence, or anything else (a comma, a bullet, a slash, a tab). */
type Gap = 'joined' | 'line' | 'apart' | 'end';
type Seen = { words: string[]; gaps: Gap[]; at: Map<string, number[]> };

function read(text: string): Seen {
  const words: string[] = [];
  const gaps: Gap[] = []; // gaps[i] is what stands before words[i]
  const at = new Map<string, number[]>();
  const put = (key: string, i: number) => { const list = at.get(key); if (!list) at.set(key, [i]); else if (list[list.length - 1] !== i) list.push(i); };
  const source = plain(text);
  let end = 0;
  for (const m of source.matchAll(/[a-z0-9]+/g)) {
    const between = source.slice(end, m.index);
    end = m.index + m[0].length;
    const i = words.length;
    words.push(m[0]);
    gaps.push(/^(?: *|%? +|[-‐‑\u00ad])$/.test(between) ? 'joined' : /^\s+$/.test(between) && !between.includes('\t') ? 'line' : /[.!?](?:\s|$)/.test(between) ? 'end' : 'apart');
    for (const w of wordsOf(m[0])) { put(w, i); put(`~${blurred(w)}`, i); }
  }
  return { words, gaps, at };
}

/** Where the phrase sits in the words: the index of the first word, for each place it is found. */
function places(seen: Seen, phrase: string[], slips: boolean): number[] {
  const first = phrase[0];
  if (first === undefined) return [];
  // A slip of the photo reader is only looked for in a word by itself of three letters or more, and not for a household's own words.
  if (phrase.length === 1) return seen.at.get(slips && first.length > 2 ? `~${blurred(first)}` : first) ?? [];
  return (seen.at.get(first) ?? []).filter((i) => i + phrase.length <= seen.words.length && phrase.every((w, j) => same(seen.words[i + j]!, w)));
}

/** In a "contains" sentence ("CONTAINS: WHEAT SOY MILK"), not in "contains 2% or less of". Looks back 20 words at most. */
function afterContains(seen: Seen, at: number): boolean {
  for (let j = at; j > 0 && j > at - 20; j -= 1) {
    if (seen.gaps[j] === 'end') return false;
    const before = seen.words[j - 1]!;
    if (before === 'less') return false;
    if (/^(contains?|contiene)$/.test(before)) return true;
  }
  return false;
}

/**
 * Where a phrase that only looks like a word may be skipped. "Soy, milk" is two foods, not soy milk, so it never reaches
 * across a comma, a bullet, a new line or the like. "6 eggs free-range" is not egg free. And where the label says what it
 * contains ("CONTAINS: WHEAT SOY MILK"), or names milk chocolate, the milk is taken as real. When it can't be told, the
 * food is named: one wrongly named is safer than one missed.
 */
function skipped(seen: Seen, phrase: string[]): number[] {
  const last = phrase[phrase.length - 1];
  return places(seen, phrase, false).filter((i) => {
    const to = i + phrase.length;
    for (let j = i + 1; j < to; j += 1) if (seen.gaps[j] !== 'joined') return false;
    if (last === 'free' && (phrase.some((w, j) => seen.words[i + j] !== w) || seen.words[to] === 'range')) return false;
    return last !== 'milk' || (seen.words[to] !== 'chocolate' && !afterContains(seen, i));
  });
}

export type Term = { allergen: string; word: string };
export type Hit = { allergen: string; word: string };

/** The words to look for, made ready once for a whole list of labels or recipe lines. */
type Ready = { allergen: string; terms: { word: string; parts: string[]; slips: boolean }[]; except: string[][] }[];
const readied = new WeakMap<Term[], Ready>();
function ready(terms: Term[]): Ready {
  const before = readied.get(terms);
  if (before) return before;
  const made: Ready = [...new Set(terms.map((t) => t.allergen))].map((allergen) => ({
    allergen,
    terms: terms.filter((t) => t.allergen === allergen).map((t) => ({ word: t.word, parts: tokens(t.word), slips: byKey.get(allergen)?.words.includes(t.word) ?? false })).filter((t) => t.parts.length > 0).sort((a, b) => b.parts.length - a.parts.length),
    except: (byKey.get(allergen)?.except ?? []).map(tokens),
  }));
  readied.set(terms, made);
  return made;
}

/**
 * The watched words found in a text. A longer word wins over a shorter one it holds ("sour cream" is found, not also
 * "cream"), and a phrase that only looks like a word ("peanut butter" for dairy, "cream of tartar") is skipped.
 * Whole words only: "egg" is not in "eggplant".
 */
export function findWords(text: string, terms: Term[]): Hit[] {
  const lists = ready(terms);
  const out = findIn(read(text), lists);
  const add = (hits: Hit[]) => { for (const h of hits) if (!out.some((o) => o.allergen === h.allergen && o.word === h.word)) out.push(h); };
  // A word split by a hyphen at a line break ("pea-nuts") is also looked for joined, and one a photo ran onto "contains" apart.
  // Only the joined word on its own is looked up, so "gluten-free bread" is not read as "glutenfree bread".
  const source = plain(text);
  const extra = [...source.matchAll(/([a-z]+)(?:[-‐‑\u00ad]+\s*|[\u200b\ufeff]+)(?=([a-z]+))/g)].map((m) => `${m[1]}${m[2]}`);
  for (const m of source.matchAll(/\b(?:contains|contiene)([a-z]{3,})/g)) extra.push(m[1]!);
  if (extra.length > 0) add(findIn(read(extra.join(', ')), lists.map((l) => ({ ...l, terms: l.terms.filter((t) => t.parts.length === 1) }))));
  return out;
}

function findIn(seen: Seen, lists: Ready): Hit[] {
  if (seen.words.length === 0) return [];
  const found: Hit[] = [];
  const keys = new Set<string>();
  for (const { allergen, terms, except } of lists) {
    const used = new Set<number>();
    for (const phrase of except) for (const at of skipped(seen, phrase)) for (let j = 0; j < phrase.length; j += 1) used.add(at + j);
    for (const t of terms) {
      for (const at of places(seen, t.parts, t.slips)) {
        const span = t.parts.map((_, j) => at + j);
        if (span.some((i) => used.has(i))) continue;
        for (const i of span) used.add(i);
        const key = `${allergen}|${t.word}`;
        if (!keys.has(key)) { keys.add(key); found.push({ allergen, word: t.word }); }
      }
    }
  }
  return found;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 9" for 2026-12-09. */
export function shortDay(day: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${MONTHS[Number(m[1]) - 1] ?? ''} ${Number(m[2])}` : day;
}

/** What a check found, in words that never promise anything. */
export function resultLine(day: string, found: { allergen: string; word: string }[], readable: Readable = 'ok'): string {
  const when = shortDay(day);
  const words = found.map((f) => `${f.word} (${(byKey.get(f.allergen)?.label ?? f.allergen).toLowerCase()})`).join(', ');
  if (readable === 'none') return `Checked on ${when}: could not read this label, so nothing was checked. Read it yourself.`;
  if (readable === 'partly') {
    return found.length === 0
      ? `Checked on ${when}: could not read all of this label. No watched words were found in the part that could be read. Read the rest yourself.`
      : `Checked on ${when}: found ${words}. Life Is could not read part of this label, so read the rest yourself.`;
  }
  if (found.length === 0) return `Checked on ${when}: none of your watched words found. It knows English and Spanish words only. ${CHECK_AGAIN}`;
  return `Checked on ${when}: found ${words}`;
}

/** How much of a label the check could read: all of it, part of it (letters or words it has no list for), or none. */
export type Readable = 'ok' | 'partly' | 'none';

/**
 * Common label words of other languages that use the same letters (French, German, Italian, Portuguese, Dutch). Words that
 * are also English or Spanish are left out ("farina", "sale", "latte"). One of them means the label is not in a language
 * the word lists know.
 */
const OTHER_LANGUAGE = new Set([
  'lait', 'oeufs', 'oeuf', 'farine', 'ble', 'sucre', 'beurre', 'arachides', 'noix', 'poisson', 'crevettes', 'avoine', 'huile', 'fromage', 'contient', 'peut',
  'zutaten', 'milch', 'eier', 'weizenmehl', 'weizen', 'zucker', 'salz', 'enthalt', 'spuren', 'nusse', 'erdnusse', 'haselnusse', 'sojabohnen', 'mehl', 'kase', 'fisch', 'krebstiere',
  'ingredienti', 'uova', 'zucchero', 'frumento', 'noci', 'arachidi', 'pesce', 'formaggio', 'burro',
  'leite', 'ovos', 'farinha', 'acucar', 'amendoim', 'amendoins', 'castanhas', 'peixe', 'manteiga', 'contem', 'conter',
  'melk', 'eieren', 'tarwe', 'suiker', 'zout', 'pindas', 'noten', 'ingredienten', 'bevat',
]);

/** A Greek letter standing alone against Latin letters or digits, as in "β-carotene", "α-tocopherol" or "30 μg". */
function lonelyGreek(chars: string[], at: number): boolean {
  if (!/\p{Script=Greek}/u.test(chars[at]!)) return false;
  const isLatin = (ch: string | undefined) => ch !== undefined && /[\p{Script=Latin}\d]/u.test(ch);
  const isOtherLetter = (ch: string | undefined) => ch !== undefined && /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch);
  if (isOtherLetter(chars[at - 1]) || isOtherLetter(chars[at + 1])) return false;
  const after = /[-‐‑]/.test(chars[at + 1] ?? '') ? chars[at + 2] : chars[at + 1];
  const before = /[-‐‑]/.test(chars[at - 1] ?? '') ? chars[at - 2] : chars[at - 1];
  return isLatin(after) || isLatin(before);
}

export function readableOf(text: string): Readable {
  const chars = [...text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/gi, 'o')];
  const letters = chars.map((ch, i) => ({ ch, i })).filter((l) => /\p{L}/u.test(l.ch));
  if (letters.length === 0) return 'none';
  const latin = letters.filter((l) => /\p{Script=Latin}/u.test(l.ch));
  if (latin.length === 0) return 'none';
  // Any letter from another writing system (not a lone Greek letter) means part of the label is in words the lists do not have.
  if (letters.some((l) => !/\p{Script=Latin}/u.test(l.ch) && !lonelyGreek(chars, l.i))) return 'partly';
  // A label as long as the most that is kept was cut there, so its end was never looked at.
  if (text.length >= MAX_TEXT) return 'partly';
  return tokens(text).some((w) => OTHER_LANGUAGE.has(w)) ? 'partly' : 'ok';
}

// ---------- the household's choices ----------

export type SwapRow = { word: string; allergen: string; text: string; changed: boolean; added: boolean; removed: boolean };
export type AllergenView = {
  key: string; label: string; watching: boolean; person: string | null;
  words: { word: string; id: number | null }[];
  swaps: SwapRow[];
};
export type Flag = { allergen: string; label: string; word: string; swap: string | null };
export type FoodCheck = { ingredient_id: number; name: string; checked_on: string | null; found: Hit[]; readable: Readable; text: string | null; line: string | null };

const MAX_WORD = 60;
const MAX_SWAP = 300;
const MAX_TEXT = 6000;

export function allergies(db: Db, viewer: number, clock: Clock = () => new Date()) {
  const reach = (q: Queries) => reachOf(q, viewer);

  async function watched(q: Queries): Promise<{ allergen: string; person: string | null }[]> {
    const ids = await reach(q);
    const rows = await q.all<{ allergen: string; person: string | null }>(`SELECT allergen, person FROM allergen_watch WHERE ${within('owner_id', ids)} ORDER BY id`);
    const done = new Set<string>();
    return rows.filter((r) => byKey.has(r.allergen) && !done.has(r.allergen) && done.add(r.allergen));
  }

  async function ownWords(q: Queries): Promise<{ id: number; allergen: string; word: string }[]> {
    const ids = await reach(q);
    return q.all(`SELECT id, allergen, word FROM allergen_words WHERE ${within('owner_id', ids)} ORDER BY word COLLATE NOCASE, id`);
  }

  async function swapRows(q: Queries): Promise<{ id: number; word: string; allergen: string; swap: string }[]> {
    const ids = await reach(q);
    return q.all(`SELECT id, word, allergen, swap FROM allergen_swaps WHERE ${within('owner_id', ids)} ORDER BY id`);
  }

  /** The words to look for: the built-in words and the household's own, for the allergens it watches. */
  async function termsOf(q: Queries): Promise<{ terms: Term[]; watching: { allergen: string; person: string | null }[] }> {
    const watching = await watched(q);
    const on = new Set(watching.map((w) => w.allergen));
    const terms: Term[] = [];
    for (const a of ALLERGENS) if (on.has(a.key)) for (const word of a.words) terms.push({ allergen: a.key, word });
    for (const w of await ownWords(q)) if (on.has(w.allergen)) terms.push({ allergen: w.allergen, word: w.word.toLowerCase() });
    return { terms, watching };
  }

  /** The swap for a word: the household's if it made one (empty means it removed the built-in one), else the built-in one. */
  function swapFor(rows: { word: string; swap: string }[], allergen: string, word: string): string | null {
    const mine = [...rows].reverse().find((r) => labelKey(r.word) === labelKey(word));
    if (mine) return mine.swap || null;
    return byKey.get(allergen)?.swaps[word] ?? null;
  }

  async function mustBeKnown(allergen: string): Promise<Allergen> {
    const known = byKey.get(allergen);
    if (!known) throw new Problem(400, 'That is not one of the allergens in the list.');
    return known;
  }

  const api = {
    /** Everything the setup screen shows. */
    async setup() {
      const watching = await watched(db);
      const own = await ownWords(db);
      const swaps = await swapRows(db);
      const list: AllergenView[] = ALLERGENS.map((a) => {
        const w = watching.find((x) => x.allergen === a.key);
        const words = [
          ...a.words.map((word) => ({ word, id: null as number | null })),
          ...own.filter((o) => o.allergen === a.key).map((o) => ({ word: o.word, id: o.id })),
        ];
        const wanted = new Set<string>([...Object.keys(a.swaps), ...swaps.filter((s) => s.allergen === a.key).map((s) => labelKey(s.word))]);
        const rows: SwapRow[] = [...wanted].sort().map((word) => {
          const made = [...swaps].reverse().find((s) => labelKey(s.word) === word);
          const built = a.swaps[word] ?? null;
          return { word, allergen: a.key, text: made ? made.swap : built ?? '', changed: Boolean(made) && built !== null, added: Boolean(made) && built === null, removed: Boolean(made) && made!.swap === '' };
        });
        return { key: a.key, label: a.label, watching: Boolean(w), person: w?.person ?? null, words, swaps: rows };
      });
      return { on: watching.length > 0, line: ALLERGY_LINE, allergens: list };
    },

    /** Starts or stops watching an allergen, for a person if named. */
    async watch(allergen: string, on: boolean, person?: string | null) {
      await mustBeKnown(allergen);
      const ids = await reach(db);
      const name = clean(person ?? '', 60);
      await atomic(db, async (tx) => {
        const there = await tx.get<{ id: number }>(`SELECT id FROM allergen_watch WHERE allergen = ? AND ${within('owner_id', ids)} ORDER BY id LIMIT 1`, [allergen]);
        if (!on) { await tx.run(`DELETE FROM allergen_watch WHERE allergen = ? AND ${within('owner_id', ids)}`, [allergen]); return; }
        if (there) await tx.run('UPDATE allergen_watch SET person = ? WHERE id = ?', [name, there.id]);
        else await tx.run('INSERT INTO allergen_watch (owner_id, allergen, person, created_at) VALUES (?, ?, ?, ?)', [viewer, allergen, name, stamp(clock())]);
      });
      return api.setup();
    },

    async addWord(allergen: string, word: string) {
      await mustBeKnown(allergen);
      const text = clean(word, MAX_WORD)?.toLowerCase();
      if (!text || tokens(text).length === 0) throw new Problem(400, 'Type the word to look for.');
      const ids = await reach(db);
      const there = await db.get(`SELECT 1 AS one FROM allergen_words WHERE allergen = ? AND LOWER(word) = ? AND ${within('owner_id', ids)}`, [allergen, text]);
      const built = byKey.get(allergen)!.words.includes(text);
      if (!there && !built) await db.run('INSERT INTO allergen_words (owner_id, allergen, word, created_at) VALUES (?, ?, ?, ?)', [viewer, allergen, text, stamp(clock())]);
      return api.setup();
    },

    async removeWord(id: number) {
      const ids = await reach(db);
      const row = await db.get<{ id: number }>(`SELECT id FROM allergen_words WHERE id = ? AND ${within('owner_id', ids)}`, [id]);
      if (!row) throw new Problem(404, "That word isn't here anymore.");
      await db.run('DELETE FROM allergen_words WHERE id = ?', [id]);
      return api.setup();
    },

    /** Adds or changes the swap for a word. Empty text removes it (a built-in one stays out of the list until it is put back). */
    async setSwap(allergen: string, word: string, text: string | null) {
      await mustBeKnown(allergen);
      const key = labelKey(word ?? '');
      if (!key) throw new Problem(400, 'Say which word the swap is for.');
      const swap = clean(text ?? '', MAX_SWAP) ?? '';
      const ids = await reach(db);
      await atomic(db, async (tx) => {
        const built = byKey.get(allergen)!.swaps[key] ?? null;
        await tx.run(`DELETE FROM allergen_swaps WHERE LOWER(word) = ? AND allergen = ? AND ${within('owner_id', ids)}`, [key, allergen]);
        // A swap that is the same as the built-in one, or an empty one for a word with none, needs no row.
        if (swap === (built ?? '')) return;
        await tx.run('INSERT INTO allergen_swaps (owner_id, allergen, word, swap, created_at) VALUES (?, ?, ?, ?, ?)', [viewer, allergen, key, swap, stamp(clock())]);
      });
      return api.setup();
    },

    /** Puts a word's swap back to the built-in one. */
    async resetSwap(allergen: string, word: string) {
      await mustBeKnown(allergen);
      const ids = await reach(db);
      await db.run(`DELETE FROM allergen_swaps WHERE LOWER(word) = ? AND allergen = ? AND ${within('owner_id', ids)}`, [labelKey(word), allergen]);
      return api.setup();
    },

    /** The flags on a text: each watched word found, with its swap. */
    async flagsFor(text: string): Promise<Flag[]> {
      const { terms } = await termsOf(db);
      if (terms.length === 0) return [];
      const swaps = await swapRows(db);
      return findWords(text, terms).map((h) => ({ allergen: h.allergen, label: byKey.get(h.allergen)!.label, word: h.word, swap: swapFor(swaps, h.allergen, h.word) }));
    },

    /** The flags on each of several short texts (meals typed by name), in the same order. Empty while nothing is watched. */
    async textFlags(texts: string[]): Promise<{ on: boolean; flags: Flag[][] }> {
      const { terms, watching } = await termsOf(db);
      const swaps = terms.length > 0 ? await swapRows(db) : [];
      const flags = texts.slice(0, 500).map((text) => terms.length === 0 ? [] : findWords(text, terms).map((h) => ({ allergen: h.allergen, label: byKey.get(h.allergen)!.label, word: h.word, swap: swapFor(swaps, h.allergen, h.word) })));
      return { on: watching.length > 0, flags };
    },

    /** The flags on each ingredient line of a recipe, by the line's id. Empty while nothing is watched. */
    async recipe(recipeId: number) {
      const ids = await reach(db);
      const lines = await db.all<{ id: number; text: string }>(
        `SELECT l.id, l.text FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE l.recipe_id = ? AND l.part = 'ingredients' AND l.is_heading = 0 AND ${within('r.owner_id', ids)} ORDER BY l.sort_order`, [recipeId]);
      const { watching } = await termsOf(db);
      const flags: Record<string, Flag[]> = {};
      if (watching.length > 0) for (const l of lines) { const f = await api.flagsFor(l.text); if (f.length) flags[String(l.id)] = f; }
      return { on: watching.length > 0, flags, people: watching.filter((w) => w.person).map((w) => ({ allergen: w.allergen, person: w.person })) };
    },

    /**
     * The recipes that hold a watched word in an ingredient line, and, by recipe id, the words found for each allergen, so a
     * planned meal can say what it holds ("Dairy: milk, butter").
     */
    async recipeIds(): Promise<{ on: boolean; ids: number[]; found: Record<string, { allergen: string; label: string; words: string[] }[]> }> {
      const { terms, watching } = await termsOf(db);
      if (terms.length === 0) return { on: false, ids: [], found: {} };
      const ids = await reach(db);
      const lines = await db.all<{ recipe_id: number; text: string }>(
        `SELECT l.recipe_id, l.text FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE l.part = 'ingredients' AND l.is_heading = 0 AND ${within('r.owner_id', ids)} ORDER BY l.recipe_id, l.sort_order`);
      const hit = new Map<number, Map<string, Set<string>>>();
      for (const l of lines) {
        for (const h of findWords(l.text, terms)) {
          const recipe = hit.get(l.recipe_id) ?? hit.set(l.recipe_id, new Map()).get(l.recipe_id)!;
          (recipe.get(h.allergen) ?? recipe.set(h.allergen, new Set()).get(h.allergen)!).add(h.word);
        }
      }
      const found = Object.fromEntries([...hit].map(([id, by]) => [String(id), [...by].map(([allergen, words]) => ({ allergen, label: byKey.get(allergen)!.label, words: [...words] }))]));
      return { on: watching.length > 0, ids: [...hit.keys()], found };
    },

    /**
     * Checks a label's words, and keeps the day and what was found on the food when one is named.
     * `text` is what was typed, pasted or read off a photo on the device.
     */
    async check(text: string, ingredientId: number | null) {
      const { terms } = await termsOf(db);
      if (terms.length === 0) throw new Problem(409, 'Pick the allergens to watch first, in Settings.');
      const words = clean(text, MAX_TEXT);
      if (!words) throw new Problem(400, 'Type or paste the ingredients, or take a photo of them.');
      const day = todayOf(clock);
      const swaps = await swapRows(db);
      const found = findWords(words, terms);
      const readable = readableOf(words);
      if (ingredientId !== null) {
        const ids = await reach(db);
        const row = await db.get<{ id: number }>(`SELECT id FROM ingredients WHERE id = ? AND ${within('owner_id', ids)}`, [ingredientId]);
        if (!row) throw new Problem(404, "That food isn't here anymore. It may have been deleted.");
        await db.run('UPDATE ingredients SET allergen_checked_on = ?, allergen_found = ?, allergen_text = ? WHERE id = ?', [day, JSON.stringify(found), words, ingredientId]);
      }
      return {
        checked_on: day, line: resultLine(day, found, readable), readable, text: words,
        found: found.map((h) => ({ ...h, label: byKey.get(h.allergen)!.label, swap: swapFor(swaps, h.allergen, h.word) })),
      };
    },

    /** The last check on each food that has one, and the grocery lines that say "Check the label". */
    async status() {
      const { terms, watching } = await termsOf(db);
      const ids = await reach(db);
      const foods: FoodCheck[] = (await db.all<{ id: number; name: string; allergen_checked_on: string | null; allergen_found: string | null; allergen_text: string | null }>(
        `SELECT id, name, allergen_checked_on, allergen_found, allergen_text FROM ingredients WHERE ${within('owner_id', ids)} AND allergen_checked_on IS NOT NULL`)).map((r) => {
        let found: Hit[] = [];
        try { found = JSON.parse(r.allergen_found ?? '[]') as Hit[]; } catch { found = []; }
        // A label checked before the lists grew is worked out again from its kept text with the words watched now, joined with what was stored.
        if (r.allergen_text) {
          for (const h of findWords(r.allergen_text, terms)) if (!found.some((f) => f.allergen === h.allergen && f.word === h.word)) found = [...found, h];
        }
        // The kept text says how much could be read, so no stored result needs to change.
        const readable = r.allergen_text ? readableOf(r.allergen_text) : 'ok';
        return { ingredient_id: r.id, name: r.name, checked_on: r.allergen_checked_on, found, readable, text: r.allergen_text, line: r.allergen_checked_on ? resultLine(r.allergen_checked_on, found, readable) : null };
      });
      const flaggedBefore = new Set(foods.filter((f) => f.found.length > 0 || f.readable !== 'ok').map((f) => f.ingredient_id));
      const lines = await db.all<{ id: number; label: string; ingredient_id: number | null; done: number }>(`SELECT id, label, ingredient_id, done FROM grocery WHERE ${within('owner_id', ids)} AND done = 0`);
      const check: number[] = [];
      if (watching.length > 0) for (const l of lines) {
        if ((l.ingredient_id !== null && flaggedBefore.has(l.ingredient_id)) || findWords(l.label, terms).length > 0) check.push(l.id);
      }
      return { on: watching.length > 0, line: ALLERGY_LINE, foods, grocery_ids: check };
    },
  };
  return api;
}

export type Allergies = ReturnType<typeof allergies>;

/** The download's rows: what the household watches, its own words, its changed swaps, and the last check of each food. */
export async function allergyRows(q: Queries, ids: number[]) {
  const watch = await q.all<{ allergen: string; person: string | null }>(`SELECT allergen, person FROM allergen_watch WHERE ${within('owner_id', ids)} ORDER BY id`);
  const words = await q.all<{ allergen: string; word: string }>(`SELECT allergen, word FROM allergen_words WHERE ${within('owner_id', ids)} ORDER BY allergen, word`);
  const swaps = await q.all<{ allergen: string; word: string; swap: string }>(`SELECT allergen, word, swap FROM allergen_swaps WHERE ${within('owner_id', ids)} ORDER BY allergen, word`);
  const checks = await q.all<{ name: string; allergen_checked_on: string; allergen_found: string | null; allergen_text: string | null }>(
    `SELECT name, allergen_checked_on, allergen_found, allergen_text FROM ingredients WHERE ${within('owner_id', ids)} AND allergen_checked_on IS NOT NULL ORDER BY name COLLATE NOCASE`);
  return { watch, words, swaps, checks };
}
