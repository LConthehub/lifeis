/**
 * Catches made-up answers from the assistant, in plain code, with no model involved.
 *
 * Every name an answer gives as one of theirs (a recipe, a film, a food, a thing) is looked for in what was really
 * looked up for that question. A name that isn't there is reported, and so is a "general idea" that talks about their
 * things as if it knew them. It reads names the way answers write them: in bold, in quotes, in a list, or capitalized
 * in the middle of a sentence. A made-up name written none of those ways, and a wrong number, can still get past it.
 */
import type { AnswerPart } from './assistant.ts';
import { words } from './findRecords.ts';

/** What was looked up for a question: where it came from, and exactly what came back. */
export type Looked = { where: string; returned: unknown };
export type Doubts = { names: string[]; claim: boolean };
export type Source = { where: string; names: string[] };

/** Words that name nothing of theirs by themselves: days, meals, amounts, the parts of Life Is. */
const PLAIN = new Set(('a an the and or of to for with some any all your you my their this that these those it its in on at as is are was be ' +
  'yes no not none nothing ok okay i im ill ive life here there so but also just more other another one two three both each ' +
  'today tonight tomorrow yesterday day week weekend month year morning afternoon evening night ' +
  'monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec ' +
  'breakfast lunch dinner snack meal ' +
  'cup tbsp tsp lb oz g kg ml l pound ounce can jar box bag bunch clove slice pack roll dozen half quarter ' +
  'pantry fridge freezer grocery shopping list wanted media recipe film movie show book music game thing project calendar event spending budget category ' +
  'total planned spent left busy free note tip idea option ready use soon first second third last next tv dvd cd vhs blu ray dollar cent ' +
  // Life Is's own pages and buttons: advice names them, and they are never a record.
  'collection settings setting jottings jotting wishlist wishlists shelf shelves whole photo photos button page pages menu home things projects lists kitchen household ' +
  'recipes pantry meals plan reminders reminder checkup checkups chores pets pet medicines wallet documents family people maps backup backups sharing privacy search scan add edit save delete ' +
  'read without ai spines device guide help assistant ask yes tap open choose pick turn off on').split(' '));
/** Words that start an instruction, not a name: a list line that opens with one is advice. */
const ADVICE = new Set('use make try add buy check put cook eat keep freeze plan finish start take get move open ask set tap choose pick turn go see look remember save skip swap cut boil bake roast stir mix wash store label write read'.split(' '));

const plain = (w: string) => /^\d+(st|nd|rd|th)?$/.test(w) || PLAIN.has(w);
/** A name without the amounts and filler around it: "6 eggs" is "egg". Empty when nothing is left to check. */
function core(name: string): string[] {
  const all = words(name);
  let from = 0; let to = all.length;
  while (from < to && plain(all[from]!)) from += 1;
  while (to > from && plain(all[to - 1]!)) to -= 1;
  return all.slice(from, to);
}
const within = (needle: string[], hay: string[]) => needle.length > 0 && hay.some((_, i) => needle.every((w, j) => hay[i + j] === w));

/** Every piece of text in what came back, leaving out Life Is's own notes and error lines. */
function strings(value: unknown, out: string[][] = []): string[][] {
  if (typeof value === 'string') out.push(words(value));
  else if (Array.isArray(value)) for (const one of value) strings(one, out);
  else if (value && typeof value === 'object') for (const [key, one] of Object.entries(value)) if (key !== 'note' && key !== 'error') strings(one, out);
  return out;
}

const sentences = (text: string) => text.split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
const NO = /\b(no|not|none|nothing|never|without|missing|couldn't|couldnt|can't|cant|don't|dont|doesn't|doesnt|isn't|isnt|aren't|arent|haven't|havent|out of)\b/i;

/** The names a records part gives as theirs, each with the sentence it came in. */
function namesIn(text: string): { name: string; said: string }[] {
  const found: { name: string; said: string }[] = [];
  for (const line of text.split('\n')) {
    const item = /^\s*(?:[-*•]|\d{1,3}[.)])\s+(.*)$/.exec(line)?.[1];
    // A short list line with nothing in bold is read as a name: its words up to a dash, colon, comma or bracket.
    if (item && !item.includes('**')) {
      const head = item.split(/\s+[-–—]\s+|[:(,]/)[0]!.trim();
      if (head && head.split(/\s+/).length <= 6 && !ADVICE.has(head.split(/\s+/)[0]!.toLowerCase())) found.push({ name: head.replace(/[.!?]+$/, ''), said: line });
    }
    for (const said of sentences(item ?? line)) {
      for (const m of said.matchAll(/\*\*([^*]+)\*\*|["“]([^"”]{2,80})["”]/g)) found.push({ name: (m[1] ?? m[2])!.replace(/[:.!?,]+$/, ''), said });
      if (/^#/.test(said)) continue;
      // Capitalized words after the sentence's first word: titles and names written with no bold.
      const rest = said.replace(/\*\*[^*]+\*\*|["“][^"”]*["”]/g, ' . ').replace(/^[^\s]+/, '.');
      for (const m of rest.matchAll(/\p{Lu}[\p{L}\p{N}'’-]*(?:\s+(?:(?:of|the|and|in|on|to)\s+)*\p{Lu}[\p{L}\p{N}'’-]*)*/gu)) found.push({ name: m[0], said });
    }
  }
  return found;
}

const CLAIM = /\b(you have(?! (?:to|got to|had better)\b)|you've got(?! to\b)|you own|you already have|you planned|you spent|in your (pantry|fridge|freezer|collection|library|records|kitchen)|on your (\w+ ){0,2}(list|calendar|plan))\b/i;
const MAYBE = /\b(if|when|whether|unless|once|do you|in case)\b/i;

/**
 * What an answer says that was never looked up. `extra` is anything else it may name freely, such as what it
 * suggested adding. A name from the question itself is fine only where the answer says it isn't there.
 */
export function checkAnswer(parts: AnswerPart[], looked: Looked[], question: string, extra: string[] = []): { doubts: Doubts; sources: Source[] } {
  const found = looked.map((l) => ({ where: l.where, texts: strings(l.returned) }));
  const also = strings(extra);
  const asked = words(question);
  const bad = new Map<string, string>();
  const used = new Map<string, Set<string>>();
  const has = (name: string[]) => {
    const places = found.filter((f) => f.texts.some((t) => within(name, t)));
    return { places, ok: places.length > 0 || also.some((t) => within(name, t)) };
  };
  let claim = false;
  for (const part of parts) {
    if (part.from === 'general') {
      if (sentences(part.text).some((s) => CLAIM.test(s) && !MAYBE.test(s))) claim = true;
      continue;
    }
    for (const { name, said } of namesIn(part.text)) {
      const whole = core(name);
      if (!whole.length) continue;
      // "eggs and butter" in one bold may be two names.
      const each = has(whole).ok ? [whole] : name.split(/\s+and\s+|\s*&\s*|\s*,\s*/).map(core).filter((c) => c.length);
      for (const one of each) {
        const { places, ok } = has(one);
        for (const p of places.slice(0, 1)) used.set(p.where, (used.get(p.where) ?? new Set()).add(each.length > 1 ? one.join(' ') : name.trim()));
        if (!ok && !(within(one, asked) && NO.test(said))) bad.set(one.join(' '), name.trim());
      }
    }
  }
  const records = parts.some((p) => p.from === 'records');
  const named = [...used].map(([where, names]) => ({ where, names: [...names].slice(0, 12) }));
  const sources = !records ? [] : named.length ? named : [...new Set(looked.map((l) => l.where))].map((where) => ({ where, names: [] }));
  return { doubts: { names: [...new Set(bad.values())].slice(0, 12), claim }, sources };
}

export const doubted = (d: Doubts) => d.claim || d.names.length > 0;
