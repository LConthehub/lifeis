/** What the Ask box makes of the words read off a photo on the device: receipt, recipe, note, or unsure (then the AI or the person decides). */
import { describe, expect, it } from 'vitest';
// @ts-ignore: a plain .js file with no type declarations
import { guessPhotoKind } from '../../frontend/src/components/photoKind.js';

const kindOf = (text: string): string => guessPhotoKind(text).kind;

const cases: [string, string, string][] = [
  ['a long store receipt', 'receipt', [
    'CORNER MARKET', '123 Main St', 'MILK 1 GAL               3.49 A', 'EGGS 12CT                2.99 A', 'BREAD WHEAT              2.79 A',
    'BANANAS 2.1LB            1.24 A', 'CHICKEN THIGHS           8.62 A', 'SUBTOTAL                19.13', 'TAX                      0.00', 'TOTAL                   19.13', 'VISA 4.5.1               19.13', 'THANK YOU'].join('\n')],
  ['a short receipt', 'receipt', ['DELI AND CAFE', 'COFFEE            2.50', 'MUFFIN            3.25', 'BAGEL             2.75', 'Subtotal          8.50', 'Total             8.50'].join('\n')],
  ['a receipt with $ signs', 'receipt', ['Hardware Hut', 'Screws  $4.99', 'Tape  $3.49', 'Glue  $5.29', 'Total $13.77'].join('\n')],
  ['a receipt in Spanish', 'receipt', ['SUPERMERCADO LA ESQUINA', 'LECHE 1L            1,89', 'HUEVOS DOCENA       3,20', 'PAN                 1,10', 'ARROZ 1KG           2,15', 'SUBTOTAL            8,34', 'IVA                 0,00', 'TOTAL               8,34', 'GRACIAS POR SU COMPRA'].join('\n')],
  ['a receipt where the reader lost the word total', 'receipt', ['MARKET', 'APPLES  2.10', 'PEARS  3.40', 'RICE  4.99', 'BEANS  1.29', 'SALT  0.99', 'OIL  6.50', 'CASH  20.00', 'CHANGE  1.73'].join('\n')],
  ['a recipe card', 'recipe', ['Lemon Pancakes', 'Ingredients', '1 cup flour', '1 egg', '1 cup milk', '2 tbsp sugar', 'Method', 'Mix and fry until golden, about 3 minutes a side.'].join('\n')],
  ['a handwritten-style recipe with fractions', 'recipe', ['Nana biscuits', '2 cups flour', '1/2 cup butter', '1 tsp salt', 'Preheat the oven to 400 degrees. Cut the butter in. Bake 12 minutes.'].join('\n')],
  ['a blog recipe, long', 'recipe', [
    'The Best Weeknight Chili', 'I made this chili on a cold Tuesday and my whole family asked for seconds. It freezes well, too.', 'Ingredients', '1 lb ground turkey', '2 cans kidney beans', '1 can diced tomatoes',
    '2 tbsp chili powder', '1 onion, diced', 'Instructions', 'Brown the turkey in a large pot. Add the onion and stir for 5 minutes. Add the rest and simmer for 40 minutes. Serves 6.'].join('\n')],
  ['a recipe in Spanish', 'recipe', ['Arroz con pollo', 'Ingredientes', '2 tazas de arroz', '1 libra de pollo', '3 dientes de ajo', '1 cucharada de sal', 'Preparación', 'Hervir el arroz. Agregar el pollo y cocer 20 minutos.'].join('\n')],
  ['a shopping list', 'note', ['milk', 'eggs', 'bread', 'black beans', 'chicken thighs', 'paper towels'].join('\n')],
  ['a shopping list with amounts and no cooking words', 'note', ['2 lb chicken', '1 can beans', '3 cups rice', 'milk', 'limes'].join('\n')],
  ['a comma list on one line', 'note', 'milk, eggs, bread, black beans, limes'],
  ['a shopping list with a price or two', 'note', ['milk', 'eggs', 'bread', 'rice 3.99', 'beans', 'limes', 'salt', 'coffee 7.49'].join('\n')],
  ['a to-do list', 'note', ['call the vet', 'fix porch light', 'return library books', 'pay water bill'].join('\n')],
  ['a list in Spanish', 'note', ['leche', 'huevos', 'pan', 'frijoles negros', 'limones'].join('\n')],
  ['a price sign', 'unsure', ['PAPER TOWELS', '12 ROLLS', '$21.99'].join('\n')],
  ['a shelf tag with a sale price', 'unsure', ['KS ORGANIC COFFEE 3 LB', 'Item 1234567', 'SAVE $4.00', '$14.99', 'ends Dec 24'].join('\n')],
  ['a photo of a thing: a few marks', 'unsure', 'tt .\n^ il'],
  ['nonsense', 'unsure', 'x#%~ lk ,,\n;; ~~ 9\n|| ok .. ,'],
  ['nothing', 'unsure', ''],
  ['one word', 'unsure', 'Tide'],
  ['a letter, full sentences', 'unsure', ['Dear Sam, thank you for having us over last weekend.', 'The kids are still talking about the dog.', 'We hope to see you again soon.'].join('\n')],
  ['two prices only', 'unsure', ['Total 5.00', 'Cash 5.00'].join('\n')],
];

describe('what a photo is of, from its words', () => {
  for (const [name, kind, text] of cases) it(`${name}: ${kind}`, () => expect(kindOf(text)).toBe(kind));

  it('says what it counted', () => {
    const got = guessPhotoKind(cases[1]![2]);
    expect(got.signals).toMatchObject({ total: true, prices: 5 });
  });
  it('treats missing words as unsure, not as an error', () => {
    expect(kindOf(undefined as unknown as string)).toBe('unsure');
    expect(kindOf(null as unknown as string)).toBe('unsure');
  });
});
