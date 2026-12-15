// What a photo is of, worked out from the words the reader on this device found on it. Pure: no photo, no network.
//
// Answers 'receipt', 'recipe', 'note' or 'unsure'. It says 'unsure' whenever it is not clear: a price sign (one or two
// prices and few words), a photo of a thing, a page of nonsense, anything in between. 'Unsure' is never a failure: the
// Ask box then asks the person's AI, if one is set up, or asks the person. Words in English and in US Spanish.

// A price at the end of a line: 3.49, $3.49, 3,49 €, 3.49 A, 3.49-
const PRICE_END = /(?:[$€£]\s?)?\d{1,5}[.,]\d{2}\s*(?:[-A-Za-z]{0,2}|[$€£])\s*$/;
const TOTAL = /\b(sub\s?-?total|total|amount due|balance due|importe|monto|total a pagar|a pagar)\b/i;
const MONEY_WORDS = /\b(tax|iva|impuesto|change|cambio|cash|efectivo|visa|mastercard|debit|credit|tarjeta|thank you|gracias|items? sold|member|cashier|cajero)\b/gi;
const UNIT = '(?:cups?|c\\.|tbsp|tsp|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?|g|gr|grams?|kg|ml|l|liters?|litres?|cloves?|pinch|cans?|sticks?|slices?|tazas?|cucharadas?|cucharaditas?|onzas?|libras?|gramos?|kilos?|litros?|dientes?|pizca|latas?|barras?|rebanadas?)';
const AMOUNT = new RegExp(`(?:^|[\\s(-])(?:\\d+(?:[.,]\\d+)?(?:\\s?\\d/\\d)?|\\d/\\d|[¼½¾⅓⅔⅛])\\s?${UNIT}\\b`, 'gi');
const HEADING = /^\s*(ingredients?|ingredientes|method|directions?|instructions?|preparaci[oó]n|instrucciones|procedimiento|steps?|pasos)\s*:?\s*$/i;
const COOKING = /\b(preheat|bake|simmer|boil|stir|whisk|mix|fry|saut[eé]|chop|dice|slice|knead|sprinkle|serve|oven|minutes?|degrees|ingredients?|method|directions?|instructions?|servings?|serves|prep time|cook time|precalent\w*|hornear|hornea|hervir|hierve|cocer|mezcl\w*|revolver|batir|bate|fre[ií]r|fr[ií]e|picar|cortar|agregar|agrega|sazonar|ingredientes|preparaci[oó]n|instrucciones|porciones|minutos|horno|grados)\b|°/gi;

const count = (text, pattern) => (text.match(pattern) || []).length;

/** { kind, signals }: kind is 'receipt', 'recipe', 'note' or 'unsure'; signals says what was counted (for tests and debugging). */
export function guessPhotoKind(words) {
  const text = String(words ?? '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const letters = (text.match(/\p{L}/gu) || []).length;
  const signals = { lines: lines.length, prices: 0, total: false, amounts: 0, cooking: 0, heading: false, items: 0 };
  // Too little to go on: a single word, or marks the reader made up from a picture of a thing.
  if (lines.length === 0 || letters + (text.match(/\d/g) || []).length < 8) return { kind: 'unsure', signals };

  signals.prices = lines.filter((l) => PRICE_END.test(l)).length;
  signals.total = lines.some((l) => TOTAL.test(l) && /\d/.test(l)) || (TOTAL.test(text) && signals.prices >= 4);
  const moneyWords = count(text, MONEY_WORDS);
  signals.amounts = count(text, AMOUNT);
  signals.cooking = count(text, COOKING);
  signals.heading = lines.some((l) => HEADING.test(l));

  // A receipt: a total or subtotal and several lines that end in a price. Or many price lines with the usual receipt words.
  if ((signals.total && signals.prices >= 3) || (signals.prices >= 6 && signals.prices / lines.length >= 0.4 && moneyWords >= 1)) return { kind: 'receipt', signals };

  // A recipe: amounts with units, with cooking words or an Ingredients / Method heading.
  if (signals.amounts >= 3 && (signals.cooking >= 2 || signals.heading)) return { kind: 'recipe', signals };
  if (signals.heading && signals.amounts >= 2 && signals.cooking >= 1) return { kind: 'recipe', signals };

  // A note: several short lines (or a comma list), few or no prices, not full sentences.
  let items = lines;
  if (lines.length < 3 && text.split(',').length >= 4) items = text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  signals.items = items.length;
  const words5 = items.filter((l) => l.split(/\s+/).length <= 6).length;
  const sentences = items.filter((l) => /[.!?]$/.test(l) && l.split(/\s+/).length > 4).length;
  const readable = items.filter((l) => /\p{L}{3,}/u.test(l)).length;
  const fewPrices = signals.prices === 0 || (items.length >= 6 && signals.prices <= 2);
  if (items.length >= 3 && words5 / items.length >= 0.8 && sentences === 0 && readable / items.length >= 0.7 && fewPrices && signals.cooking < 2) return { kind: 'note', signals };

  return { kind: 'unsure', signals };
}
