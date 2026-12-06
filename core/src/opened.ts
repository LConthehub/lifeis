/**
 * Opened food. When a jar, carton or package is opened, its use-by day is suggested from this short list: the days to
 * use it after opening. Words are looked for in the food's name, in this order (the first that matches wins). A food
 * that is not here gets no suggestion, and the person types a day. The suggestion can always be changed.
 *
 * These are common rules of thumb for food kept in a fridge, kept plain and modest. Life Is adds no other food-safety words.
 */
export const OPENED_USE_BY: { words: RegExp; days: number }[] = [
  { words: /\b(deli|lunch ?meat|sliced (turkey|ham|chicken|beef)|cold cuts?)\b/i, days: 5 },
  { words: /\bmayo(nnaise)?\b/i, days: 60 },
  { words: /\b(milk|half and half|cream)\b/i, days: 7 },
  { words: /\b(yogurt|yoghurt|sour cream|cottage cheese)\b/i, days: 7 },
  { words: /\b(salsa|hummus|guacamole|dip)\b/i, days: 7 },
  { words: /\b(pasta sauce|spaghetti sauce|marinara|tomato sauce|jarred sauce|alfredo|pesto|gravy)\b/i, days: 7 },
  { words: /\b(juice)\b/i, days: 7 },
  { words: /\b(ketchup|mustard|barbecue sauce|bbq sauce|soy sauce|hot sauce|salad dressing|dressing)\b/i, days: 180 },
  { words: /\b(jam|jelly|preserves|pickles?|olives?|capers?)\b/i, days: 90 },
  { words: /\b(canned|beans|tuna|corn|tomatoes|soup|broth|stock|coconut milk|chickpeas|peaches|pineapple)\b/i, days: 4 },
  { words: /\b(hot dogs?|bacon|sausages?)\b/i, days: 7 },
];

/** Days to use a food after it is opened, or null when the list has no number for it. */
export function openedUseByDays(name: string): number | null {
  return OPENED_USE_BY.find((rule) => rule.words.test(name))?.days ?? null;
}
