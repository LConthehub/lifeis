/**
 * A first guess at whether a food is kept cold, from its name or its aisle, for food that is not in the pantry yet. Only a
 * guess to start a line from: the person changes it. A food already kept somewhere says so itself (coldLast.ts).
 */
import { coldOfAisle, type Cold } from './coldLast.ts';

const FREEZER = /\b(frozen|ice cream|gelato|sorbet|popsicles?|freezer|tv dinners?|pizza rolls)\b/i;
const FRIDGE = /\b(milk|cream|half and half|half & half|creamer|butter|margarine|eggs?|cheese|yogurt|yoghurt|kefir|sour cream|cottage|tofu|hummus|salsa fresca|deli|ham|bacon|sausage|hot dogs?|chicken|turkey|beef|steak|pork|ground|salmon|shrimp|fish|lettuce|spinach|kale|arugula|salad|broccoli|carrots?|celery|cucumbers?|berries|strawberr\w*|blueberr\w*|grapes|mushrooms?|tortillas?|dough|orange juice|lunch meat|bologna|salami|pepperoni)\b/i;

/** Cold, by what the name says, else what the aisle says; null when neither does. */
export function guessCold(name: string, aisle?: string | null): Cold | null {
  if (FREEZER.test(name)) return 'freezer';
  const byAisle = coldOfAisle(aisle);
  if (byAisle) return byAisle;
  return FRIDGE.test(name) ? 'fridge' : null;
}
