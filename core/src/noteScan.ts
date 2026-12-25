/**
 * Scan a note: words read off a photo of a handwritten list (by the phone's reader, or by the person's own AI model)
 * turned into lines, with a plain guess at whether it is a shopping list or a to-do list.
 *
 * Nothing here is clever and nothing is added anywhere: the page shows the lines and the guess, the person can fix
 * either, and only then do the lines go through the grocery list's normal add or onto Jottings (the to-do list).
 *
 * The guess is a rule you can read: a line is food when it has an amount with a unit ("2 lb chicken thighs") or names
 * a food from the list below; a line is a to-do when it starts with an action word ("call", "fix", "return"). Whichever
 * there are more of wins. With no clear lean, or a tie, it is a to-do list.
 */
import { listPieces } from './recipeFiles.ts';
import * as units from './units.ts';

export type NoteKind = 'groceries' | 'todo';
export const MAX_NOTE_LINES = 100;

const words = (text: string) => text.toLowerCase().split(/[^a-z']+/).filter(Boolean);

/** Foods and things from a store that a handwritten list names, in the plural or the single. Plain data: add to it freely. */
const FOODS = new Set(`milk eggs egg bread butter cheese yogurt cream juice water coffee tea sugar flour salt pepper rice pasta noodles beans lentils
  chicken beef pork turkey bacon sausage ham fish salmon tuna shrimp steak apples apple bananas banana oranges orange lemons lemon limes lime grapes berries
  strawberries blueberries onions onion garlic potatoes potato tomatoes tomato carrots carrot celery lettuce spinach kale broccoli cucumber cucumbers peppers
  corn peas mushrooms avocado avocados cereal oats oatmeal tortillas bagels buns crackers chips cookies cake ice cream popcorn peanut nuts oil vinegar
  ketchup mustard mayo salsa soup broth sauce honey jam syrup yeast spices cinnamon bananas melon watermelon pears peaches pickles olives hummus tofu
  soda beer wine napkins detergent soap shampoo toothpaste tissues foil`.split(/\s+/).filter(Boolean));

/** Words a to-do line starts with. */
const DOING = new Set(`call fix return pay email text schedule book clean change replace renew cancel mail send drop pick take move check ask find remind
  sign organize vacuum mow water feed walk wash dust sweep paint repair install unclog trim rake sort shred print file renew register apply visit
  make clear empty put set`.split(/\s+/).filter(Boolean));

/** Whether a line plainly names something to buy. */
export function looksLikeFood(line: string): boolean {
  const parsed = units.parseLine(line);
  if (parsed.quantity !== null && parsed.unit !== null) return true;
  return words(line).some((word) => FOODS.has(word));
}

/** Whether a line starts like something to do. */
export function looksLikeAChore(line: string): boolean {
  const first = words(line)[0];
  // One word alone ("water", "mail") is a thing, not a task.
  return first !== undefined && words(line).length > 1 && DOING.has(first);
}

/** A text reader often takes a handwritten "lb" after a number for "1b" or "Ib": put it back. Only right after a number, so other words are left alone. */
const fixPounds = (line: string) => line.replace(/(\d)\s*(?:1b|Ib|lB)s?\b/g, '$1 lb');

/** The lines of a note: list marks, numbers and check boxes dropped, blank lines left out, "milk, eggs" split. */
export function noteLines(text: string): string[] {
  if (typeof text !== 'string') return [];
  return listPieces(text.slice(0, 20_000), false).map((line) => fixPounds(line.replace(/\s+/g, ' ').trim())).filter(Boolean).slice(0, MAX_NOTE_LINES);
}

/** Which list a note belongs on: groceries when more lines are food than chores, otherwise to-do. */
export function kindOfNote(lines: string[]): NoteKind {
  let food = 0;
  let chores = 0;
  for (const line of lines) {
    if (looksLikeAChore(line)) chores += 1;
    else if (looksLikeFood(line)) food += 1;
  }
  return food > chores ? 'groceries' : 'todo';
}

/** What a read note says: its lines, and the list it most likely goes on. */
export function readNote(text: string): { kind: NoteKind; lines: string[] } {
  const lines = noteLines(text);
  return { kind: kindOfNote(lines), lines };
}
