/** Which food a line means: the reading that links recipes, the pantry and the grocery list. */
import { describe, expect, it } from 'vitest';
import { alike, foodKey, forShopper, mayBeSame, neverBought, plainName, readChoices, readLine, sameFoodKeys } from '../src/foodWords.ts';

describe('reading the food out of a line', () => {
  it.each([
    // The words that only describe are set aside, and kept as the note.
    ['2 large eggs', 2, null, 'eggs', 'large eggs', 'large'],
    ['1 large onion', 1, null, 'onion', 'large onion', 'large'],
    ['1 cup chopped onion', 1, 'cup', 'onion', 'chopped onion', 'chopped'],
    ['3 ripe bananas, mashed', 3, null, 'bananas', 'ripe bananas', 'ripe, mashed'],
    ['500 ml warm water', 500, 'ml', 'water', 'warm water', 'warm'],
    ['2 cups thinly-sliced red onion', 2, 'cup', 'red onion', 'thinly-sliced red onion', 'thinly sliced'],
    ['2 small yellow onions, peeled and quartered', 2, null, 'yellow onions', 'small yellow onions', 'small, peeled and quartered'],
    ['peeled and deveined shrimp', null, null, 'shrimp', 'peeled and deveined shrimp', 'peeled, deveined'],
    ['1 cup packed light brown sugar', 1, 'cup', 'light brown sugar', 'packed light brown sugar', 'packed'],
    // Words that could name a different food stay.
    ['1 pound ground beef', 1, 'lb', 'ground beef', 'ground beef', null],
    ['2 tablespoons unsalted butter, melted', 2, 'tbsp', 'unsalted butter', 'unsalted butter', 'melted'],
    ['1/2 cup (1 stick) unsalted butter, softened', 0.5, 'cup', 'unsalted butter', 'unsalted butter', 'softened'],
    ['8 ounces cold cuts', 8, 'oz', 'cold cuts', 'cold cuts', null],
    ['2 tbsp olive oil', 2, 'tbsp', 'olive oil', 'olive oil', null],
    ['12 lasagne sheets', 12, null, 'lasagne sheets', 'lasagne sheets', null],
    ['2 bay leaves', 2, null, 'bay leaves', 'bay leaves', null],
    ['2 rib eye steaks', 2, null, 'rib eye steaks', 'rib eye steaks', null],
    ['half and half', null, null, 'half and half', 'half and half', null],
    // Describing words before a comma: the food comes after it.
    ['2 boneless, skinless chicken breasts', 2, null, 'chicken breasts', 'boneless skinless chicken breasts', 'boneless, skinless'],
    // The size of a can is a note; the count is what is read. Food in a can keeps how it is cut.
    ['One 15-ounce can black beans, rinsed and drained', 1, 'can', 'black beans', 'black beans', '15 oz, rinsed and drained'],
    ['2 (14.5 oz) cans diced tomatoes', 2, 'can', 'diced tomatoes', 'diced tomatoes', null],
    ['1 (28 oz) can crushed tomatoes', 1, 'can', 'crushed tomatoes', 'crushed tomatoes', null],
    ['1 can (15 ounces) chickpeas, drained', 1, 'can', 'chickpeas', 'chickpeas', 'drained'],
    ['Two 6-ounce salmon fillets', 2, null, 'salmon fillets', 'salmon fillets', '6 oz'],
    ['1 3- to 4-pound chicken', 1, null, 'chicken', 'chicken', '3- to 4 lb'],
    ['2-3 lb chicken thighs', 3, 'lb', 'chicken thighs', 'chicken thighs', null],
    ['1-inch piece fresh ginger', 1, 'piece', 'fresh ginger', 'fresh ginger', '1 in'],
    ['1 (2-inch) piece ginger, peeled', 1, 'piece', 'ginger', 'ginger', 'peeled (2-inch)'],
    // Numbers as words, and no number at all.
    ['a pinch of salt', 1, 'pinch', 'salt', 'salt', null],
    ['a dozen eggs', 1, 'dozen', 'eggs', 'eggs', null],
    ['half an onion, diced', 0.5, null, 'onion', 'onion', 'diced'],
    ['A little olive oil', null, null, 'olive oil', 'olive oil', 'a little'],
    ['a few sprigs thyme', null, 'sprig', 'thyme', 'thyme', 'a few'],
    ['some fresh parsley for garnish', null, null, 'fresh parsley', 'fresh parsley', 'some, for garnish'],
    ['about 2 cups shredded cooked chicken', 2, 'cup', 'cooked chicken', 'shredded cooked chicken', 'about, shredded'],
    // Juice and zest are the fruit.
    ['juice of 1 lemon', 1, null, 'lemon', 'lemon', 'juice of'],
    ['Juice and zest of 2 limes', 2, null, 'limes', 'limes', 'juice and zest of'],
    // The word between the number and the unit describes the measure.
    ['2 large cloves garlic', 2, 'clove', 'garlic', 'garlic', 'large'],
    ['1 heaping cup brown sugar', 1, 'cup', 'brown sugar', 'brown sugar', 'heaping'],
    // A piece named after the food, or by another word.
    ['3 garlic cloves, minced', 3, 'clove', 'garlic', 'garlic cloves', 'minced'],
    ['2 celery ribs', 2, 'stalk', 'celery', 'celery ribs', null],
    ['2 ribs celery', 2, 'stalk', 'celery', 'ribs celery', null],
    ['4 strips bacon', 4, 'slice', 'bacon', 'strips bacon', null],
    ['2 bottles beer', 2, 'bottle', 'beer', 'beer', null],
    ['4 ears of corn', 4, 'ear', 'corn', 'corn', null],
    // What is said after the food.
    ['1 1/2 cups all-purpose flour, plus more for dusting', 1.5, 'cup', 'all-purpose flour', 'all-purpose flour', 'plus more for dusting'],
    ['2 cups flour plus more for dusting', 2, 'cup', 'flour', 'flour', 'plus more for dusting'],
    ['1 jalapeño, seeded and minced', 1, null, 'jalapeño', 'jalapeño', 'seeded and minced'],
    ['Salt and freshly ground black pepper, to taste', null, null, 'Salt and black pepper', 'Salt and freshly ground black pepper', 'freshly ground, to taste'],
  ])('%s', (line, quantity, unit, name, said, note) => {
    const read = readLine(line);
    expect([read.quantity, read.unit, read.name, read.said, read.note]).toEqual([quantity, unit, name, said, note]);
  });

  it('adds up an amount given in two parts', () => {
    const read = readLine('1 cup plus 2 tablespoons sugar');
    expect([read.unit, read.name]).toEqual(['cup', 'sugar']);
    expect(read.quantity).toBeCloseTo(1.125, 3);
  });

  it('never loses the words: a line it cannot read further is read as before', () => {
    expect(readLine('chopped')).toMatchObject({ quantity: null, name: 'chopped', said: 'chopped' });
    expect(readLine('')).toMatchObject({ quantity: null, unit: null, name: '', note: null });
    expect(readLine('2 whole cloves')).toMatchObject({ quantity: 2, unit: null, name: 'whole cloves' });
  });
});

describe('a food without the words that describe it', () => {
  it.each([
    ['Large eggs', 'eggs', ['large']],
    ['extra-large eggs', 'eggs', ['extra large']],
    ['room-temperature butter', 'butter', ['room temperature']],
    ['finely chopped fresh parsley', 'fresh parsley', ['finely', 'chopped']],
    ['organic free-range eggs', 'eggs', ['organic', 'free range']],
    ['medium-grain rice', 'medium-grain rice', []],
    ['small curd cottage cheese', 'small curd cottage cheese', []],
    ['sliced bread', 'sliced bread', []],
    ['chopped', 'chopped', []],
    ['salt and pepper', 'salt and pepper', []],
  ])('%s', (name, plain, describing) => {
    expect(plainName(name)).toEqual({ name: plain, describing });
  });

  it('keeps how it is cut when it comes in a can or a jar', () => {
    expect(plainName('minced garlic', true).name).toBe('minced garlic');
    expect(plainName('large minced garlic', true)).toEqual({ name: 'minced garlic', describing: ['large'] });
  });

  it('says which describing words matter in the store', () => {
    expect(forShopper(['large', 'chopped', 'boneless', 'organic', 'warm'])).toEqual(['large', 'boneless', 'organic']);
  });

  it('compares foods without describing words or accents', () => {
    expect(foodKey('Large Eggs')).toBe('egg');
    expect(foodKey('Jalapeños')).toBe(foodKey('jalapeno'));
    expect(foodKey('Crème fraîche')).toBe('creme fraiche');
  });
});

describe('the same food under another name', () => {
  it('knows true other names, and nothing that is only close', () => {
    expect(sameFoodKeys(foodKey('Scallions'))).toContain(foodKey('green onions'));
    expect(sameFoodKeys(foodKey('unsalted butter'))).toEqual(['unsalted butter']);
    expect(alike('all-purpose flour', 'Flour')).toBe('same');
    expect(alike("confectioners' sugar", 'Powdered sugar')).toBe('same');
    expect(alike('eggs', 'Large eggs')).toBe('same');
    expect(alike('garbanzo beans', 'chickpeas')).toBe('same');
  });

  it('names foods nobody shops for', () => {
    expect(['cold water', 'ice cubes', 'boiling water', 'sparkling water', 'coconut water'].map((name) => neverBought(foodKey(name)))).toEqual([true, true, true, false, false]);
  });

  it.each([
    ['red onion', 'onions'], ['unsalted butter', 'Butter'], ['whole milk', 'milk'], ['baby spinach', 'spinach'],
    ['russet potatoes', 'potatoes'], ['low-sodium chicken broth', 'chicken stock'], ['light brown sugar', 'brown sugar'],
    ['extra-virgin olive oil', 'olive oil'], ['sharp cheddar', 'cheddar cheese'], ['chicken broth', 'broth'], ['2% milk', 'milk'],
  ])('%s may be %s: ask', (a, b) => {
    expect(alike(a, b)).toBe('maybe');
    expect(alike(b, a)).toBe('maybe');
  });

  it.each([
    ['peanut butter', 'butter'], ['coconut milk', 'milk'], ['sweet potatoes', 'potatoes'], ['brown sugar', 'sugar'],
    ['garlic salt', 'salt'], ['green onions', 'onion'], ['almond flour', 'flour'], ['ice cream', 'cream'], ['soy sauce', 'sauce'],
    ['green beans', 'beans'], ['cream cheese', 'cheese'], ['onion', 'garlic'],
  ])('%s is not %s: never asked', (a, b) => {
    expect(alike(a, b)).toBeNull();
  });

  it('only a longer name can be a sort of a shorter one', () => {
    expect(mayBeSame('red onion', 'onion')).toBe(true);
    expect(mayBeSame('onion', 'red onion')).toBe(false);
    expect(mayBeSame('onion', 'onion')).toBe(false);
  });
});

describe('lines that list choices', () => {
  it('reads an amount and a food, then foods after the colon', () => {
    expect(readChoices('1 lb ground meat: ground turkey or ground beef')).toEqual({ head: '1 lb ground meat', choices: ['ground turkey', 'ground beef'] });
    expect(readChoices('2 eggs: large or medium')).not.toBeNull();
  });
  it('does not take a note for choices', () => {
    expect(readChoices('Salt: 1 tsp or to taste')).toBeNull();
    expect(readChoices('Note: use butter or oil')).toBeNull();
    expect(readChoices('1 tsp salt: 2 tsp or to taste')).toBeNull();
    expect(readChoices('1 cup flour: this or more')).toBeNull();
  });
  it('reads an amount that starts with a point', () => {
    const say = (text: string) => { const r = readLine(text); return [r.quantity, r.unit, r.name]; };
    expect(say('.5 cup whole milk')).toEqual([0.5, 'cup', readLine('0.5 cup whole milk').name]);
    expect(say('.5 cup bottled chili sauce')).toEqual(say('0.5 cup bottled chili sauce'));
    expect(say('about .25 tsp salt')).toEqual([0.25, 'tsp', 'salt']);
    expect(say('.25-.5 tsp salt')).toEqual([0.5, 'tsp', 'salt']);
    expect(readChoices('.5 lb ground meat: turkey or beef')?.choices).toEqual(['turkey', 'beef']);
  });
});
