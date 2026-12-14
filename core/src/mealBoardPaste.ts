/**
 * Reading what MealBoard shares as text: a recipe or the grocery list, sent by email or text message and pasted
 * into Life Is. This is for anyone who has no MealBoard export file.
 *
 * MealBoard does not say how its shared text is laid out, so nothing here depends on one layout. The mail around
 * it is taken off (From, To, Date and Subject lines, "Forwarded message" lines, "Sent from my iPhone", quote marks
 * and MealBoard's own app lines), several pasted emails are told apart by their Subject lines, and each piece is
 * read the way Life Is reads any pasted recipe or list. A "Category:" line in a recipe becomes its tags.
 *
 * Nothing here touches the database or the network, and nothing in a recipe is reworded: what is left after the
 * mail is taken off is kept as the recipe's original text.
 */
import type { RecipeInput } from './kitchenTypes.ts';
import { Problem } from './problem.ts';
import { MAX_FILE_RECIPES, readGroceryList } from './recipeFiles.ts';
import { readPasted } from './recipeText.ts';

export const MAX_PASTE = 500_000;

export type MealBoardPaste = {
  /** Each recipe found, in the order it was pasted. */
  recipes: RecipeInput[];
  /** The things to buy from any grocery list found, one to a line, ready to add as if typed. */
  groceries: string[];
  /** Pieces that held nothing Life Is could read. */
  skipped: number;
};

const HEADER = /^(from|to|cc|bcc|sent|date|reply-to)\s*:\s/i;
const SUBJECT = /^subject\s*:\s*(.*)$/i;
const FORWARD = /^(-{2,}\s*(forwarded message|original message)\s*-{2,}|begin forwarded message\s*:?)$/i;
const SENT_FROM = /^sent from (my )?\S.{0,50}$/i;
/** MealBoard's own lines around what it shares: where to get the app, or that it was shared with it. */
const APP_LINE = /mealboard/i;
const APP_WORDS = /app store|google play|download|get mealboard|sent (with|from|using|by)|shared (with|from|using|by)|created (with|in|using|by)|apps\.apple\.com|mealboard\.com/i;
const LIST_TITLE = /\b(shopping|grocery|groceries)\b/i;
const RECIPE_HEADS = /^\s*#*\s*(ingredients?|instructions?|directions?|method|steps?|preparation)\s*:?\s*$/i;
const CATEGORY = /^\s*(categor(?:y|ies)|tags?)\s*:\s*(.+)$/i;
/** "Fwd: Re: Recipe: Hank Chili" as "Hank Chili". */
const tidySubject = (s: string) => s.replace(/^\s*((fwd?|re)\s*:\s*)+/i, '').replace(/^\s*(recipe|mealboard)\s*:\s*/i, '').trim();

type Piece = { subject: string | null; lines: string[] };

/** The text without the mail around it, cut into one piece per email. */
function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let current: Piece = { subject: null, lines: [] };
  const start = (subject: string | null) => {
    if (current.lines.some((line) => line.trim()) ) out.push(current);
    else if (current.subject && !subject) subject = current.subject; // a Subject line just before "Forwarded message" belongs to what follows
    current = { subject, lines: [] };
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/^(\s*>)+\s?/, '').replace(/\s+$/, '');
    const bare = line.trim();
    const subject = SUBJECT.exec(bare);
    if (subject) { start(tidySubject(subject[1] ?? '') || null); continue; }
    if (FORWARD.test(bare)) { start(null); continue; }
    if (HEADER.test(bare) || SENT_FROM.test(bare)) continue;
    if (APP_LINE.test(bare) && APP_WORDS.test(bare) && bare.length < 160) continue;
    current.lines.push(line);
  }
  start(null);
  return out;
}

/** Whether a piece is a list of things to buy rather than a recipe. */
function isList(piece: Piece, body: string[]): boolean {
  const first = body[0]?.trim() ?? '';
  if (LIST_TITLE.test(piece.subject ?? '') || (LIST_TITLE.test(first) && first.split(/\s+/).length <= 5)) return true;
  if (body.some((line) => RECIPE_HEADS.test(line))) return false;
  // No recipe headings: a list when no line reads like a sentence (a step).
  const filled = body.filter((line) => line.trim());
  return filled.length >= 2 && filled.every((line) => !/[.!?]\s*$/.test(line.trim()) && line.trim().split(/\s+/).length <= 10);
}

/**
 * Recipes and grocery lists from text pasted out of MealBoard's emails or messages. Throws when there is
 * nothing at all to read, or far too much.
 */
export function readMealBoardPaste(text: string): MealBoardPaste {
  if (typeof text !== 'string' || !text.trim()) throw new Problem(400, 'Paste what MealBoard sent first');
  if (text.length > MAX_PASTE) throw new Problem(400, "That's too much to paste at once. Paste it in parts.");
  const recipes: RecipeInput[] = [];
  const groceries: string[] = [];
  let skipped = 0;
  for (const piece of pieces(text)) {
    const body = [...piece.lines];
    while (body.length && !body[0]!.trim()) body.shift();
    while (body.length && !body[body.length - 1]!.trim()) body.pop();
    if (!body.length) continue;
    if (isList(piece, body)) {
      if (LIST_TITLE.test(body[0]!) && body[0]!.trim().split(/\s+/).length <= 5) body.shift(); // "Shopping List" is a title, not a thing to buy
      try { groceries.push(...readGroceryList(body.join('\n'))); } catch { skipped += 1; }
      continue;
    }
    // A body that starts at its headings takes its name from the email's subject.
    if (RECIPE_HEADS.test(body[0]!) && piece.subject) body.unshift(piece.subject);
    const tags: string[] = [];
    const kept = body.filter((line) => {
      const found = CATEGORY.exec(line);
      if (!found) return true;
      tags.push(...found[2]!.split(/[,;]/).map((tag) => tag.trim()).filter(Boolean));
      return false;
    });
    try {
      const recipe = readPasted(kept.join('\n'));
      const unique: string[] = [];
      for (const tag of tags) if (!unique.some((had) => had.toLowerCase() === tag.toLowerCase())) unique.push(tag.slice(0, 60)); // the first spelling stays
      unique.splice(20);
      recipes.push(unique.length ? { ...recipe, tags: unique } : recipe);
    } catch {
      skipped += 1;
    }
    if (recipes.length > MAX_FILE_RECIPES) throw new Problem(400, `That's more than ${MAX_FILE_RECIPES.toLocaleString('en-US')} recipes. Paste it in parts.`);
  }
  if (recipes.length === 0 && groceries.length === 0) throw new Problem(400, "No recipe or grocery list was found in that. Paste the whole email or message MealBoard sent.");
  return { recipes, groceries, skipped };
}
