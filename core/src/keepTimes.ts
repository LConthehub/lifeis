/**
 * Rough keeping times for foods that rarely come with a printed date (bananas, bread, lettuce). The trip card uses them
 * to suggest a use-by day for what went into the pantry. It is only a suggestion; nothing is kept until it is saved.
 */
import { labelKey } from './small.ts';

/** Rough days a food keeps from the day it was bought, for foods that rarely have a date printed. Words are matched whole. */
const KEEPS: [RegExp, number][] = [
  [/\b(bananas?)\b/, 5],
  [/\b(strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|blackberr(y|ies)|berries)\b/, 4],
  [/\b(avocados?)\b/, 4],
  [/\b(grapes?)\b/, 7],
  [/\b(apples?)\b/, 21],
  [/\b(oranges?|clementines?|mandarins?|lemons?|limes?)\b/, 14],
  [/\b(tomato(es)?)\b/, 5],
  [/\b(lettuce|salad|spinach|kale|arugula|greens)\b/, 5],
  [/\b(cilantro|parsley|basil|herbs)\b/, 5],
  [/\b(broccoli|cauliflower|zucchini|mushrooms?)\b/, 5],
  [/\b(cucumbers?|peppers?)\b/, 7],
  [/\b(celery)\b/, 14],
  [/\b(carrots?)\b/, 21],
  [/\b(potato(es)?|yams?)\b/, 21],
  [/\b(onions?)\b/, 30],
  [/\b(bread|buns|rolls|bagels?)\b/, 5],
  [/\brotisserie\b/, 3],
];
/** Words that mean the food was made into something with its own printed date, so no day is suggested. */
const MADE = /\b(sauce|juice|chips|powder|soup|canned|can|cans|frozen|paste|dried|dry|mix|jam|jelly|pie|cake|crumbs|seasoning|salsa|ketchup|crackers|bar|bars|cereal|flakes|oil|vinegar)\b/;

/** The rough number of days a food keeps, or null when it isn't one of the foods on the list. */
export function keepsFor(label: string): number | null {
  const key = labelKey(label);
  if (MADE.test(key)) return null;
  for (const [words, days] of KEEPS) if (words.test(key)) return days;
  return null;
}
