/**
 * Use Life Is from your AI app: an AI app (Claude, or any app that speaks the open connector standard) that a
 * person has allowed to look at part of their Life Is and, if they ticked it, to add a few safe things.
 *
 * What a connection may reach is chosen by the person, part by part (the kitchen, the calendar, things, projects,
 * lists, wishlist, money), and each tool reads only for its own part. Whatever is ticked, these are never reached: guns and
 * ammunition, measures, gift ideas and spending made for gifts, a wish meant as a gift for the person themselves,
 * passwords and keys, the house manual, mail, and notes on the calendar. Calendars the person follows show as "busy" and nothing more. Only what the person can
 * already see is ever read.
 *
 * With "It may add things" ticked, and the part ticked too, it can add a grocery line, a calendar event, a
 * reminder, a title on one of the person's own lists, a meal on the meal plan, a new recipe, or more of something
 * in the pantry, or a thing, a place to keep things in, a project, a jotting or spending. It changes nothing
 * unless the person also ticks "It may change pantry amounts" (a separate tick, never implied by the first), and
 * then only a pantry amount: set it, or mark it used up (0, the item stays). Checking off, unchecking and removing
 * grocery lines is a third, separate tick ("It may check off and remove grocery lines"); a line is removed by id only.
 * A connection that may add things may also move pantry items to the trash, unless the person unchecks "It may move
 * pantry items to the trash" (checked to begin with, owner Dec 8, 2026). The wishlist has its own tick, "It may add to and change
 * the wishlist" (never implied by another): it can put a wish on someone's list, change a wish (name, link, note, price, who it is
 * for) and mark it got or not got. It never takes a wish off, and it goes through wishlist.ts, so a wish for the person is neither
 * read nor changed, and a wish it put on can be undone.
 *
 * Two more ticks, each off until the person checks it and never implied by another: "It may change things" (change an event,
 * meal, recipe, thing, project, jotting or spending in the ticked parts, and check off a jotting, a project or a list title) and
 * "It may remove things (to the trash)" (remove those, only when the person asked). Every AI removal also writes one line to
 * ai_removals (who it was for, which AI, the part and how many, never what the things were), which the person in charge sees
 * in "Don't forget" on Home (dontForget.ts). The in-app assistant uses these same tools (assistantTools), with every tick on,
 * and only after the person taps Yes in Life Is. Nothing a connection removes is deleted for
 * good: it goes to the person's trash (trash.ts) for 30 days, where it can be brought back. Every tool that removes
 * carries the destructive hint so the AI app asks first. Each added row says "Added by <the connection's name>" in its note, every call is written to a
 * log the person can read, and an add (except pantry amounts) can be undone (that removes exactly the rows it
 * added, if they are still there; a meal already cooked stays, and a recipe that a meal uses is refused).
 *
 * The trash: a connection can read what the person deleted (get_trash), only from its checked sections and never what no tool would
 * have shown while it was there (trashSeen), and with "It may add things" bring it back whole (bring_back, through trash.ts).
 * An event can be given a note when it is added, and words can be added under a note or a project's notes. A note on the calendar
 * is written, never read back. get_calendar can start from a past day, to look back.
 *
 * A project can be set up whole: its steps, what it uses (linked to the person's own things when Things is checked too) and what
 * it should cost. A cost that was paid is spending as well, so no tool marks a cost paid, or changes or removes a paid one.
 * `connectorInstructions` is the text an AI app gets when it connects: how to set up a repair, for what this connection may do.
 *
 * The person in charge has one household switch (off at first); turning it off ends every connection at once.
 * A connection that is not used for 90 days ends by itself. This file holds the rules and the reading and
 * adding; signing in (OAuth) and the web address are the server's.
 */
import { STICKER_LOOKS } from './stickerThemes.ts';
import { atomic, type Db } from './db.ts';
import { calendar } from './calendar.ts';
import { goalEntryIds } from './goalFigures.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { bringBack, CannotBringBack, deleting, TRASH_DAYS, tidy as tidyTrash } from './trash.ts';
import { fromBook } from './bookImport.ts';
import { jottings } from './jottings.ts';
import { inventory, placePaths } from './inventory.ts';
import { kitchen } from './kitchen.ts';
import { shopping } from './shopping.ts';
import { mediaLists } from './mediaLists.ts';
import { money } from './money.ts';
import { Problem } from './problem.ts';
import { MAX_STEPS, projects, type CostInput, type LineInput, type StepInput } from './projects.ts';
import { isRepeats, REPEAT_WORDS, REPEATS } from './repeats.ts';
import { addDays, clean, dayNumber, inOrder, labelKey, stamp, todayOf, type Clock } from './small.ts';
import { readWhen } from './voice.ts';
import { matchesSearch, readSearch } from './searchQuery.ts';
import { wishlist, type WishChange, type WishlistTools } from './wishlist.ts';

export type SectionId = 'kitchen' | 'calendar' | 'things' | 'projects' | 'lists' | 'wishlist' | 'money' | 'jottings';

export const CONNECTOR_SERVICE = {
  name: 'Use Life Is from your AI app' as const,
  sends: 'Only when the AI app asks: what Life Is holds in the sections you check for that connection goes to the company that makes that AI app, through that company\'s servers. ' +
    'With "It may add things" checked, it can add a grocery line, a calendar event, a reminder, a title on a list, a meal on the meal plan, a new recipe, more of something in the pantry, a thing, a place to keep things in, a project, a jotting or spending. ' +
    'With "It may add things" checked, it can also move pantry items to your trash, unless you uncheck "It may move pantry items to the trash". ' +
    'With "It may change pantry amounts" checked, it can change a pantry amount. With "It may check off and remove grocery lines", it can check a grocery line off or move one to your trash. ' +
    'With "Wishlist" and "It may add to and change the wishlist" checked, it can put a wish on someone\'s list, change a wish, and mark it got. It never reads or changes a wish meant as a gift for you, and it takes no wish off. ' +
    'With "It may change things" checked, it can change an event, a meal, a recipe, a thing, a project, a jotting or spending in the sections you check, and check off a jotting, a project or a title on a list. That box covers pantry amounts and checking off grocery lines too. ' +
    'With "It may remove things (to the trash)" checked, it can remove those, grocery lines and pantry items when you ask it to, and the person in charge sees a line on Home saying which AI app removed how many, and from where. ' +
    'What it removes stays in your trash for 30 days, where you can bring it back. It deletes nothing for good. ' +
    'It can see what is in your trash from the sections you check. With "It may add things" checked, it can bring that back. ' +
    'Nothing is sent at any other time.',
};

export const CONNECTOR_SECTIONS: readonly { id: SectionId; title: string; says: string; warning?: string }[] = [
  { id: 'kitchen', title: 'Kitchen', says: "Recipes, the pantry, the grocery list and the week's meals." },
  { id: 'calendar', title: 'Calendar', says: 'Events and plans coming up. Calendars you follow show only as busy.' },
  { id: 'things', title: 'Things', says: 'What you own and where it is kept.' },
  { id: 'projects', title: 'Projects', says: 'Your projects: their steps and notes, what they use, and what they cost.' },
  { id: 'lists', title: 'Lists', says: 'Your lists of films, shows, music, books and games.' },
  { id: 'wishlist', title: 'Wishlist', says: 'Wishes for the people in your household, with price, link and note. Never a wish meant as a gift for you.' },
  { id: 'money', title: 'Money', says: 'Your spending, a month at a time: what was bought, how much, and the budget for each category.',
    warning: 'This is your spending, with names and amounts. Check it only if you are comfortable with the company that makes the AI app seeing it.' },
  { id: 'jottings', title: 'Jottings', says: 'Your own private jottings. With the boxes below, it can add, change, check off or remove one.',
    warning: 'Jottings are your own stray thoughts, and no one else in your household can see them. Check this only if you are comfortable with the company that makes the AI app reading them.' },
];
const SECTION_IDS = CONNECTOR_SECTIONS.map((s) => s.id) as readonly SectionId[];
const titleOf = (id: SectionId) => CONNECTOR_SECTIONS.find((s) => s.id === id)!.title;

/** The two broad ticks, as Settings and the approval page say them. */
export const EDIT_TICK = 'It may change things';
export const REMOVE_TICK = 'It may remove things (to the trash)';

export const CONNECTOR_NEVER = 'Never included, whatever you check: guns and ammunition, measures, checkups, daily check-ins, the incident log, gift ideas, any wish meant as a gift for you, and spending made for gifts, passwords and keys, the house manual, mail, and notes on the calendar.';
export const CONNECTOR_ADDS = 'It can add a grocery line, an event, a reminder, a list title, a meal, a recipe, pantry items, a thing, a place, a project, a jotting or spending, and move pantry items to your trash.';
/** The rest of what "It may add things" means, kept behind "How this works". */
export const CONNECTOR_ADDS_MORE = [
  'A pantry item it removes waits in your trash for 30 days, where you can bring it back. Uncheck "It may move pantry items to the trash" to stop it removing anything from the pantry.',
  'Changing a pantry amount has its own box, "It may change pantry amounts".',
  'Checking off and removing grocery lines has its own box, "It may check off and remove grocery lines".',
  'It can also add a thing, a place to keep things in, a project, a jotting or spending.',
  'It can add a note to an event or a project. It never reads a note on the calendar.',
  'It can see what is in your trash from the sections you check, and bring that back.',
  'A project can come with its steps, what it uses and what it should cost. It never marks a cost paid.',
  'Changing a meal, a recipe, an event, a thing, a project, a jotting or spending has its own box, "It may change things". That box covers pantry amounts and checking off grocery lines too.',
  'Removing has its own box too, "It may remove things (to the trash)". That box covers grocery lines and pantry items too. It removes only when you ask, everything waits in your trash for 30 days, and the person in charge sees a line on Home.',
  'You can undo the grocery lines, events, reminders, titles, meals, recipes and wishes it added.',
  'Wishlist changes have their own box, "It may add to and change the wishlist". It can add a wish, change one and mark it got, and it never takes one off.',
];

/** A connection that has not been used for this many days ends by itself. */
export const UNUSED_DAYS = 90;
export const MOST_CONNECTIONS = 10;
/** Past this many characters, the longest lists in an answer are shortened, and the AI app is told. */
export const RESULT_LIMIT = 120_000;
export const HOUSEHOLD_KEY = 'ai_connector';
/** The log keeps a line this many days. */
const LOG_DAYS = 90;
const LOG_SHOWN = 100;
/** How much of a project's notes is read out, and the most a tool may write there: the two are the same, so changing notes that were read loses none of them. */
const NOTES_LIMIT = 8000;
/** The most a project's notes hold (projects.ts), and an event's note (calendar.ts). */
const PROJECT_NOTES = 20_000;
const EVENT_NOTE = 2000;
/** The longest a place's name can be, as inventory.ts keeps it. A longer one is refused here, never cut short. */
const PLACE_NAME = 80;
const DAY_MS = 86_400_000;

export type ConnectionInfo = {
  id: number; name: string; app_name: string; sections: SectionId[]; may_add: boolean; may_change_pantry: boolean; may_tidy_groceries: boolean; may_trash_pantry: boolean; may_change_wishlist: boolean; may_edit: boolean; may_remove: boolean;
  created_at: string; last_used_on: string | null;
  /** The day it ends if it is not used again. */
  ends_on: string;
};
export type LogLine = { id: number; at: string; connection: string; kind: 'read' | 'add' | 'change'; what: string; can_undo: boolean; undone: boolean };
export type ConnectorStatus = {
  household_on: boolean; service: typeof CONNECTOR_SERVICE; sections: typeof CONNECTOR_SECTIONS; never: string; adds: string; adds_more: string[]; edit_tick: string; remove_tick: string; unused_days: number;
  connections: ConnectionInfo[]; log: LogLine[];
};
/** One connection as a tool sees it. `id` 0 is the in-app assistant: nothing is written to the connector's log for it. */
export type Live = { id: number; owner: number; name: string; sections: SectionId[]; may_add: boolean; may_change_pantry?: boolean; may_tidy_groceries?: boolean; may_trash_pantry?: boolean; may_change_wishlist?: boolean; may_edit?: boolean; may_remove?: boolean };
export type ToolInfo = {
  name: string; title: string; description: string; inputSchema: object;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: false };
};

// ---------- the household switch, and checking what was sent ----------

export async function householdOn(db: Db): Promise<boolean> {
  return (await db.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [HOUSEHOLD_KEY]))?.value === '1';
}

/** Tidies and checks what the approval page or Settings sent. */
export function checkConnection(input: { name?: string | null; sections?: string[]; may_add?: boolean; may_change_pantry?: boolean; may_tidy_groceries?: boolean; may_trash_pantry?: boolean; may_change_wishlist?: boolean; may_edit?: boolean; may_remove?: boolean }): { name: string; sections: SectionId[]; may_add: boolean; may_change_pantry: boolean; may_tidy_groceries: boolean; may_trash_pantry: boolean; may_change_wishlist: boolean; may_edit: boolean; may_remove: boolean } {
  const name = clean(input.name, 60);
  if (!name) throw new Problem(400, 'Give this connection a name, such as "Claude on my iPad"');
  const asked = input.sections ?? [];
  if (!Array.isArray(asked)) throw new Problem(400, 'Say which sections it may look at');
  for (const s of asked) if (!(SECTION_IDS as readonly unknown[]).includes(s)) throw new Problem(400, 'That is not a section a connection can be given');
  return { name, sections: SECTION_IDS.filter((id) => asked.includes(id)), may_add: input.may_add === true, may_change_pantry: input.may_change_pantry === true, may_tidy_groceries: input.may_tidy_groceries === true,
    // Checked unless the person unchecks it: only a plain false turns it off.
    may_trash_pantry: input.may_trash_pantry !== false, may_change_wishlist: input.may_change_wishlist === true,
    may_edit: input.may_edit === true, may_remove: input.may_remove === true };
}

const baseDay = (row: { created_at: string; last_used_on: string | null }) => row.last_used_on ?? row.created_at.slice(0, 10);
/** The day a connection ends if it is not used again. */
const endsOn = (row: { created_at: string; last_used_on: string | null }) => addDays(baseDay(row), UNUSED_DAYS);

/** Whether a connection row is still live today: not ended, and used (or made) less than UNUSED_DAYS ago. It ends on `ends_on`. */
export function stillLive(row: { ended_at: string | null; created_at: string; last_used_on: string | null }, today: string): boolean {
  return row.ended_at === null && dayNumber(today) < dayNumber(endsOn(row));
}

const parseSections = (list: string | null): SectionId[] => SECTION_IDS.filter((id) => (list ?? '').split(',').includes(id));

// ---------- the tools ----------

type Args = Record<string, unknown>;
type Ctx = { db: Db; clock: Clock; live: Live; today: string };
type Done = { text: string; what: string; added?: { kind: 'grocery' | 'event' | 'list_item' | 'meal' | 'recipe' | 'wish'; ids: string[] };
  /** What went to the trash: the part of Life Is and how many, for the line the person in charge sees. Never what it was. */
  removed?: { area: string; count: number };
  /** Stickers to print: the server draws the sheet (it has the address and the drawing) and adds the link to the text. */
  stickers?: { size: 'large' | 'small' | 'tiny'; orientation: 'wide' | 'tall'; theme: string; show: { name: boolean; place: boolean; asset: boolean }; items: { name: string; place: string | null; asset_no: string | null; code: string }[] } };
/**
 * `add` tools need "may add"; `edit` tools need "It may change things" and `remove` tools "It may remove things (to the trash)",
 * each its own tick, off to begin with and never implied by another. The older, narrower ticks still work for what they always
 * allowed: `change` (pantry amounts), `tidy` (grocery lines) and `trash` (pantry items, with "may add"). `wish` tools need only
 * their own tick. No tool deletes for good: what a tool removes goes to the person's trash, and no tool takes a wish off.
 */
type ToolDef = ToolInfo & { /** Hands a file back, which only a connection can carry. The in-app assistant is not offered it. */ file?: boolean; /** 'any': a tool for the trash, which works for whichever sections are checked and shows only what came from them. */ section: SectionId | 'any'; add: boolean; change?: boolean; tidy?: boolean; trash?: boolean; wish?: boolean; edit?: boolean; remove?: boolean; run(ctx: Ctx, args: Args): Promise<Done> };

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ADD = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
/** Takes something away (to the trash), so the AI app asks the person before it runs. */
const REMOVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

function text(args: Args, key: string, limit: number, required = false): string | null {
  const given = args[key];
  if (given !== undefined && given !== null && typeof given !== 'string') throw new Problem(400, `"${key}" must be text`);
  const value = clean(given as string | null | undefined, limit);
  if (required && !value) throw new Problem(400, `"${key}" is needed`);
  return value;
}
function whole(args: Args, key: string, fallback: number, least: number, most: number): number {
  const given = args[key];
  if (given === undefined || given === null) return fallback;
  if (typeof given !== 'number' || !Number.isInteger(given) || given < least || given > most) throw new Problem(400, `"${key}" is a whole number from ${least} to ${most}`);
  return given;
}

/** Arrays inside an answer, so the longest can be shortened. */
function arraysIn(value: unknown, depth = 0, found: unknown[][] = []): unknown[][] {
  if (depth > 4 || value === null || typeof value !== 'object') return found;
  if (Array.isArray(value)) { found.push(value); for (const v of value) arraysIn(v, depth + 1, found); }
  else for (const v of Object.values(value)) arraysIn(v, depth + 1, found);
  return found;
}
/** The answer as text no longer than the limit: the longest lists are halved until it fits, and a note says so. */
function fit(out: Record<string, unknown>, limit = RESULT_LIMIT): string {
  let json = JSON.stringify(out);
  for (let rounds = 0; json.length > limit && rounds < 200; rounds += 1) {
    const longest = arraysIn(out).filter((a) => a.length > 1).sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
    if (!longest) break;
    longest.length = Math.ceil(longest.length / 2);
    out.note = 'Some lists were shortened to fit; say so if the answer might be in what was left out.';
    json = JSON.stringify(out);
  }
  return json.length > limit ? JSON.stringify({ note: 'The answer was too long to send.' }) : json;
}
const answer = (today: string, data: Record<string, unknown>) => fit({ today, ...data });

/** Things of a kind with a guard (guns and ammunition): their ids and names, never to be named in an answer. */
async function guarded(db: Db, owner: number): Promise<{ ids: Set<number>; names: Set<string> }> {
  const rows = await db.all<{ id: number; name: string }>('SELECT i.id, i.name FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND k.guard IS NOT NULL', [owner]);
  return { ids: new Set(rows.map((r) => r.id)), names: new Set(rows.map((r) => labelKey(r.name))) };
}

/** Whether a project's line may be named: never one for a gun or ammunition, linked or by its name. */
const mayName = (never: { ids: Set<number>; names: Set<string> }, line: { item_id: number | null; label: string }) =>
  !(line.item_id !== null && never.ids.has(line.item_id)) && !never.names.has(labelKey(line.label));

const joined = (names: string[]) => names.join(', ');
const marked = (name: string) => `Added by ${name}`;

/**
 * Who a wish is for, found by the name get_wishlist shows. Only people from the wishlist's own view are ever matched, and that
 * view leaves out the person the connection works for, so a wish for them cannot be made, found or confirmed here.
 */
async function wishPerson(mine: WishlistTools, wanted: string): Promise<{ name: string; user_id: number | null; member_id: number | null }> {
  const people = (await mine.view()).people;
  const found = people.filter((p) => labelKey(p.name) === labelKey(wanted));
  if (found.length === 1) return found[0]!;
  const list = joined(people.map((p) => p.name));
  throw new Problem(400, found.length > 1 ? `More than one person is called "${wanted}". People with a wishlist: ${list}.` : `No wishlist for "${wanted}". People with a wishlist: ${list}.`);
}
/** One wish in the person's reach and not meant as a gift for them: anything else is the same "not found". */
async function wishItem(mine: WishlistTools, id: number): Promise<{ id: number; label: string }> {
  for (const p of (await mine.view()).people) for (const w of p.items) if (w.id === id) return w;
  throw new Problem(404, "That isn't on the wishlist anymore. It may have been taken off. Read get_wishlist for the ids.");
}

/** Said after anything a tool removes. */
const TRASH_NOTE = 'It is in the trash for 30 days: the person can bring it back from Settings, under Trash.';
const pantryRefs = {
  type: 'array', minItems: 1, maxItems: 40, description: 'The pantry items to remove',
  items: { description: 'An item id (a whole number) from get_pantry, or the name of an item', oneOf: [{ type: 'integer' }, { type: 'string' }] },
};

const groceryRefs = (description: string) => ({
  type: 'array', minItems: 1, maxItems: 40, description,
  items: { description: 'A line id (a whole number) from get_grocery_list, or the name of a line', oneOf: [{ type: 'integer' }, { type: 'string' }] },
});

/** Check lines off or put them back. Lines are given by id or by name; a name that fits more than one line changes nothing. */
async function tick(db: Db, clock: Clock, live: Live, args: Args, done: boolean): Promise<Done> {
  const given = args.items;
  if (!Array.isArray(given) || given.length === 0 || given.some((x) => !(typeof x === 'string' || (typeof x === 'number' && Number.isInteger(x))))) throw new Problem(400, '"items" is a list of line ids or names from the grocery list');
  if (given.length > 40) throw new Problem(400, 'Change at most 40 lines at a time');
  const kept = kitchen(db, live.owner, clock);
  const lines = await kept.listGrocery();
  const verb = done ? 'check off' : 'uncheck';
  const chosen = new Map<number, string>();
  const unknown: string[] = [];
  const asks: string[] = [];
  for (const one of given as (string | number)[]) {
    if (typeof one === 'number') {
      const line = lines.find((g) => g.id === one);
      if (line) chosen.set(line.id, line.label); else unknown.push(`id ${one}`);
      continue;
    }
    const key = labelKey(clean(one, 200) ?? '');
    if (!key) { unknown.push('an empty name'); continue; }
    // Only lines that the change would apply to can match a name. Only the exact name changes a line. A partial name never
    // does, even when it fits one line ("milk" is not "Milk chocolate"): the lines are named back, to be changed by id once the person says so.
    const pool = lines.filter((g) => g.done !== done);
    const exact = pool.filter((g) => labelKey(g.label) === key);
    const found = exact.length ? exact : pool.filter((g) => labelKey(g.label).includes(key));
    const list = () => joined(found.slice(0, 8).map((g) => `${g.id} ${[g.amount, g.label].filter(Boolean).join(' ')}`));
    if (exact.length === 1) chosen.set(exact[0]!.id, exact[0]!.label);
    else if (found.length === 0) unknown.push(`"${one}"`);
    else if (exact.length) asks.push(`"${one}" fits ${found.length} lines: ${list()}`);
    else asks.push(`"${one}" is not the exact name of any line. It is part of ${found.length === 1 ? 'the name of' : 'these'}: ${list()}`);
  }
  if (asks.length) {
    return { text: `Which one? Nothing was changed. ${asks.join('. ')}. Ask the person which line, then use its id.`, what: `Tried to ${verb} grocery lines (asked which one)` };
  }
  const todo = [...chosen].filter(([id]) => lines.find((g) => g.id === id)!.done !== done);
  const same = chosen.size - todo.length;
  for (const [id] of todo) await kept.checkOff(id, { done, put_away: false });
  const names = todo.map(([, label]) => label);
  const rest = [
    same ? `${same === 1 ? 'One was' : `${same} were`} already ${done ? 'checked off' : 'unchecked'}.` : '',
    unknown.length ? `Not found: ${joined(unknown)}.` : '',
  ].filter(Boolean).join(' ');
  if (names.length === 0) return { text: `Nothing was changed. ${rest}`.trim(), what: `Tried to ${verb} grocery lines (nothing changed)` };
  return { text: `${done ? 'Checked off' : 'Unchecked'}: ${joined(names)}.${rest ? ` ${rest}` : ''}`, what: `${done ? 'Checked off' : 'Unchecked'} on the grocery list: ${joined(names)}` };
}

/** What a project can be given in one call, shared by add_project and add_to_project (checked in partsOf). */
const PART_LISTS = {
  steps: {
    type: 'array', maxItems: 60, description: 'What to do, in order. Give a "spec" only where one matters and is known, never a guess; the person checks each one before the job',
    items: object({ text: { type: 'string', description: 'What to do, such as "Loosen the drain plug", 300 characters at most' }, spec: { type: 'string', description: 'A torque, an amount or a size, such as "25 ft-lb" or "5 qt 0W-20"' } }, ['text']),
  },
  uses: {
    type: 'array', maxItems: 40, description: 'The tools, parts and supplies it needs. Each has a "thing_id" (something they own) or a "name" (something they still have to get), never both',
    items: object({
      thing_id: { type: 'integer', description: 'The id of a thing they own, from find_things' }, name: { type: 'string', description: 'What it is, when they do not have it yet' },
      amount: { type: 'number', description: 'How much gets used up. Leave it out for a tool' }, unit: { type: 'string', description: 'Its unit, such as qt, ft or pc' },
      note: { type: 'string', description: 'Such as the size or part number that fits' },
    }),
  },
  costs: {
    type: 'array', maxItems: 40, description: 'What they still have to pay for. Leave out what they already own',
    items: object({ what: { type: 'string' }, planned_cents: { type: 'integer', minimum: 0, description: 'About how much, in cents (1299 is 12.99). Leave it out when it is not known' }, note: { type: 'string' } }, ['what']),
  },
};

/**
 * What a connection may see of the person's trash: only what the person (or an AI app for them) deleted, only from the sections
 * checked for this connection, and never what no tool would have shown while it was there: a gun or ammunition, a recipe from a
 * book, spending made for a gift, or, for a kid, a title for grown-ups only. Anything kept another way is left out.
 */
const TRASH_ROOTS: Record<string, SectionId> = {
  recipes: 'kitchen', pantry: 'kitchen', grocery: 'kitchen', meal_plan: 'kitchen', items: 'things', places: 'things',
  projects: 'projects', project_steps: 'projects', project_costs: 'projects', project_items: 'projects',
  events: 'calendar', jottings: 'jottings', media: 'lists', money_entries: 'money',
};
type TrashSeen = { id: number; what: string; from: string; removed_on: string; kept_until: string };
async function trashSeen(db: Db, clock: Clock, live: Live): Promise<TrashSeen[]> {
  await tidyTrash(db, clock());
  const roots = Object.keys(TRASH_ROOTS).filter((t) => live.sections.includes(TRASH_ROOTS[t]!));
  if (roots.length === 0) return [];
  const rows = await db.all<{ id: number; area: string; label: string; root: string; rows: string; deleted_at: string }>(
    `SELECT id, area, label, root, rows, deleted_at FROM trash WHERE user_id = ? AND root IN (${roots.map(() => '?').join(', ')}) ORDER BY deleted_at DESC, id DESC LIMIT 200`, [live.owner, ...roots]);
  if (rows.length === 0) return [];
  const never = await guarded(db, live.owner);
  const openKinds = new Set((await db.all<{ id: number }>('SELECT id FROM kinds WHERE owner_id = ? AND guard IS NULL', [live.owner])).map((k) => k.id));
  const gifts = new Set((await db.all<{ entry_id: number }>('SELECT entry_id FROM holiday_gifts WHERE entry_id IS NOT NULL')).map((r) => r.entry_id));
  const kid = await asKid(db, live.owner);
  const out: TrashSeen[] = [];
  for (const entry of rows) {
    let first: { r: number; row: Record<string, unknown> } | undefined;
    let all: { t: string }[] = [];
    try { all = JSON.parse(entry.rows) as { t: string }[]; first = (all as unknown[])[0] as typeof first; } catch { continue; }
    const row = first?.row;
    if (!first || !row) continue;
    let what = entry.label;
    if (entry.root === 'recipes' && fromBook(row.tags as string | null)) continue;
    if (entry.root === 'items' && !(typeof row.kind_id === 'number' && openKinds.has(row.kind_id))) continue;
    if (entry.root === 'project_items' && !mayName(never, { item_id: (row.item_id as number | null) ?? null, label: String(row.label ?? '') })) continue;
    if (entry.root === 'money_entries' && (gifts.has(first.r) || all.some((k) => k.t === 'holiday_gifts'))) continue;
    if (entry.root === 'media' && kid && row.grown_ups === 1) continue;
    if (entry.root === 'meal_plan' && row.title == null) {
      // A meal is named by its recipe only while that recipe may be named: never one from a book, or one that is gone.
      const recipe = typeof row.recipe_id === 'number' ? await db.get<{ title: string; tags: string | null }>('SELECT title, tags FROM recipes WHERE id = ?', [row.recipe_id]) : undefined;
      what = `${recipe && !fromBook(recipe.tags) ? recipe.title : 'A meal'} on ${String(row.day ?? '')}`.trim();
    }
    const day = entry.deleted_at.slice(0, 10);
    out.push({ id: entry.id, what, from: entry.area, removed_on: day, kept_until: new Date(new Date(entry.deleted_at).getTime() + TRASH_DAYS * DAY_MS).toISOString().slice(0, 10) });
  }
  return out;
}

const TOOLS: ToolDef[] = [
  {
    name: 'get_grocery_list', section: 'kitchen', add: false, title: 'Read the grocery list', annotations: READ,
    description: 'What is still to buy on the grocery list. Each line has an id, for the tools that check lines off or remove them. A line with a store is set to be bought there on this trip. Say include_checked to see the checked lines too.',
    inputSchema: object({ include_checked: { type: 'boolean', description: 'Also list the lines already checked off' } }),
    async run({ db, clock, live, today }, args) {
      if (args.include_checked !== undefined && typeof args.include_checked !== 'boolean') throw new Problem(400, '"include_checked" is true or false');
      const items = (await kitchen(db, live.owner, clock).listGrocery()).filter((g) => !g.done || args.include_checked === true)
        .map((g) => ({ id: g.id, item: [g.amount, g.label].filter(Boolean).join(' '), checked: g.done, ...(g.store ? { store: g.store } : {}), ...(g.note ? { note: g.note } : {}) }));
      return { text: answer(today, { grocery_list: items }), what: 'Read the grocery list' };
    },
  },
  {
    name: 'get_meals', section: 'kitchen', add: false, title: 'Read the planned meals', annotations: READ,
    description: 'The meal plan, by day: from today, or from the day given as "from" (like 2046-03-05). Say how many days (1 to 14; 7 if left out). ' +
      'A meal that is a saved recipe says recipe: true; find_recipes shows that recipe. A meal on one of the person\'s own meal names (such as "Meal prep") gives that name too. Each meal has an id, which the tools that change one or take one away need.',
    inputSchema: object({
      days: { type: 'integer', minimum: 1, maximum: 14, description: 'How many days' },
      from: { type: 'string', description: 'The first day, like 2046-03-05. Left out: today' },
    }),
    async run({ db, clock, live, today }, args) {
      const days = whole(args, 'days', 7, 1, 14);
      const from = text(args, 'from', 10) ?? today;
      try { dayNumber(from); } catch { throw new Problem(400, '"from" is a day, like 2046-03-05'); }
      const meals = (await kitchen(db, live.owner, clock).listPlan(from, days)).map((m) => ({
        id: m.id, day: m.day, meal: m.any_time ? 'any time' : m.meal, ...(m.meal_name ? { meal_name: m.meal_name } : {}), what: m.recipe_title ?? m.title ?? 'A meal',
        ...(m.recipe_id !== null ? { recipe: true } : {}), ...(m.servings !== null ? { servings: m.servings } : {}), ...(m.leftover ? { leftovers: true } : {}), ...(m.cooked_on ? { cooked: true } : {}),
      }));
      return { text: answer(today, { ...(from === today ? {} : { from }), meals }), what: from === today ? "Read the week's meals" : `Read the meals from ${from}` };
    },
  },
  {
    name: 'get_pantry', section: 'kitchen', add: false, title: 'Read the pantry', annotations: READ,
    description: 'What is in the pantry, with amounts, the place each is kept in, and use-by days. Food kept in more than one batch lists each batch. Each item has an id, for the tool that removes items.', inputSchema: object({}),
    async run({ db, clock, live, today }) {
      const items = (await kitchen(db, live.owner, clock).listPantry()).items
        .map((p) => ({ id: p.id, name: p.name, ...(p.quantity !== null ? { amount: p.amount } : {}), ...(p.place ? { place: p.place } : {}), ...(p.expires_on ? { use_by: p.expires_on } : {}), ...(p.frozen_on ? { frozen_on: p.frozen_on } : {}),
          ...(p.split ? { batches: p.batches.map((b) => ({ amount: b.amount, ...(b.place ? { place: b.place } : {}), ...(b.opened_on ? { opened_on: b.opened_on } : {}), ...(b.expires_on ? { use_by: b.expires_on } : {}), ...(b.frozen_on ? { frozen_on: b.frozen_on } : {}), ...(b.thawed_on ? { thawed_on: b.thawed_on } : {}) })) } : {}), ...(p.opened_on && !p.split ? { opened_on: p.opened_on } : {}), ...(p.low ? { running_low: true } : {}) }));
      return { text: answer(today, { pantry: items }), what: 'Read the pantry' };
    },
  },
  {
    name: 'find_recipes', section: 'kitchen', add: false, title: 'Find recipes', annotations: READ,
    description: 'Recipes with their ingredients. Give words to look for in a title or an ingredient, or leave it out to list them all. When three or fewer match, the steps come too, and so do the steps of a recipe whose title is exactly the words given. ' +
      "The household's go-to recipes, its staple meals, say household_go_to: true. Say go_to_only to list just those. Nobody's personal stars are shown. Each recipe has an id, which the tools that change one or take one away need.",
    inputSchema: object({
      query: { type: 'string', description: 'Words to look for in a title or an ingredient. AND, OR and NOT (in capitals), +word, -word to leave one out, and "quotes" for words that go together all work.' },
      go_to_only: { type: 'boolean', description: "Only the household's go-to recipes" },
      max_minutes: { type: 'integer', minimum: 1, description: 'Only recipes that take this many minutes or less to make (preparing and cooking). Those with no time set are left out, and counted as with_no_time_set.' },
    }),
    async run({ db, clock, live, today }, args) {
      const query = text(args, 'query', 100);
      if (args.go_to_only !== undefined && typeof args.go_to_only !== 'boolean') throw new Problem(400, '"go_to_only" is true or false');
      if (args.max_minutes !== undefined && (typeof args.max_minutes !== 'number' || !Number.isInteger(args.max_minutes) || args.max_minutes < 1)) throw new Problem(400, '"max_minutes" is a whole number of minutes');
      const limit = typeof args.max_minutes === 'number' ? args.max_minutes : null;
      const minutesOf = (r: { prep_minutes: number | null; cook_minutes: number | null }) => (r.prep_minutes === null && r.cook_minutes === null ? null : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0));
      const every = await kitchen(db, live.owner, clock).listRecipes({ q: query, goTo: args.go_to_only === true, outward: true });
      const untimed = limit === null ? 0 : every.filter((r) => minutesOf(r) === null).length;
      const found = (limit === null ? every : every.filter((r) => { const m = minutesOf(r); return m !== null && m <= limit; })).slice(0, 60);
      const lines = found.length === 0 ? [] : await db.all<{ recipe_id: number; part: string; text: string }>(
        `SELECT recipe_id, part, text FROM recipe_lines WHERE recipe_id IN (${found.map(() => '?').join(',')}) AND is_heading = 0 ORDER BY recipe_id, sort_order`, found.map((r) => r.id));
      const recipes = found.map((r) => ({
        id: r.id, title: r.title, ...(r.go_to ? { household_go_to: true } : {}), ...(r.tags.length ? { tags: r.tags.join(', ') } : {}), ...(r.description ? { description: r.description.slice(0, 300) } : {}),
        ...(r.servings !== null ? { servings: r.servings } : {}), ...(minutesOf(r) !== null ? { minutes: minutesOf(r) } : {}),
        ingredients: lines.filter((l) => l.recipe_id === r.id && l.part === 'ingredients').map((l) => l.text).slice(0, 40),
        ...(found.length <= 3 || (query !== null && labelKey(r.title) === labelKey(query)) ? { steps: lines.filter((l) => l.recipe_id === r.id && l.part === 'steps').map((l) => l.text).slice(0, 40) } : {}),
      }));
      return { text: answer(today, { recipes, ...(untimed ? { with_no_time_set: untimed } : {}) }), what: query ? `Looked up recipes for "${query}"` : 'Looked through the recipes' };
    },
  },
  {
    name: 'get_calendar', section: 'calendar', add: false, title: 'Read the calendar', annotations: READ,
    description: 'What is on the calendar from today: events and plans, and meals, chores and project dates when those sections are allowed too. Calendars the person follows show only as busy. Say how many days (1 to 31; 14 if left out). ' +
      'To look back, give "from": a day in the past, like 2046-03-05, and the days are counted from there. Events have an id, which the tools that change one or take one away need. ' +
      'An event with "repeats" is one event that comes round: it has the same id each time, and changing or removing it changes every time.',
    inputSchema: object({ days: { type: 'integer', minimum: 1, maximum: 31, description: 'How many days from today, or from "from"' }, from: { type: 'string', description: 'The first day, like 2046-03-05. It can be in the past. Left out: today' } }),
    async run({ db, clock, live, today }, args) {
      const days = whole(args, 'days', 14, 1, 31);
      const from = text(args, 'from', 10) ?? today;
      dayNumber(from);
      // Chores that belong to a gun or ammunition are left out.
      const hidden = new Set((await db.all<{ id: number }>('SELECT j.id FROM upkeep_jobs j JOIN items i ON i.id = j.item_id JOIN kinds k ON k.id = i.kind_id WHERE k.guard IS NOT NULL')).map((r) => `/things/upkeep/${r.id}`));
      // What the calendar borrows from another part (meals, project dates, chores) shows only when that part is ticked too.
      const part: Record<string, SectionId> = { meal: 'kitchen', use_by: 'kitchen', session: 'projects', due: 'projects', media: 'lists', upkeep: 'things' };
      const own = ['event', 'outside', 'plan'];
      const entries = (await calendar(db, live.owner, clock).between(from, days, null, true))
        .filter((e) => !(e.link && hidden.has(e.link)))
        .filter((e) => own.includes(e.kind) || (part[e.kind] !== undefined && live.sections.includes(part[e.kind]!)))
        .map((e) => e.kind === 'outside'
          ? { day: e.day, ...(e.time ? { time: e.time } : {}), what: 'busy' }
          : { ...(e.kind === 'event' && e.id !== null ? { id: e.id } : {}), day: e.day, ...(e.time ? { time: e.time } : {}), kind: e.kind, title: e.title, ...(e.kind === 'plan' || e.kind === 'meal' ? (e.detail ? { detail: e.detail } : {}) : {}), ...(e.repeats ? { repeats: REPEAT_WORDS[e.repeats] } : {}) });
      return { text: answer(today, { from, days, calendar: entries }), what: from === today ? 'Read the calendar' : `Read the calendar from ${from}` };
    },
  },
  {
    name: 'find_things', section: 'things', add: false, title: 'Find things you own', annotations: READ,
    description: 'The things the person keeps, with the amount and where each is, and "to_donate" (the place) for one marked to donate but not yet dropped off. Give words to look for in a name or kind, or leave it out to list them all. Each thing has an id, which the tools that change one or take one away need. "kinds" lists the kinds a new thing can be, and "places" lists every place one can be kept in.',
    inputSchema: object({ query: { type: 'string', description: 'Words to look for in a name or kind. AND, OR and NOT (in capitals), +word, -word to leave one out, and "quotes" for words that go together all work.' } }),
    async run({ db, live, today }, args) {
      const query = text(args, 'query', 100);
      const places = placePaths(await db.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [live.owner]));
      const rows = await db.all<{ id: number; name: string; kind: string; quantity: number | null; unit: string | null; place_id: number | null; donate_to: string | null }>(
        `SELECT i.id, i.name, k.name AS kind, i.quantity, i.unit, i.place_id,
                (SELECT p.name FROM item_donations d JOIN donate_places p ON p.id = d.place_id WHERE d.item_id = i.id AND d.dropped_on IS NULL) AS donate_to
         FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL ORDER BY k.name, i.name`, [live.owner]);
      const key = query ? labelKey(query) : '';
      // A plain search is looked for as it is written; AND, OR, NOT, + and -, and "quotes" work as searchQuery.ts says.
      const asked = query ? readSearch(query) : null;
      const fits = (t: { name: string; kind: string }) => !asked || (asked.plain ? labelKey(`${t.name} ${t.kind}`).includes(key) : matchesSearch(asked, t.name, t.kind));
      const things = rows.filter(fits)
        .map((t) => ({ id: t.id, name: t.name, kind: t.kind, ...(t.quantity !== null ? { amount: [t.quantity, t.unit].filter((x) => x !== null).join(' ') } : {}), ...(t.place_id !== null && places.has(t.place_id) ? { where: places.get(t.place_id) } : {}), ...(t.donate_to ? { to_donate: t.donate_to } : {}) }));
      const kinds = (await db.all<{ name: string }>('SELECT name FROM kinds WHERE owner_id = ? AND guard IS NULL ORDER BY name', [live.owner])).map((k) => k.name);
      // Every place, with or without something in it, so a new thing can be given one that is there.
      const spots = [...places.values()].sort((a, b) => inOrder(a.toLowerCase(), b.toLowerCase()));
      return { text: answer(today, { things, kinds, places: spots }), what: query ? `Looked through your things for "${query}"` : 'Looked through your things' };
    },
  },
  {
    name: 'get_projects', section: 'projects', add: false, title: 'Read projects', annotations: READ,
    description: 'Projects still going: status, when wanted by, how many steps are done and the next one, what each uses, its budget in cents, and the captions of its pictures (Idea or Mine). The pictures themselves are never shared. Each project has an id, which get_project (the whole project, with its notes and every step) and the tools that change one or take one away need.', inputSchema: object({}),
    async run({ db, clock, live, today }) {
      const making = projects(db, live.owner, clock);
      const never = await guarded(db, live.owner);
      const open = (await making.listProjects()).filter((p) => !['done', 'dropped'].includes(p.status)).slice(0, 40);
      const out = await Promise.all(open.map(async (p) => {
        const whole = await making.getProject(p.id);
        return {
          id: p.id, name: p.name, status: p.status, ...(p.activity ? { activity: p.activity } : {}), ...(p.due_on ? { wanted_by: p.due_on } : {}),
          ...(p.steps_total ? { steps_done: `${p.steps_done} of ${p.steps_total}` } : {}), ...(p.next_step ? { next_step: p.next_step.text } : {}),
          uses: whole.lines.filter((l) => mayName(never, l))
            .map((l) => ({ what: l.label, ...(l.amount ? { amount: l.amount } : {}), ...(l.short ? { short_by: l.short_text } : {}), ...(l.used_on ? { used: true } : {}) })),
          ...(whole.costs.length ? { budget: { planned_cents: whole.budget.planned, spent_cents: whole.budget.spent, left_cents: whole.budget.left } } : {}),
          ...(whole.steps.length ? { steps: whole.steps.slice(0, 200).map((x) => ({ text: x.text, ...(x.spec ? { spec: x.spec } : {}), ...(x.done_on ? { done: true } : {}) })) } : {}),
          ...(whole.job ? { for_upkeep_job: whole.job.name } : {}),
          // Only each picture's caption and whether it is an idea or the person's own work. The pictures themselves never leave.
          ...(whole.pictures.length ? { pictures: whole.pictures.slice(0, 40).map((x) => ({ kind: x.kind === 'idea' ? 'Idea' : 'Mine', ...(x.caption ? { caption: x.caption } : {}) })) } : {}),
        };
      }));
      return { text: answer(today, { projects: out }), what: 'Read your projects' };
    },
  },
  {
    name: 'get_project', section: 'projects', add: false, title: 'Read one project', annotations: READ,
    description: 'One whole project, by its id from get_projects: its notes, its steps in order, what it uses, and what it costs, in cents. Each step, use and cost has an id, for the tools that change one or take one away. ' +
      'In "uses", to_get marks something not linked to a thing the person owns, and short_by is how much more is needed. When Things is allowed too, a use that is one of their things also has its thing_id, how much they have, and where it is kept.',
    inputSchema: object({ id: { type: 'integer', description: 'The project id from get_projects' } }, ['id']),
    async run({ db, clock, live, today }, args) {
      const p = await ownProject(projects(db, live.owner, clock), idOf(args, 'id', 'get_projects'));
      const never = await guarded(db, live.owner);
      // What a use has from Things (its id, how much there is, where it is kept) shows only when Things is ticked too.
      const things = live.sections.includes('things');
      const out = {
        id: p.id, name: p.name, status: p.status, ...(p.activity ? { activity: p.activity } : {}), ...(p.due_on ? { wanted_by: p.due_on } : {}),
        ...(p.started_on ? { started_on: p.started_on } : {}), ...(p.finished_on ? { finished_on: p.finished_on } : {}),
        ...(p.notes ? { notes: p.notes.slice(0, NOTES_LIMIT) } : {}), ...((p.notes?.length ?? 0) > NOTES_LIMIT ? { notes_cut_short: true } : {}),
        steps: p.steps.map((x) => ({ id: x.id, text: x.text, ...(x.spec ? { spec: x.spec } : {}), ...(x.done_on ? { done_on: x.done_on } : {}) })),
        uses: p.lines.filter((l) => mayName(never, l)).map((l) => ({
          id: l.id, what: l.label, ...(l.amount ? { amount: l.amount } : {}), ...(l.item_id === null && !l.used_on ? { to_get: true } : {}), ...(l.short ? { short_by: l.short_text } : {}),
          ...(things && l.item_id !== null ? { thing_id: l.item_id, ...(l.have ? { have: l.have } : {}), ...(l.place ? { where: l.place } : {}) } : {}),
          ...(l.used_on ? { used_on: l.used_on } : {}), ...(l.note ? { note: l.note } : {}),
        })),
        ...(p.job ? { for_upkeep_job: p.job.name } : {}),
        costs: p.costs.map((c) => ({
          id: c.id, what: c.label, ...(c.planned_cents !== null ? { planned_cents: c.planned_cents } : {}),
          ...(c.paid_on ? { paid_on: c.paid_on, paid_cents: c.actual_cents ?? 0 } : {}), ...(c.note ? { note: c.note } : {}),
        })),
        ...(p.costs.length ? { budget: { planned_cents: p.budget.planned, spent_cents: p.budget.spent, left_cents: p.budget.left } } : {}),
        ...(p.pictures.length ? { pictures: p.pictures.slice(0, 40).map((x) => ({ kind: x.kind === 'idea' ? 'Idea' : 'Mine', ...(x.caption ? { caption: x.caption } : {}) })) } : {}),
      };
      return { text: answer(today, { project: out }), what: `Read a project: ${p.name}` };
    },
  },
  {
    name: 'get_lists', section: 'lists', add: false, title: 'Read lists', annotations: READ,
    description: 'The lists of titles (films, shows, music, books, games) the person can see, with what is on each. Each list has an id and each title a title_id, for the tools that mark a title done or take it off.', inputSchema: object({}),
    async run({ db, clock, live, today }) {
      // An app acting for a kid (or a helper) never sees a title that is for grown-ups only.
      const asKid = Boolean(await db.get("SELECT 1 AS one FROM users WHERE id = ? AND kind != 'adult'", [live.owner]));
      const lists = mediaLists(db, live.owner, clock, asKid);
      const out = [];
      for (const l of (await lists.all()).slice(0, 40)) {
        const whole = await lists.get(l.id);
        out.push({ id: l.id, name: l.name, ...(l.mine ? {} : { belongs_to: l.owner_name }), titles: whole.entries.slice(0, 300).map((e) => ({ title_id: e.media_id, title: e.title, type: e.type, ...(e.creator ? { by: e.creator } : {}), ...(e.year ? { year: e.year } : {}), ...(e.note ? { note: e.note } : {}) })) });
      }
      return { text: answer(today, { lists: out }), what: 'Read your lists' };
    },
  },
  {
    name: 'get_wishlist', section: 'wishlist', add: false, title: 'Read the wishlist', annotations: READ,
    description: 'The wishlists of the people in the household, one list each, with what is wished for: its id, name, price in cents, store, link, note, and whether it was got. ' +
      'A wish meant as a gift for the person themselves is never here. The ids are for change_wish and mark_wish_got, if they are allowed.',
    inputSchema: object({ include_got: { type: 'boolean', description: 'Also list the wishes already got. Left out: only the ones still wished for' } }),
    async run({ db, clock, live, today }, args) {
      if (args.include_got !== undefined && typeof args.include_got !== 'boolean') throw new Problem(400, '"include_got" is true or false');
      const out = (await wishlist(db, live.owner, clock).view()).people.map((p) => ({
        for: p.name,
        wishes: p.items.filter((w) => w.got_on === null || args.include_got === true).slice(0, 100).map((w) => ({
          id: w.id, name: w.label, ...(w.cents !== null ? { price_cents: w.cents } : {}), ...(w.store ? { store: w.store } : {}),
          ...(w.link ? { link: w.link } : {}), ...(w.note ? { note: w.note } : {}), ...(w.sale ? { sale_ends: w.sale.until } : {}), got: w.got_on !== null,
        })),
      }));
      return { text: answer(today, { wishlists: out }), what: 'Read the wishlist' };
    },
  },
  {
    name: 'add_wish', section: 'wishlist', add: false, wish: true, title: 'Add a wish', annotations: ADD,
    description: "Put a wish on someone's wishlist. Say who it is for, as named in get_wishlist. A price is in cents (1299 is 12.99). The link starts with http:// or https://. " +
      'It cannot put a wish on the list of the person it is working for: those stay hidden from them.',
    inputSchema: object({
      name: { type: 'string', description: 'What is wished for' }, for: { type: 'string', description: 'Who it is for, as named in get_wishlist' },
      price_cents: { type: 'integer', minimum: 0, description: 'The price in cents, if known' }, link: { type: 'string', description: 'A web address, if known' },
      note: { type: 'string', description: 'A few words about it' },
    }, ['name', 'for']),
    async run({ db, clock, live }, args) {
      const name = text(args, 'name', 200, true)!;
      const note = text(args, 'note', 400);
      const mine = wishlist(db, live.owner, clock);
      const who = await wishPerson(mine, text(args, 'for', 80, true)!);
      const made = await mine.put({
        ...(who.user_id !== null ? { user_id: who.user_id } : { member_id: who.member_id }), label: name,
        cents: args.price_cents === undefined || args.price_cents === null ? null : whole(args, 'price_cents', 0, 0, 100_000_000), link: text(args, 'link', 500), note: [note, marked(live.name)].filter(Boolean).join('. '),
      });
      return { text: `Put on the wishlist for ${who.name}: ${name}. Its id is ${made.id}.`, what: `Added a wish for ${who.name}: ${name}`, added: { kind: 'wish', ids: [String(made.id)] } };
    },
  },
  {
    name: 'change_wish', section: 'wishlist', add: false, wish: true, title: 'Change a wish', annotations: ADD,
    description: 'Change a wish found by its id from get_wishlist: its name, link, note, price in cents, or who it is for. Only what is sent changes. Send null for link, note or price_cents to clear it. ' +
      'It cannot take a wish off the list, and a wish meant as a gift for the person it is working for is not found.',
    inputSchema: object({
      id: { type: 'integer', description: 'The wish id from get_wishlist' }, name: { type: 'string' },
      link: { type: ['string', 'null'], description: 'A web address, or null to clear it' }, note: { type: ['string', 'null'], description: 'A few words, or null to clear them' },
      price_cents: { type: ['integer', 'null'], minimum: 0, description: 'The price in cents, or null to clear it' }, for: { type: 'string', description: 'Who it is for now, as named in get_wishlist' },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = whole(args, 'id', -1, 1, Number.MAX_SAFE_INTEGER);
      if (id < 0) throw new Problem(400, '"id" is a wish id from get_wishlist');
      const mine = wishlist(db, live.owner, clock);
      const change: WishChange = {};
      if (args.name !== undefined) change.label = text(args, 'name', 200, true);
      if (args.link !== undefined) change.link = text(args, 'link', 500);
      if (args.note !== undefined) change.note = text(args, 'note', 500);
      if (args.price_cents !== undefined) change.cents = args.price_cents === null ? null : whole(args, 'price_cents', 0, 0, 100_000_000);
      let who: string | null = null;
      if (args.for !== undefined) {
        const person = await wishPerson(mine, text(args, 'for', 80, true)!);
        who = person.name;
        if (person.user_id !== null) change.user_id = person.user_id; else change.member_id = person.member_id;
      }
      if (Object.keys(change).length === 0) throw new Problem(400, 'Say what to change: name, link, note, price_cents or for');
      const before = await wishItem(mine, id);
      await mine.change(id, change);
      return { text: `Changed the wish ${before.label}${who ? `; it is now for ${who}` : ''}.`, what: `Changed a wish: ${before.label}` };
    },
  },
  {
    name: 'mark_wish_got', section: 'wishlist', add: false, wish: true, title: 'Mark a wish got or not got', annotations: ADD,
    description: 'Mark a wish as got (the default), or put it back as not got yet with got: false. Find it by its id from get_wishlist. The wish stays on the list.',
    inputSchema: object({ id: { type: 'integer', description: 'The wish id from get_wishlist' }, got: { type: 'boolean', description: 'true: got it. false: not got yet. Left out: true' } }, ['id']),
    async run({ db, clock, live }, args) {
      const id = whole(args, 'id', -1, 1, Number.MAX_SAFE_INTEGER);
      if (id < 0) throw new Problem(400, '"id" is a wish id from get_wishlist');
      if (args.got !== undefined && typeof args.got !== 'boolean') throw new Problem(400, '"got" is true or false');
      const got = args.got !== false;
      const mine = wishlist(db, live.owner, clock);
      const before = await wishItem(mine, id);
      await mine.change(id, { got });
      return { text: `${before.label} is marked ${got ? 'got' : 'not got yet'}.`, what: `Marked a wish ${got ? 'got' : 'not got'}: ${before.label}` };
    },
  },
  {
    name: 'get_jottings', section: 'jottings', add: false, title: 'Read jottings', annotations: READ,
    description: "The person's own private jottings, newest first, with the day of each. Checked-off ones are marked. Each has an id, which the tools that change, check off or take away a jotting need.", inputSchema: object({}),
    async run({ db, clock, live, today }) {
      const out = (await jottings(db, live.owner, clock).list()).sort((a, b) => Number(a.done) - Number(b.done) || b.id - a.id).slice(0, 300)
        .map((j) => ({ id: j.id, day: j.day, jotting: j.text, ...(j.done ? { checked_off: true } : {}) }));
      return { text: answer(today, { jottings: out }), what: 'Read your jottings' };
    },
  },
  {
    name: 'get_spending', section: 'money', add: false, title: 'Read spending', annotations: READ,
    description: 'Spending for one month (this month if left out): each category with its budget, what was spent and what is left, then what was bought. All amounts are in cents. Each entry has an id, which the tools that change or take away spending need.',
    inputSchema: object({ month: { type: 'string', description: 'A month written like 2046-03' } }),
    async run({ db, clock, live, today }, args) {
      const asked = text(args, 'month', 7);
      if (asked !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) throw new Problem(400, '"month" is written like 2046-03');
      const month = await money(db, live.owner, clock).month(asked);
      // Spending made for a gift stays out, and so does what it added to the totals.
      const gifts = new Set((await db.all<{ entry_id: number }>('SELECT entry_id FROM holiday_gifts WHERE entry_id IS NOT NULL')).map((r) => r.entry_id));
      const counted = await goalEntryIds(db, live.owner);
      let noCategory = month.uncategorised;
      let total = month.total.spent;
      const taken = new Map<number, number>();
      for (const e of month.entries) {
        if (!gifts.has(e.id) || counted.has(e.id)) continue;
        if (e.category_id === null) noCategory -= e.cents; else taken.set(e.category_id, (taken.get(e.category_id) ?? 0) + e.cents);
        total -= e.cents;
      }
      const data = {
        month: month.month, currency: month.currency, amounts_are: 'cents',
        categories: month.categories.map((c) => ({ name: c.name, planned: c.monthly_cents, spent: c.spent - (taken.get(c.id) ?? 0), left: c.left + (taken.get(c.id) ?? 0) })),
        in_no_category: noCategory, paid_on_projects: month.projects.spent, total_spent: total, total_planned: month.total.planned,
        spent_on: month.entries.filter((e) => !gifts.has(e.id)).map((e) => ({ id: e.id, day: e.day, what: e.label, cents: e.cents, ...(e.category ? { category: e.category } : {}) })),
      };
      return { text: answer(today, data), what: `Read your spending for ${month.month}` };
    },
  },

  // ---------- adds ----------
  {
    name: 'add_groceries', section: 'kitchen', add: true, title: 'Add to the grocery list', annotations: ADD,
    description: 'Put things on the grocery list, each written as a person would type it, such as "2 lb chicken thighs". What is already on the list is left alone. Give "store" when the person says where they will buy it, such as "Ace": the things are set to that store for this trip. A thing already on the list with no store is set to it too; one already set to another store stays there and you are told. A store the person has not used before is refused unless new_store is true, so ask first.',
    inputSchema: object({
      items: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 40, description: 'What to buy' },
      store: { type: 'string', description: 'The store to buy these at, like "Ace"' },
      new_store: { type: 'boolean', description: 'True only when the person said this is a new store to add to their stores' },
    }, ['items']),
    async run({ db, clock, live }, args) {
      const given = args.items;
      if (!Array.isArray(given) || given.length === 0 || given.some((x) => typeof x !== 'string')) throw new Problem(400, '"items" is a list of things to buy');
      if (given.length > 40) throw new Problem(400, 'Add at most 40 things at a time');
      const texts = (given as string[]).map((x) => clean(x, 200)).filter((x): x is string => x !== null);
      if (texts.length === 0) throw new Problem(400, '"items" is a list of things to buy');
      if (args.store !== undefined && typeof args.store !== 'string') throw new Problem(400, '"store" is the name of a store');
      if (args.new_store !== undefined && typeof args.new_store !== 'boolean') throw new Problem(400, '"new_store" is true or false');
      // The store is checked before anything is added, so a wrong name changes nothing.
      const asked = text(args, 'store', 100);
      const shop = shopping(db, live.owner, clock);
      let store: string | null = null;
      if (asked) {
        const mine = await shop.stores();
        const known = mine.find((s) => labelKey(s.name) === labelKey(asked));
        if (known) store = known.name;
        else if (args.new_store === true) store = asked;
        else throw new Problem(400, `You have no store called "${asked}". Stores of yours: ${mine.length ? joined(mine.map((s) => s.name)) : 'none yet'}. Nothing was added. Ask the person whether "${asked}" is a new store, then say new_store is true.`);
      }
      const kept = kitchen(db, live.owner, clock);
      const before = new Set((await kept.listGrocery()).map((g) => g.id));
      const done = await kept.addGroceries(texts);
      const fresh = done.items.filter((g) => !before.has(g.id));
      const label = marked(live.name);
      for (const g of fresh) await db.run('UPDATE grocery SET note = ? WHERE id = ? AND owner_id = ?', [g.note ? `${g.note} · ${label}` : label, g.id, live.owner]);
      // Lines that were there already get the store only when they have none; another store the person chose stays.
      const there = done.items.filter((g) => done.already_ids.includes(g.id));
      const setNow = store ? [...fresh, ...there.filter((g) => !g.store)] : [];
      const elsewhere = store ? there.filter((g) => g.store && labelKey(g.store) !== labelKey(store!)) : [];
      if (store && setNow.length > 0) await shop.moveLines(setNow.map((g) => g.id), store);
      const nameOf = (g: { amount: string; label: string }) => [g.amount, g.label].filter(Boolean).join(' ');
      const kept2 = elsewhere.length ? ` ${joined(elsewhere.map((g) => g.label))} ${elsewhere.length === 1 ? 'was' : 'were'} already set to ${joined([...new Set(elsewhere.map((g) => g.store!))])}, so ${elsewhere.length === 1 ? 'it was' : 'they were'} left there.` : '';
      if (fresh.length === 0) {
        const moved = store && setNow.length ? ` ${joined(setNow.map(nameOf))} ${setNow.length === 1 ? 'is' : 'are'} now set to ${store}.` : '';
        return { text: `Those were already on the grocery list. Nothing was added.${moved}${kept2}`, what: `Tried to add to the grocery list: ${joined(texts)} (already there)${store ? `, for ${store}` : ''}` };
      }
      const names = fresh.map(nameOf);
      const already = done.already ? ` ${done.already === 1 ? 'One was' : `${done.already} were`} already there.` : '';
      const at = store ? ` for ${store}` : '';
      const movedOld = store && there.some((g) => !g.store) ? ` ${joined(there.filter((g) => !g.store).map((g) => g.label))} on the list ${there.filter((g) => !g.store).length === 1 ? 'is' : 'are'} now set to ${store} too.` : '';
      return {
        text: `Added to the grocery list${at}: ${joined(names)}.${already}${movedOld}${kept2}`, what: `Added to the grocery list${at}: ${joined(names)}`,
        added: { kind: 'grocery', ids: fresh.map((g) => String(g.id)) },
      };
    },
  },
  {
    name: 'add_event', section: 'calendar', add: true, title: 'Add a calendar event', annotations: ADD,
    description: 'Put an event on the calendar. Days are written like 2046-03-05 and a time like 18:30; with no time it is for the whole day. The day can be in the past, to write down something that happened. ' +
      'A "note" is kept with the event for the person to read in Life Is. Notes on the calendar are never read back to an AI app. ' +
      'For something that comes round, give "repeats": weekly, two_weeks or monthly. It is one event from its first day on, with "repeat_until" as the last day if it ends. Changing or removing it changes every time.',
    inputSchema: object({
      title: { type: 'string' }, day: { type: 'string', description: 'The day, like 2046-03-05. For one that repeats, the first day' },
      end_day: { type: 'string', description: 'The last day, for an event over several days' }, time: { type: 'string', description: 'When it starts, like 18:30' },
      note: { type: 'string', description: `A few words to keep with it, in the person's words, ${EVENT_NOTE - 200} characters at most` },
      repeats: { type: 'string', enum: [...REPEATS], description: 'How it comes round: every week, every two weeks or every month. Left out: once' },
      repeat_until: { type: 'string', description: 'The last day a repeating event may fall on, like 2046-06-30. Left out: it goes on' },
    }, ['title', 'day']),
    async run({ db, clock, live }, args) {
      const title = text(args, 'title', 200, true)!;
      const day = text(args, 'day', 10, true)!;
      const end_day = text(args, 'end_day', 10);
      const time = text(args, 'time', 5);
      const repeats = text(args, 'repeats', 12);
      return addEvent(db, clock, live, { title, day, end_day, time, note: eventNote(args, 'note'), ...(repeats ? { repeats, repeat_until: text(args, 'repeat_until', 10) } : {}) }, 'Added to the calendar');
    },
  },
  {
    name: 'add_reminder', section: 'calendar', add: true, title: 'Add a reminder', annotations: ADD,
    description: 'Put a reminder on the calendar. "when" is said as people say it: "tomorrow at 3 PM", "friday", "2046-03-05", "in 3 days". Left out, it is for today.',
    inputSchema: object({ text: { type: 'string', description: 'What to be reminded of' }, when: { type: 'string', description: 'When, such as "tomorrow at 3 PM"' } }, ['text']),
    async run({ db, clock, live, today }, args) {
      const words = text(args, 'text', 200, true)!;
      const at = readWhen(text(args, 'when', 60), today);
      return addEvent(db, clock, live, { title: words, day: at.day, end_day: null, time: at.time }, 'Added a reminder');
    },
  },
  {
    name: 'add_to_list', section: 'lists', add: true, title: 'Add a title to a list', annotations: ADD,
    description: "Put a title on one of the person's own lists, found by the list's name. The type is film, show, music, book, game or other.",
    inputSchema: object({
      list: { type: 'string', description: "The name of one of the person's own lists" }, title: { type: 'string' },
      type: { type: 'string', enum: ['film', 'show', 'music', 'book', 'game', 'other'] },
    }, ['list', 'title', 'type']),
    async run({ db, clock, live }, args) {
      const wanted = text(args, 'list', 80, true)!;
      const title = text(args, 'title', 300, true)!;
      const type = text(args, 'type', 20, true)!;
      const lists = mediaLists(db, live.owner, clock);
      const list = (await lists.all()).find((l) => l.mine && labelKey(l.name) === labelKey(wanted));
      if (!list) throw new Problem(400, `You have no list called "${wanted}". Lists of yours: ${joined((await lists.all()).filter((l) => l.mine).map((l) => l.name))}.`);
      const on = await lists.get(list.id);
      if (on.entries.some((e) => e.type === type && labelKey(e.title) === labelKey(title))) {
        return { text: `"${title}" was already on ${list.name}. Nothing was added.`, what: `Tried to add to the list ${list.name}: ${title} (already there)` };
      }
      const after = await lists.add(list.id, { title, type, note: marked(live.name) });
      const mine = after.entries.find((e) => e.type === type && labelKey(e.title) === labelKey(title));
      if (!mine) throw new Problem(400, `That could not be added to ${list.name}`);
      return {
        text: `Added to the list ${list.name}: ${title}.`, what: `Added to the list ${list.name}: ${title}`,
        added: { kind: 'list_item', ids: [`${list.id}:${mine.media_id}`] },
      };
    },
  },
  {
    name: 'add_to_pantry', section: 'kitchen', add: true, title: 'Add to the pantry', annotations: ADD,
    description: 'Put things in the pantry: a name, and an amount with its unit if known (such as 2 and "cups"). Something already there gets more; a new one is made. It can give a use-by day, as 2046-03-05; food that already has a day keeps the earlier one. It can name a place, such as "Kitchen › Freezer", for where it is kept; a place that does not exist is refused. Moving food between places is done in the app. Use change_pantry, if it is allowed, to correct an amount.',
    inputSchema: object({
      items: {
        type: 'array', minItems: 1, maxItems: 40, description: 'What to put in the pantry',
        items: object({
          name: { type: 'string', description: 'What it is, such as "flour"' },
          amount: { type: 'number', description: 'How much to add, more than 0. Left out: some' },
          unit: { type: 'string', description: 'Its unit, such as cups, lb or can' },
          date: { type: 'string', description: 'The use-by day printed on it, as 2046-03-05. Left out: no day is set' },
          place: { type: 'string', description: 'Where it is kept, by the name of one of the person\'s places, such as "Kitchen › Freezer". Left out: the place is not changed' },
        }, ['name']),
      },
    }, ['items']),
    async run({ db, clock, live }, args) {
      const given = args.items;
      if (!Array.isArray(given) || given.length === 0 || given.some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) throw new Problem(400, '"items" is a list of things for the pantry, each with a name');
      if (given.length > 40) throw new Problem(400, 'Add at most 40 things at a time');
      const kept = kitchen(db, live.owner, clock);
      const said: string[] = [];
      // Every item is checked (name, amount, day, place) before the first is added, so a bad one adds nothing and a retry cannot double the rest.
      const spots = new Map<string, number>();
      const checked: { name: string; amount: number | null; unit: string | null; date: string | null; place: string | null }[] = [];
      for (const [at, one] of (given as Args[]).entries()) {
        const where = (words: string) => given.length > 1 ? `Item ${at + 1}: ${words}` : words;
        const name = text(one, 'name', 120, true)!;
        if (!/[\p{L}\p{N}]/u.test(name)) throw new Problem(400, where('"name" says what it is, such as "flour". Nothing was added.'));
        const amount = one.amount;
        if (amount !== undefined && amount !== null && (typeof amount !== 'number' || !(amount > 0 && amount < 1e7))) throw new Problem(400, where('"amount" is a number more than 0. Nothing was added.'));
        const date = text(one, 'date', 10);
        if (date) {
          try { dayNumber(date); } catch { throw new Problem(400, where('"date" is a day, like 2046-03-05. Nothing was added.')); }
        }
        const place = text(one, 'place', 200);
        if (place && !spots.has(place)) spots.set(place, await kept.findPlace(place));
        checked.push({ name, amount: typeof amount === 'number' ? amount : null, unit: text(one, 'unit', 30), date, place });
      }
      for (const one of checked) {
        const name = one.name;
        const date = one.date;
        const done = await kept.addPantryAmount({ name, quantity: one.amount, unit: one.unit, place_id: spots.get(one.place ?? '') ?? null, expires_on: date });
        said.push(`${done.item.name} (now ${done.item.amount}${done.was_new ? ', new' : ''}${done.placed ? `, in ${done.item.place}` : one.place ? `, left where it already is${done.item.place ? `: ${done.item.place}` : ''}` : ''}${done.dated === 'set' ? `, use by ${date}` : done.dated === 'kept' ? `, it keeps its use-by day ${done.item.expires_on}` : ''})`);
      }
      return { text: `Added to the pantry: ${joined(said)}.`, what: `Added to the pantry: ${joined(said)}` };
    },
  },

  // ---------- the meal plan and recipes: adds only, never a change ----------
  {
    name: 'add_meals', section: 'kitchen', add: true, title: 'Add meals to the meal plan', annotations: ADD,
    description: 'Put meals on the meal plan. Each has a day (like 2046-03-05), which meal it is (breakfast, lunch, dinner, snack, "any time", or one of the person\'s own meal names; dinner if left out), ' +
      'and either "recipe", the title of a saved recipe, or "title", plain words such as "Tacos" or "Leftovers". A recipe is found by its title; if none or more than one fits, nothing is added and you are told which fit. ' +
      'The same meal already planned for that day and meal is left alone. Nothing is cooked, and the pantry and grocery list do not change. Use add_recipe first to save a recipe that is not there yet.',
    inputSchema: object({
      meals: {
        type: 'array', minItems: 1, maxItems: 42, description: 'The meals to plan',
        items: object({
          day: { type: 'string', description: 'The day, like 2046-03-05' },
          meal: { type: 'string', description: 'breakfast, lunch, dinner, snack, "any time", or one of the person\'s own meal names. Left out: dinner' },
          recipe: { type: 'string', description: 'The title of a saved recipe, as find_recipes gives it' },
          title: { type: 'string', description: 'What the meal is, in plain words, when it is not a saved recipe' },
          servings: { type: 'number', description: 'How many servings to plan for. Left out: the recipe\'s own' },
          note: { type: 'string', description: 'A short note, such as "Thaw the chicken the night before"' },
        }, ['day']),
      },
    }, ['meals']),
    async run({ db, clock, live }, args) {
      const given = args.meals;
      if (!Array.isArray(given) || given.length === 0 || given.some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) throw new Problem(400, '"meals" is a list of meals, each with a day');
      if (given.length > 42) throw new Problem(400, 'Add at most 42 meals at a time');
      const kept = kitchen(db, live.owner, clock);
      const names = await kept.mealNames();
      const recipes = await kept.listRecipes({ outward: true });
      const label = marked(live.name);
      type Slot = { meal: string | null; meal_name_id: number | null; any_time: boolean; name: string };
      const slotOf = (words: string | null): Slot | null => {
        if (!words) return { meal: 'dinner', meal_name_id: null, any_time: false, name: 'dinner' };
        const key = labelKey(words);
        if (key === 'any time' || key === 'anytime') return { meal: null, meal_name_id: null, any_time: true, name: 'any time' };
        const one = names.find((n) => labelKey(n.name) === key);
        if (!one) return null;
        return one.builtin ? { meal: one.meal, meal_name_id: null, any_time: false, name: one.meal } : { meal: null, meal_name_id: one.id, any_time: false, name: one.name };
      };
      // Every meal is checked (day, meal, recipe) before the first is added, so a bad one adds nothing and a retry cannot double the rest.
      const checked: { day: string; slot: Slot; recipe_id: number | null; title: string | null; what: string; servings: number | null; note: string }[] = [];
      const asks: string[] = [];
      for (const [at, one] of (given as Args[]).entries()) {
        const where = (words: string) => given.length > 1 ? `Meal ${at + 1}: ${words}` : words;
        const day = text(one, 'day', 10, true)!;
        try { dayNumber(day); } catch { throw new Problem(400, where('"day" is a day, like 2046-03-05. Nothing was added.')); }
        const slot = slotOf(text(one, 'meal', 40));
        if (!slot) throw new Problem(400, where(`"meal" is one of: ${joined(names.map((n) => n.builtin ? n.meal : n.name))}, or "any time". Nothing was added.`));
        const asked = text(one, 'recipe', 200);
        const title = text(one, 'title', 200);
        if (asked && title) throw new Problem(400, where('Give "recipe" or "title", not both. Nothing was added.'));
        if (!asked && !title) throw new Problem(400, where('Give "recipe", the title of a saved recipe, or "title", what the meal is. Nothing was added.'));
        let recipe: { id: number; title: string } | null = null;
        if (asked) {
          const key = labelKey(asked);
          const exact = recipes.filter((r) => labelKey(r.title) === key);
          const fits = exact.length ? exact : recipes.filter((r) => labelKey(r.title).includes(key));
          if (fits.length === 0) throw new Problem(400, where(`No saved recipe is called "${asked}". Use find_recipes to see the titles, or give the meal as "title" instead. Nothing was added.`));
          if (fits.length > 1) { asks.push(`"${asked}" fits ${fits.length} recipes: ${joined(fits.slice(0, 8).map((r) => `"${r.title}"`))}`); continue; }
          recipe = { id: fits[0]!.id, title: fits[0]!.title };
        }
        const servings = one.servings;
        if (servings !== undefined && servings !== null && (typeof servings !== 'number' || !(servings > 0 && servings <= 1000))) throw new Problem(400, where('"servings" is a number above 0. Nothing was added.'));
        const note = text(one, 'note', 200);
        checked.push({ day, slot, recipe_id: recipe?.id ?? null, title: recipe ? null : title, what: recipe?.title ?? title!, servings: typeof servings === 'number' ? servings : null, note: note ? `${note} · ${label}` : label });
      }
      if (asks.length) return { text: `Which recipe? Nothing was added. ${asks.join('. ')}. Ask the person which one, then give its whole title.`, what: 'Tried to add meals to the meal plan (asked which recipe)' };
      const said: string[] = [];
      const already: string[] = [];
      const ids: string[] = [];
      const taken = new Set<string>();
      for (const one of checked) {
        const at = `${one.day} ${one.slot.name}: ${one.what}`;
        const key = `${one.day}|${one.slot.any_time ? 'any' : one.slot.meal_name_id ?? one.slot.meal}|${one.recipe_id ?? labelKey(one.what)}`;
        const there = (await kept.listPlan(one.day, 1)).some((m) => m.day === one.day
          && (one.slot.any_time ? m.any_time : !m.any_time && (one.slot.meal_name_id !== null ? m.meal_name_id === one.slot.meal_name_id : m.meal_name_id === null && m.meal === one.slot.meal))
          && (one.recipe_id !== null ? m.recipe_id === one.recipe_id : m.recipe_id === null && labelKey(m.title ?? '') === labelKey(one.what)));
        if (there || taken.has(key)) { already.push(at); continue; }
        taken.add(key);
        const made = await kept.addPlan({
          day: one.day, ...(one.slot.meal ? { meal: one.slot.meal } : {}), meal_name_id: one.slot.meal_name_id, any_time: one.slot.any_time,
          recipe_id: one.recipe_id, title: one.title, servings: one.servings, note: one.note,
        });
        ids.push(String(made.id));
        said.push(`${at}${one.recipe_id !== null ? ' (recipe)' : ''}`);
      }
      const rest = already.length ? ` Already planned, left alone: ${already.join('; ')}.` : '';
      if (said.length === 0) return { text: `Those were already on the meal plan. Nothing was added.${rest}`, what: `Tried to add to the meal plan: ${already.join('; ')} (already there)` };
      return { text: `Added to the meal plan: ${said.join('; ')}.${rest}`, what: `Added to the meal plan: ${said.join('; ')}`, added: { kind: 'meal', ids } };
    },
  },
  {
    name: 'add_recipe', section: 'kitchen', add: true, title: 'Add a recipe', annotations: ADD,
    description: 'Save a new recipe. Only a title is needed. Give the ingredients one to a line, such as "2 cups flour" (a line starting with "# " is a heading, such as "# For the sauce"), and the steps in order. ' +
      'It can also give servings, prep and cook minutes, a short description, tags, and the web address it came from. A recipe already saved with the same title is left alone; find_recipes reads it. It cannot change a saved recipe.',
    inputSchema: object({
      title: { type: 'string', description: 'The name of the recipe' },
      ingredients: { type: 'array', items: { type: 'string' }, maxItems: 80, description: 'One ingredient a line, such as "2 cups flour"' },
      steps: { type: 'array', items: { type: 'string' }, maxItems: 60, description: 'The steps, in order, one to an entry' },
      servings: { type: 'number', description: 'How many it serves' },
      prep_minutes: { type: 'integer', minimum: 0, description: 'Minutes to get it ready' },
      cook_minutes: { type: 'integer', minimum: 0, description: 'Minutes to cook it' },
      description: { type: 'string', description: 'A line or two about it' },
      tags: { type: 'array', items: { type: 'string' }, maxItems: 10, description: 'Words to group it by, such as "dinner" or "freezer"' },
      source_url: { type: 'string', description: 'The web address it came from, starting with https://' },
    }, ['title']),
    async run({ db, clock, live }, args) {
      const title = text(args, 'title', 200, true)!;
      const list = (key: string, most: number, limit: number): string[] => {
        const got = args[key];
        if (got === undefined || got === null) return [];
        if (!Array.isArray(got) || got.some((x) => typeof x !== 'string')) throw new Problem(400, `"${key}" is a list of text. Nothing was added.`);
        if (got.length > most) throw new Problem(400, `Give at most ${most} in "${key}". Nothing was added.`);
        return (got as string[]).map((x) => clean(x, limit)).filter((x): x is string => x !== null);
      };
      const ingredients = list('ingredients', 80, 300).map((x) => x.replace(/\s+/g, ' '));
      const steps = list('steps', 60, 2000).map((x) => x.replace(/\s*\n\s*/g, ' '));
      const tags = list('tags', 10, 40);
      const servings = args.servings;
      if (servings !== undefined && servings !== null && (typeof servings !== 'number' || !(servings > 0 && servings <= 1000))) throw new Problem(400, '"servings" is a number above 0. Nothing was added.');
      const minutes = (key: string): number | null => {
        const got = args[key];
        if (got === undefined || got === null) return null;
        if (typeof got !== 'number' || !Number.isInteger(got) || got < 0 || got > 100_000) throw new Problem(400, `"${key}" is a whole number of minutes. Nothing was added.`);
        return got;
      };
      const prep = minutes('prep_minutes');
      const cook = minutes('cook_minutes');
      const source = text(args, 'source_url', 1000);
      if (source && !/^https?:\/\/[^\s/]+\.[^\s]*$/i.test(source)) throw new Problem(400, '"source_url" is a web address starting with https://. Nothing was added.');
      const kept = kitchen(db, live.owner, clock);
      const same = (await kept.listRecipes()).find((r) => labelKey(r.title) === labelKey(title));
      if (same) return { text: `A recipe called "${same.title}" is already saved. Nothing was added. find_recipes reads it.`, what: `Tried to add a recipe: ${title} (already there)` };
      const made = await kept.createRecipe({
        title, description: text(args, 'description', 1000), servings: typeof servings === 'number' ? servings : null, prep_minutes: prep, cook_minutes: cook,
        source_url: source, ingredients_text: ingredients.join('\n') || null, steps_text: steps.join('\n\n') || null, notes: marked(live.name), tags,
      });
      const counts = [ingredients.length ? `${ingredients.length} ingredient${ingredients.length === 1 ? '' : 's'}` : '', steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
      return { text: `Added the recipe ${made.title}${counts ? ` (${counts})` : ''}.`, what: `Added a recipe: ${made.title}`, added: { kind: 'recipe', ids: [String(made.id)] } };
    },
  },
  {
    name: 'check_off_groceries', section: 'kitchen', add: false, tidy: true, title: 'Check off grocery lines', annotations: ADD,
    description: 'Check lines off the grocery list, as if bought. Give each line as its id from get_grocery_list, or as its exact name. If a name fits more than one line, or is only part of a line\'s name, nothing is checked off and you are told which lines fit: ask the person which one, then use its id. It changes nothing in the pantry. A checked line can be unchecked with uncheck_groceries.',
    inputSchema: object({ items: groceryRefs('The lines to check off') }, ['items']),
    async run({ db, clock, live }, args) { return tick(db, clock, live, args, true); },
  },
  {
    name: 'uncheck_groceries', section: 'kitchen', add: false, tidy: true, title: 'Uncheck grocery lines', annotations: ADD,
    description: 'Put checked lines back on the grocery list as still to buy. Give each line as its id (get_grocery_list with include_checked shows checked lines) or its exact name. A name that fits more than one line, or is only part of a name, changes nothing and you are told which lines fit.',
    inputSchema: object({ items: groceryRefs('The checked lines to put back') }, ['items']),
    async run({ db, clock, live }, args) { return tick(db, clock, live, args, false); },
  },
  {
    name: 'remove_groceries', section: 'kitchen', add: false, tidy: true, remove: true, title: 'Remove grocery lines', annotations: REMOVE,
    description: 'Removes grocery lines from the list. They go to the person\'s trash, where the person can bring them back for 30 days. Only ids from get_grocery_list are accepted, never names. To cross off something that was bought, use check_off_groceries instead.',
    inputSchema: object({ ids: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 40, description: 'The ids of the lines to remove' } }, ['ids']),
    async run({ db, clock, live }, args) {
      const given = args.ids;
      if (!Array.isArray(given) || given.length === 0 || given.some((x) => typeof x !== 'number' || !Number.isInteger(x))) throw new Problem(400, '"ids" is a list of line ids from get_grocery_list');
      if (given.length > 40) throw new Problem(400, 'Remove at most 40 lines at a time');
      const kept = kitchen(db, live.owner, clock);
      const lines = await kept.listGrocery();
      const ids = [...new Set(given as number[])];
      const missing = ids.filter((id) => !lines.some((g) => g.id === id));
      if (missing.length) return { text: `No grocery line has the id ${joined(missing.map(String))}. Nothing was removed. Read get_grocery_list for the ids.`, what: 'Tried to remove grocery lines (none removed: an id was not found)' };
      const names = ids.map((id) => lines.find((g) => g.id === id)!.label);
      for (const id of ids) {
        const label = lines.find((g) => g.id === id)!.label;
        await deleting(db, { person: live.owner, area: 'Groceries', table: 'grocery', ids: [id], label, now: clock() }, () => kept.deleteGrocery(id));
      }
      return { text: `Removed from the grocery list: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed from the grocery list (to the trash): ${joined(names)}`, removed: { area: 'Groceries', count: names.length } };
    },
  },
  {
    name: 'remove_from_pantry', section: 'kitchen', add: true, trash: true, title: 'Remove pantry items to the trash', annotations: REMOVE,
    description: 'Takes items out of the pantry, such as food that was thrown out or eaten up. Each item, with all its batches, goes to the person\'s trash, where the person can bring it back for 30 days. Give each item as its id from get_pantry, or its exact name. A name that is only part of an item\'s name, or fits more than one item, removes nothing: you are told which items fit, so ask the person which one, then use its id. To lower an amount and keep the item, use change_pantry, if it is allowed.',
    inputSchema: object({ items: pantryRefs }, ['items']),
    async run({ db, clock, live }, args) {
      const given = args.items;
      if (!Array.isArray(given) || given.length === 0 || given.some((x) => !(typeof x === 'string' || (typeof x === 'number' && Number.isInteger(x))))) throw new Problem(400, '"items" is a list of pantry item ids or names from get_pantry');
      if (given.length > 40) throw new Problem(400, 'Remove at most 40 items at a time');
      const kept = kitchen(db, live.owner, clock);
      const items = (await kept.listPantry()).items;
      const chosen = new Map<number, string>();
      const unknown: string[] = [];
      const asks: string[] = [];
      for (const one of given as (string | number)[]) {
        if (typeof one === 'number') {
          const item = items.find((p) => p.id === one);
          if (item) chosen.set(item.id, item.name); else unknown.push(`id ${one}`);
          continue;
        }
        const key = labelKey(clean(one, 200) ?? '');
        if (!key) { unknown.push('an empty name'); continue; }
        // Only the exact name removes. A partial name never does, even when it fits one item ("milk" is not
        // "Milk chocolate"): the item is named back, to be removed by its id once the person says so.
        const exact = items.filter((p) => labelKey(p.name) === key);
        const found = exact.length ? exact : items.filter((p) => labelKey(p.name).includes(key));
        const list = () => joined(found.slice(0, 8).map((p) => `${p.id} ${p.name}${p.place ? ` (${p.place})` : ''}`));
        if (exact.length === 1) chosen.set(found[0]!.id, found[0]!.name);
        else if (found.length === 0) unknown.push(`"${one}"`);
        else if (exact.length) asks.push(`"${one}" fits ${found.length} items: ${list()}`);
        else asks.push(`"${one}" is not the exact name of any item. It is part of ${found.length === 1 ? 'the name of' : 'these'}: ${list()}`);
      }
      // Nothing is removed until every item is known, so a retry cannot remove twice.
      if (asks.length) return { text: `Which one? Nothing was removed. ${asks.join('. ')}. Ask the person which item, then use its id.`, what: 'Tried to remove pantry items (asked which one)' };
      if (unknown.length) return { text: `Not in the pantry: ${joined(unknown)}. Nothing was removed. Read get_pantry for the names and ids.`, what: 'Tried to remove pantry items (none removed: one was not found)' };
      for (const [id, name] of chosen) {
        await deleting(db, { person: live.owner, area: 'Pantry', table: 'pantry', ids: [id], label: name, now: clock() }, () => kept.deletePantry(id));
      }
      const names = [...chosen.values()];
      return { text: `Removed from the pantry: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed from the pantry (to the trash): ${joined(names)}`, removed: { area: 'Pantry', count: names.length } };
    },
  },
  {
    name: 'change_pantry', section: 'kitchen', add: false, change: true, title: 'Change a pantry amount', annotations: ADD,
    description: 'Set how much of one thing in the pantry there is, or mark it used up (the item stays, at 0). Only the amount changes. It cannot make a new item (use add_to_pantry) and cannot remove one.',
    inputSchema: object({
      name: { type: 'string', description: 'What it is, as it is named in the pantry' },
      amount: { type: 'number', description: 'How much there is now, 0 or more' },
      unit: { type: 'string', description: 'Its unit, if the amount is in a new one' },
      used_up: { type: 'boolean', description: 'True when it is all gone. The item stays in the pantry at 0.' },
    }, ['name']),
    async run({ db, clock, live }, args) {
      const name = text(args, 'name', 120, true)!;
      const amount = args.amount;
      if (args.used_up !== undefined && typeof args.used_up !== 'boolean') throw new Problem(400, '"used_up" is true or false');
      if (amount !== undefined && amount !== null && (typeof amount !== 'number' || !(amount >= 0 && amount < 1e7))) throw new Problem(400, '"amount" is a number, 0 or more');
      const used = args.used_up === true;
      if (!used && typeof amount !== 'number') throw new Problem(400, 'Give an "amount", or say it is "used_up"');
      const item = await kitchen(db, live.owner, clock).setPantryAmount({ name, quantity: used ? 0 : (amount as number), unit: text(args, 'unit', 30) });
      if (!item) throw new Problem(400, `${name} is not in the pantry. Nothing was changed.`);
      const now = item.quantity === 0 ? 'used up (kept in the pantry at 0)' : `now ${item.amount}`;
      return { text: `Changed ${item.name} in the pantry: ${now}.`, what: `Changed a pantry amount: ${item.name}, ${now}` };
    },
  },

  // ---------- adds, changes and removals across the rest of Life Is ----------
  // A change needs "It may change things"; a removal needs "It may remove things", and goes to the person's trash
  // for 30 days. Each removal also leaves a line for the person in charge (see removedLine). The descriptions tell the
  // AI app to remove only what the person asked to remove, and the destructive hint makes it ask first.
  {
    name: 'change_event', section: 'calendar', add: false, edit: true, title: 'Change a calendar event or reminder', annotations: ADD,
    description: 'Change one event or reminder on the calendar, found by its id from get_calendar. Only what is sent changes: title, day (like 2046-03-05), end_day, time (like 18:30). Send null for end_day or time to clear it (no time: all day). ' +
      '"add_note" puts words under the note that is already there; nothing in the note is replaced or read back.',
    inputSchema: object({
      id: { type: 'integer', description: 'The event id from get_calendar' }, title: { type: 'string' }, day: { type: 'string', description: 'The day, like 2046-03-05' },
      end_day: { type: ['string', 'null'], description: 'The last day, or null for one day' }, time: { type: ['string', 'null'], description: 'When it starts, like 18:30, or null for all day' },
      add_note: { type: 'string', description: "Words to add to the event's note, in the person's words" },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_calendar');
      const cal = calendar(db, live.owner, clock);
      const before = await ownEvent(db, live, id);
      const change = {
        title: args.title === undefined ? before.title : text(args, 'title', 200, true)!,
        day: args.day === undefined ? before.day : text(args, 'day', 10, true)!,
        end_day: args.end_day === undefined ? before.end_day : text(args, 'end_day', 10),
        time: args.time === undefined ? before.time : text(args, 'time', 5),
      };
      const more = eventNote(args, 'add_note');
      if (args.title === undefined && args.day === undefined && args.end_day === undefined && args.time === undefined && more === null) throw new Problem(400, 'Say what to change: title, day, end_day, time or add_note');
      dayNumber(change.day);
      // The note is never read out. New words go under what is there, and a note with no room left is refused, not cut.
      const note = more === null ? before.note : [before.note, more].filter(Boolean).join('\n');
      if (more !== null && note!.length > EVENT_NOTE) throw new Problem(409, "This event's note has no room for that. The person can change the note in Life Is. Nothing was changed.");
      const after = await cal.updateEvent(id, { ...change, note, yearly: before.yearly, travel_minutes: before.travel_minutes });
      const when = `${after.day}${after.time ? ` at ${after.time}` : ''}`;
      return { text: `Changed ${before.title}: now ${after.title}, ${when}.${more !== null ? ' The words were added to its note.' : ''}`, what: `Changed a calendar event: ${after.title}, ${when}${more !== null ? ' (added to its note)' : ''}` };
    },
  },
  {
    name: 'remove_events', section: 'calendar', add: false, remove: true, title: 'Remove calendar events or reminders', annotations: REMOVE,
    description: 'Removes events or reminders from the calendar, by their ids from get_calendar. Use it only when the person asked to remove these. They go to the person\'s trash, where the person can bring them back for 30 days.',
    inputSchema: object({ ids: idList('The event ids from get_calendar') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'get_calendar');
      const found = [];
      for (const id of ids) found.push(await ownEvent(db, live, id));
      const cal = calendar(db, live.owner, clock);
      for (const e of found) await deleting(db, { person: live.owner, area: 'Calendar', table: 'events', ids: [e.id], label: e.title, now: clock() }, () => cal.deleteEvent(e.id));
      const names = found.map((e) => `${e.title} (${e.day})`);
      return { text: `Removed from the calendar: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed from the calendar (to the trash): ${joined(names)}`, removed: { area: 'Calendar', count: found.length } };
    },
  },
  {
    name: 'change_meal', section: 'kitchen', add: false, edit: true, title: 'Change a planned meal', annotations: ADD,
    description: 'Change one meal on the meal plan, found by its id from get_meals: its day, which meal (breakfast, lunch, dinner, snack or "any time"), what it is (title, for a meal that is not a saved recipe), servings, or note. Only what is sent changes.',
    inputSchema: object({
      id: { type: 'integer', description: 'The meal id from get_meals' }, day: { type: 'string', description: 'The day, like 2046-03-05' },
      meal: { type: 'string', description: 'breakfast, lunch, dinner, snack or "any time"' }, title: { type: 'string', description: 'What the meal is, for a meal that is not a saved recipe' },
      servings: { type: ['number', 'null'] }, note: { type: ['string', 'null'] },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_meals');
      const kept = kitchen(db, live.owner, clock);
      const change: Parameters<ReturnType<typeof kitchen>['updatePlan']>[1] = {};
      if (args.day !== undefined) { change.day = text(args, 'day', 10, true)!; try { dayNumber(change.day); } catch { throw new Problem(400, '"day" is a day, like 2046-03-05'); } }
      if (args.meal !== undefined) {
        const key = labelKey(text(args, 'meal', 20, true)!);
        if (key === 'any time' || key === 'anytime') change.any_time = true;
        else if (['breakfast', 'lunch', 'dinner', 'snack'].includes(key)) change.meal = key;
        else throw new Problem(400, '"meal" is breakfast, lunch, dinner, snack or "any time"');
      }
      if (args.title !== undefined) change.title = text(args, 'title', 200, true);
      if (args.servings !== undefined) {
        if (args.servings !== null && (typeof args.servings !== 'number' || !(args.servings > 0 && args.servings <= 1000))) throw new Problem(400, '"servings" is a number above 0');
        change.servings = args.servings as number | null;
      }
      if (args.note !== undefined) change.note = text(args, 'note', 200);
      if (Object.keys(change).length === 0) throw new Problem(400, 'Say what to change: day, meal, title, servings or note');
      const after = await kept.updatePlan(id, change);
      const what = after.recipe_title ?? after.title ?? 'A meal';
      return { text: `Changed the meal: ${what}, ${after.day} ${after.any_time ? 'any time' : after.meal_name ?? after.meal}.`, what: `Changed a planned meal: ${what}, ${after.day}` };
    },
  },
  {
    name: 'remove_meals', section: 'kitchen', add: false, remove: true, title: 'Remove planned meals', annotations: REMOVE,
    description: 'Takes meals off the meal plan, by their ids from get_meals. Use it only when the person asked to remove these. They go to the person\'s trash, where the person can bring them back for 30 days. The recipes stay.',
    inputSchema: object({ ids: idList('The meal ids from get_meals') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'get_meals');
      const kept = kitchen(db, live.owner, clock);
      const rows = await db.all<{ id: number; day: string; what: string }>(
        `SELECT m.id, m.day, COALESCE(m.title, r.title, 'A meal') AS what FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id
         WHERE m.id IN (${ids.map(() => '?').join(',')}) AND ${within('m.owner_id', await reachOf(db, live.owner))}`, ids);
      const missing = ids.filter((id) => !rows.some((r) => r.id === id));
      if (missing.length) throw new Problem(404, `No planned meal has the id ${joined(missing.map(String))}. Nothing was removed. Read get_meals for the ids.`);
      for (const r of rows) await deleting(db, { person: live.owner, area: 'Meal plan', table: 'meal_plan', ids: [r.id], label: `${r.what} on ${r.day}`, now: clock() }, () => kept.deletePlan(r.id));
      const names = rows.map((r) => `${r.what} (${r.day})`);
      return { text: `Removed from the meal plan: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed from the meal plan (to the trash): ${joined(names)}`, removed: { area: 'Meal plan', count: rows.length } };
    },
  },
  {
    name: 'change_recipe', section: 'kitchen', add: false, edit: true, title: 'Change a recipe', annotations: ADD,
    description: 'Change one saved recipe, found by its id from find_recipes. Only what is sent changes. "ingredients" and "steps" each replace the whole list, so send every line, changed or not.',
    inputSchema: object({
      id: { type: 'integer', description: 'The recipe id from find_recipes' }, title: { type: 'string' }, description: { type: ['string', 'null'] },
      servings: { type: ['number', 'null'] }, ingredients: { type: 'array', items: { type: 'string' }, maxItems: 80, description: 'Every ingredient, one a line' },
      steps: { type: 'array', items: { type: 'string' }, maxItems: 60, description: 'Every step, in order' }, notes: { type: ['string', 'null'] },
      tags: { type: 'array', items: { type: 'string' }, maxItems: 12 },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'find_recipes');
      const kept = kitchen(db, live.owner, clock);
      await ownRecipe(kept, id);
      const before = await kept.getRecipe(id);
      const lines = (key: string, most: number) => {
        const given = args[key];
        if (given === undefined) return undefined;
        if (!Array.isArray(given) || given.some((x) => typeof x !== 'string')) throw new Problem(400, `"${key}" is a list of lines`);
        return (given as string[]).slice(0, most).map((x) => clean(x, 400)).filter(Boolean).join('\n');
      };
      const ingredients = lines('ingredients', 80);
      const steps = lines('steps', 60);
      const tags = args.tags === undefined ? undefined : (Array.isArray(args.tags) ? (args.tags as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => clean(x, 40)).filter((x): x is string => Boolean(x)) : null);
      if (tags === null) throw new Problem(400, '"tags" is a list of words');
      if (args.servings !== undefined && args.servings !== null && (typeof args.servings !== 'number' || !(args.servings > 0 && args.servings <= 1000))) throw new Problem(400, '"servings" is a number above 0');
      const changed = ['title', 'description', 'servings', 'ingredients', 'steps', 'notes', 'tags'].filter((k) => args[k] !== undefined);
      if (changed.length === 0) throw new Problem(400, 'Say what to change: title, description, servings, ingredients, steps, notes or tags');
      const after = await kept.updateRecipe(id, {
        title: args.title === undefined ? before.title : text(args, 'title', 200, true)!,
        description: args.description === undefined ? before.description : text(args, 'description', 2000),
        servings: args.servings === undefined ? before.servings : (args.servings as number | null),
        prep_minutes: before.prep_minutes, cook_minutes: before.cook_minutes, source_url: before.source_url,
        ingredients_text: ingredients ?? before.ingredients_text, steps_text: steps ?? before.steps_text,
        notes: args.notes === undefined ? before.notes : text(args, 'notes', 4000), tags: tags ?? before.tags,
      });
      return { text: `Changed the recipe ${after.title} (${changed.join(', ')}).`, what: `Changed a recipe: ${after.title} (${changed.join(', ')})` };
    },
  },
  {
    name: 'remove_recipe', section: 'kitchen', add: false, remove: true, title: 'Remove a recipe', annotations: REMOVE,
    description: 'Removes one saved recipe, by its id from find_recipes. Use it only when the person asked to remove this recipe. It goes to the person\'s trash, with anything that goes with it (such as meals planned from it), where the person can bring it back for 30 days.',
    inputSchema: object({ id: { type: 'integer', description: 'The recipe id from find_recipes' } }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'find_recipes');
      const kept = kitchen(db, live.owner, clock);
      const recipe = await ownRecipe(kept, id);
      await deleting(db, { person: live.owner, area: 'Recipes', table: 'recipes', ids: [id], label: recipe.title, now: clock() }, () => kept.deleteRecipe(id));
      if (await db.get('SELECT id FROM recipes WHERE id = ?', [id])) throw new Problem(403, `${recipe.title} belongs to someone else in the household, so only they can remove it.`);
      return { text: `Removed the recipe ${recipe.title}. ${TRASH_NOTE}`, what: `Removed a recipe (to the trash): ${recipe.title}`, removed: { area: 'Recipes', count: 1 } };
    },
  },
  {
    name: 'add_place', section: 'things', add: true, title: 'Add a place', annotations: ADD,
    description: 'Add a place to keep things in: a room, or a spot inside one, written the way find_things writes places, such as "Bedroom" or "Bedroom › Desk". A room that is not there yet is made too. ' +
      'A place that is already there, in any capitals, is used and not made twice, so look at "places" in find_things first. Renaming, moving and removing a place are done in the app.',
    inputSchema: object({ place: { type: 'string', description: 'The whole place, such as "Bedroom › Desk". A plain > works in place of ›' } }, ['place']),
    async run({ db, clock, live }, args) {
      const names = text(args, 'place', 900, true)!.split(/›|>/).map((part) => part.trim().replace(/\s+/g, ' '));
      if (names.some((part) => !part)) throw new Problem(400, 'Write the place with a name in each part, such as "Bedroom › Desk". Nothing was added.');
      const long = names.find((part) => part.length > PLACE_NAME);
      if (long) throw new Problem(400, `A place name is ${PLACE_NAME} characters at most, and "${long.slice(0, 30)}..." is longer. Nothing was added.`);
      // The note says who added it, as on a thing. A part that is already there is left as it is.
      const { path, made } = await inventory(db, live.owner, clock).addPlacePath(names, marked(live.name));
      if (made.length === 0) {
        // A name alone can be a spot inside a room ("Desk" for "Office › Desk"): say how to add one more somewhere else.
        const more = names.length === 1 && labelKey(path) !== labelKey(names[0]!) ? ' To add one more with that name somewhere else, give the whole place.' : '';
        return { text: `${path} is already one of the places. Nothing was added.${more}`, what: `Tried to add a place: ${path} (already there)` };
      }
      return { text: `Added ${made.length === 1 ? 'the place' : 'the places'} ${joined(made)}.`, what: `Added a place: ${path}` };
    },
  },
  {
    name: 'add_thing', section: 'things', add: true, title: 'Add a thing you own', annotations: ADD,
    description: 'Add one thing the person keeps. "kind" is one of their kinds of things (find_things shows them); "place" is where it is kept, as find_things writes it (such as "Garage › Shelf 2"). A place that is not there yet is refused: make it with add_place first. Amount and unit are optional.',
    inputSchema: object({
      name: { type: 'string' }, kind: { type: 'string', description: 'One of their kinds, such as "Tools" or "Fabric"' },
      amount: { type: 'number', description: 'How many or how much' }, unit: { type: 'string' }, place: { type: 'string', description: 'Where it is kept' }, note: { type: 'string' },
    }, ['name', 'kind']),
    async run({ db, clock, live }, args) {
      const name = text(args, 'name', 200, true)!;
      const stuff = inventory(db, live.owner, clock);
      const wanted = labelKey(text(args, 'kind', 80, true)!);
      const kinds = (await stuff.listKinds()).filter((k) => k.guard === null);
      const kind = kinds.find((k) => labelKey(k.name) === wanted);
      if (!kind) throw new Problem(400, `There is no kind called "${args.kind}". Kinds: ${joined(kinds.map((k) => k.name))}.`);
      const amount = numberOf(args, 'amount');
      const place_id = await placeOf(db, live, text(args, 'place', 200));
      const note = text(args, 'note', 400);
      const made = await stuff.createItem({ kind_id: kind.id, name, quantity: amount, unit: text(args, 'unit', 30), place_id, note: [note, marked(live.name)].filter(Boolean).join('. ') });
      return { text: `Added ${made.name} to ${kind.name}${made.place ? `, kept in ${made.place}` : ''}. Its id is ${made.id}.`, what: `Added a thing: ${made.name}` };
    },
  },
  {
    name: 'change_thing', section: 'things', add: false, edit: true, title: 'Change a thing you own', annotations: ADD,
    description: 'Change one thing, found by its id from find_things: its name, amount, unit, where it is kept, or note. Only what is sent changes. Send null for amount, place or note to clear it.',
    inputSchema: object({
      id: { type: 'integer', description: 'The thing id from find_things' }, name: { type: 'string' }, amount: { type: ['number', 'null'] }, unit: { type: ['string', 'null'] },
      place: { type: ['string', 'null'], description: 'Where it is kept, as find_things writes it' }, note: { type: ['string', 'null'] },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'find_things');
      const stuff = inventory(db, live.owner, clock);
      const before = await ownThing(db, live, stuff, id);
      const changed = ['name', 'amount', 'unit', 'place', 'note'].filter((k) => args[k] !== undefined);
      if (changed.length === 0) throw new Problem(400, 'Say what to change: name, amount, unit, place or note');
      const after = await stuff.updateItem(id, {
        name: args.name === undefined ? before.name : text(args, 'name', 200, true)!,
        quantity: args.amount === undefined ? before.quantity : numberOf(args, 'amount'),
        unit: args.unit === undefined ? before.unit : text(args, 'unit', 30),
        place_id: args.place === undefined ? before.place_id : await placeOf(db, live, text(args, 'place', 200)),
        low_at: before.low_at, note: args.note === undefined ? before.note : text(args, 'note', 400),
      });
      return { text: `Changed ${after.name} (${changed.join(', ')}).`, what: `Changed a thing: ${after.name} (${changed.join(', ')})` };
    },
  },
  {
    name: 'remove_things', section: 'things', add: false, remove: true, title: 'Remove things you own', annotations: REMOVE,
    description: 'Removes things from the person\'s list of things, by their ids from find_things. Use it only when the person asked to remove these. They go to the person\'s trash, where the person can bring them back for 30 days.',
    inputSchema: object({ ids: idList('The thing ids from find_things') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'find_things');
      const stuff = inventory(db, live.owner, clock);
      const found = [];
      for (const id of ids) found.push(await ownThing(db, live, stuff, id));
      for (const t of found) await deleting(db, { person: live.owner, area: 'Things', table: 'items', ids: [t.id], label: t.name, now: clock() }, () => stuff.deleteItem(t.id));
      const names = found.map((t) => t.name);
      return { text: `Removed from your things: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed things (to the trash): ${joined(names)}`, removed: { area: 'Things', count: found.length } };
    },
  },
  {
    name: 'make_stickers', section: 'things', add: true, file: true, title: 'Make label stickers for things', annotations: ADD,
    description: 'Make a print-ready PDF of label stickers for things the person owns, each with its name and a QR code (with a heart in the middle) that opens that thing in their Life Is. Give the thing ids from find_things. ' +
      'Sizes: "large" is 3.5 by 2 inches (ten to a Letter page, the default), "small" is 2 by 1 inch (thirty to a page), "tiny" is 1 by 1 inch with a code about 0.7 inch wide (seventy to a page; only a short name fits). ' +
      '"orientation" is "wide" (the default) or "tall" (the code under the name); tiny is square. "theme" picks the colors from one of the app\'s themes: ' + STICKER_LOOKS.map((l) => l.id).join(', ') + ' (classic is the Life Is look, the default). ' +
      '"show" says what is on each sticker; all three are on by default. The answer is a link to the PDF, which works for one hour: give the person the link. Each thing keeps its sticker code, so asking again makes the same sticker. Only make stickers the person asked for.',
    inputSchema: object({
      ids: idList('The thing ids from find_things'), size: { type: 'string', enum: ['large', 'small', 'tiny'], description: 'large (3.5 x 2 in), small (2 x 1 in) or tiny (1 x 1 in)' },
      orientation: { type: 'string', enum: ['wide', 'tall'], description: 'wide or tall' }, theme: { type: 'string', enum: STICKER_LOOKS.map((l) => l.id), description: 'Colors from one of the app\'s themes' },
      show: { type: 'object', properties: { name: { type: 'boolean' }, place: { type: 'boolean', description: 'Where it is kept' }, asset: { type: 'boolean', description: 'The asset number' } }, additionalProperties: false },
    }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'find_things');
      const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
        const v = args[key];
        if (v === undefined || v === null) return fallback;
        if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw new Problem(400, `${key} is one of: ${allowed.join(', ')}`);
        return v as T;
      };
      const size = pick('size', ['large', 'small', 'tiny'] as const, 'large');
      const orientation = pick('orientation', ['wide', 'tall'] as const, 'wide');
      const theme = pick('theme', STICKER_LOOKS.map((l) => l.id), 'classic');
      const shown = args.show === undefined ? {} : args.show;
      if (typeof shown !== 'object' || shown === null || Array.isArray(shown) || Object.values(shown).some((x) => typeof x !== 'boolean')) throw new Problem(400, 'show is name, place and asset, each true or false');
      const show = { name: true, place: true, asset: true, ...(shown as Record<string, boolean>) };
      const stuff = inventory(db, live.owner, clock);
      for (const id of ids) await ownThing(db, live, stuff, id);
      const made = await stuff.thingStickers(ids);
      const names = made.map((m) => m.name);
      return { text: `Stickers ready for ${joined(names)}.`, what: `Made stickers for ${joined(names)}`,
        stickers: { size, orientation, theme, show, items: made.map((m) => ({ name: m.name, place: m.place, asset_no: m.asset_no || null, code: m.code })) } };
    },
  },
  {
    name: 'add_project', section: 'projects', add: true, title: 'Add a project', annotations: ADD,
    description: 'Start a new project: a repair, something to make, or any job with steps. Give its "steps" in order, what it "uses" (tools, parts and supplies) and what it should cost in "costs", all in this one call. ' +
      'Before a repair, look with find_things, if it is allowed, for what the person already owns, and link each with its thing_id. Name only what they still have to get, and give a cost only for that. ' +
      'If one part is wrong, nothing is added. Status is idea, planned or active (planned if left out). "wanted_by" is a day, like 2046-03-05.',
    inputSchema: object({
      name: { type: 'string', description: 'What it is, such as "Fix the leaky faucet"' },
      activity: { type: 'string', description: 'What kind of project, such as Car repair, Home repair, Sewing or Woodworking. Use the word their other projects use, if one fits' },
      status: { type: 'string', enum: ['idea', 'planned', 'active'] }, wanted_by: { type: 'string' },
      notes: { type: 'string', description: 'The make, model and year, links to guides, and where a size or amount came from' }, ...PART_LISTS,
    }, ['name']),
    async run(ctx, args) {
      const { db, clock, live } = ctx;
      const name = text(args, 'name', 200, true)!;
      const status = text(args, 'status', 20) ?? 'planned';
      if (!['idea', 'planned', 'active'].includes(status)) throw new Problem(400, '"status" is idea, planned or active');
      const notes = notesOf(args);
      const parts = await partsOf(ctx, args);
      const made = await projects(db, live.owner, clock).createProject({ name, activity: text(args, 'activity', 60), status, due_on: text(args, 'wanted_by', 10), notes: [notes, marked(live.name)].filter(Boolean).join('\n') }, parts);
      const counts = countsOf(parts);
      return { text: `Added the project ${made.name}${counts ? ` (${counts})` : ''}. Its id is ${made.id}.`, what: `Added a project: ${made.name}${counts ? ` (${counts})` : ''}` };
    },
  },
  {
    name: 'add_to_project', section: 'projects', add: true, title: 'Add to a project', annotations: ADD,
    description: 'Put more "steps", "uses" (tools, parts and supplies) or "costs" on a project that is already there, by its id from get_projects. New steps go at the end. Read get_project first, so nothing is put on twice. ' +
      'Link what the person owns with its thing_id from find_things; name only what they still have to get. "note" puts words under the notes that are already there, with the day; nothing in the notes is replaced. If one part is wrong, nothing is added.',
    inputSchema: object({ id: { type: 'integer', description: 'The project id from get_projects' }, ...PART_LISTS, note: { type: 'string', description: "Words to add to the project's notes: what was done, what was learned, a part number" } }, ['id']),
    async run(ctx, args) {
      const { db, clock, live } = ctx;
      const id = idOf(args, 'id', 'get_projects');
      const making = projects(db, live.owner, clock);
      const before = await ownProject(making, id);
      const parts = await partsOf(ctx, args, marked(live.name));
      const more = text(args, 'note', LONG);
      const counts = [countsOf(parts), more !== null ? 'a note' : ''].filter(Boolean).join(', ');
      if (!counts) throw new Problem(400, 'Say what to add: steps, uses, costs or a note');
      if (before.steps.length + parts.steps.length > MAX_STEPS) throw new Problem(400, `A project holds ${MAX_STEPS} steps at most. Nothing was added.`);
      const twice = parts.lines.find((l) => l.item_id != null && before.lines.some((b) => b.item_id === l.item_id && !b.used_on));
      if (twice) throw new Problem(409, `The thing with the id ${twice.item_id} is already on this project. Change it with change_project_use, if it is allowed. Nothing was added.`);
      // The new words go under the notes that are there, with the day and who added them. Notes with no room left are refused, not cut.
      const notes = more === null ? null : [before.notes, `${ctx.today}: ${more} (${marked(live.name)})`].filter(Boolean).join('\n\n');
      if (notes !== null && notes.length > PROJECT_NOTES) throw new Problem(409, "This project's notes have no room for that. The person can tidy them in Life Is. Nothing was added.");
      if (countsOf(parts)) await making.addParts(id, parts);
      if (notes !== null) await making.updateProject(id, { name: before.name, status: before.status, activity: before.activity, due_on: before.due_on, notes });
      return { text: `Added to the project ${before.name} (${counts}). get_project shows it all, with the ids.`, what: `Added to a project: ${before.name} (${counts})` };
    },
  },
  {
    name: 'change_project', section: 'projects', add: false, edit: true, title: 'Change a project, or mark it done', annotations: ADD,
    description: 'Change one project, found by its id from get_projects: name, status (idea, planned, active, paused, done or dropped; done marks it finished), what kind of making it is, when it is wanted by, or its notes. Only what is sent changes. "notes" replaces all of them, so read get_project first and send back what should stay. Its steps, uses and costs have their own tools.',
    inputSchema: object({
      id: { type: 'integer', description: 'The project id from get_projects' }, name: { type: 'string' }, status: { type: 'string', enum: ['idea', 'planned', 'active', 'paused', 'done', 'dropped'] },
      activity: { type: ['string', 'null'] }, wanted_by: { type: ['string', 'null'] }, notes: { type: ['string', 'null'] },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_projects');
      const making = projects(db, live.owner, clock);
      const before = await ownProject(making, id);
      const changed = ['name', 'status', 'activity', 'wanted_by', 'notes'].filter((k) => args[k] !== undefined);
      if (changed.length === 0) throw new Problem(400, 'Say what to change: name, status, activity, wanted_by or notes');
      if (args.notes !== undefined && (before.notes?.length ?? 0) > NOTES_LIMIT) throw new Problem(409, 'These notes are too long to change from here without losing part of them. The person can change them in Life Is.');
      const after = await making.updateProject(id, {
        name: args.name === undefined ? before.name : text(args, 'name', 200, true)!,
        status: args.status === undefined ? before.status : text(args, 'status', 20, true),
        activity: args.activity === undefined ? before.activity : text(args, 'activity', 60),
        due_on: args.wanted_by === undefined ? before.due_on : text(args, 'wanted_by', 10),
        notes: args.notes === undefined ? before.notes : notesOf(args),
      });
      return { text: `Changed the project ${after.name}${args.status !== undefined ? `: it is now ${after.status}` : ''}.`, what: `Changed a project: ${after.name} (${changed.join(', ')})` };
    },
  },
  {
    name: 'change_project_step', section: 'projects', add: false, edit: true, title: 'Change or check off a project step', annotations: ADD,
    description: 'Change one step of a project, by its id from get_project: check it off (done: true) or put it back (done: false), change its words or its spec (null clears it), or move it to a place in the list, counted from 1. Check a step off only when the person says it is done.',
    inputSchema: object({
      id: { type: 'integer', description: 'The step id from get_project' }, text: { type: 'string', description: 'The new words' }, spec: { type: ['string', 'null'], description: 'A torque, an amount or a size, such as "25 ft-lb"' }, done: { type: 'boolean' },
      place: { type: 'integer', minimum: 1, description: 'Where in the list it goes: 1 is first' },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const { id } = await ownPart(db, live, 'project_steps', idOf(args, 'id', 'get_project'));
      if (args.done !== undefined && typeof args.done !== 'boolean') throw new Problem(400, '"done" is true or false');
      if (['text', 'spec', 'done', 'place'].every((k) => args[k] === undefined)) throw new Problem(400, 'Say what to change: text, spec, done or place');
      const words = args.text === undefined ? null : upTo(text(args, 'text', LONG, true)!, 'text', 300);
      const spec = args.spec === undefined ? undefined : upTo(text(args, 'spec', LONG) ?? '', 'spec', 120);
      const place = args.place === undefined ? null : whole(args, 'place', 1, 1, MAX_STEPS);
      const making = projects(db, live.owner, clock);
      if (words !== null || spec !== undefined) await making.renameStep(id, words ?? (await making.getProjectOfStep(id)).steps.find((x) => x.id === id)!.text, spec);
      if (place !== null) await making.placeStep(id, place);
      if (args.done !== undefined) await making.checkStep(id, args.done as boolean);
      const after = (await making.getProjectOfStep(id)).steps.find((x) => x.id === id)!;
      const verb = args.done === true ? 'Checked off' : args.done === false ? 'Unchecked' : 'Changed';
      return { text: `${verb} the step: ${after.text}.`, what: `${verb} a project step: ${after.text}` };
    },
  },
  {
    name: 'change_project_use', section: 'projects', add: false, edit: true, title: 'Change what a project uses', annotations: ADD,
    description: 'Change one thing a project uses, by its id from get_project: its amount, unit or note. Only what is sent changes; send null to clear one. Send thing_id, from find_things, to link it to a thing the person owns, such as a part they now have. ' +
      'An amount sets that much of the thing aside, so give one only for what gets used up, never for a tool. What was already used cannot be changed.',
    inputSchema: object({
      id: { type: 'integer', description: 'The use id from get_project' }, thing_id: { type: 'integer', description: 'The thing it is, from find_things' },
      amount: { type: ['number', 'null'] }, unit: { type: ['string', 'null'] }, note: { type: ['string', 'null'] },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const { id, project_id } = await ownPart(db, live, 'project_items', idOf(args, 'id', 'get_project'));
      if (['thing_id', 'amount', 'unit', 'note'].every((k) => args[k] === undefined)) throw new Problem(400, 'Say what to change: thing_id, amount, unit or note');
      const making = projects(db, live.owner, clock);
      const before = (await making.getProject(project_id)).lines.find((l) => l.id === id)!;
      const next = {
        quantity: args.amount === undefined ? before.quantity : amountOf(args), unit: args.unit === undefined ? before.unit : text(args, 'unit', 20),
        note: args.note === undefined ? before.note : text(args, 'note', 1000),
      };
      const after = args.thing_id === undefined ? await making.updateLine(id, next)
        : await making.linkLine(id, { ...next, item_id: (await linkable(db, live, idOf(args, 'thing_id', 'find_things'))).id });
      const line = after.lines.find((l) => l.id === id)!;
      return { text: `Changed what ${after.name} uses: ${[line.amount, line.label].filter(Boolean).join(' ')}.`, what: `Changed what a project uses: ${line.label}` };
    },
  },
  {
    name: 'change_project_cost', section: 'projects', add: false, edit: true, title: 'Change a project cost', annotations: ADD,
    description: 'Change one planned cost of a project, by its id from get_project: what it is for, its planned_cents (1299 is 12.99) or its note. Only what is sent changes; send null for planned_cents or note to clear it. ' +
      'It cannot mark a cost paid, and a paid cost cannot be changed here, because it is in their spending too. The person does that in Life Is.',
    inputSchema: object({
      id: { type: 'integer', description: 'The cost id from get_project' }, what: { type: 'string' }, planned_cents: { type: ['integer', 'null'], minimum: 0 }, note: { type: ['string', 'null'] },
    }, ['id']),
    async run({ db, clock, live }, args) {
      const { id } = await ownPart(db, live, 'project_costs', idOf(args, 'id', 'get_project'));
      if (['what', 'planned_cents', 'note'].every((k) => args[k] === undefined)) throw new Problem(400, 'Say what to change: what, planned_cents or note');
      const label = args.what === undefined ? null : text(args, 'what', 200, true)!;
      const after = await projects(db, live.owner, clock).updateCost(id, {
        ...(label !== null ? { label } : {}),
        ...(args.planned_cents !== undefined ? { planned_cents: args.planned_cents === null ? null : whole(args, 'planned_cents', 0, 0, MOST_CENTS) } : {}),
        ...(args.note !== undefined ? { note: text(args, 'note', 1000) } : {}),
      });
      const cost = after.costs.find((c) => c.id === id)!;
      return { text: `Changed the cost ${cost.label} on ${after.name}${cost.planned_cents !== null ? `: ${cost.planned_cents} cents planned` : ''}.`, what: `Changed a project cost: ${cost.label}` };
    },
  },
  {
    name: 'remove_from_project', section: 'projects', add: false, remove: true, title: 'Remove parts of a project', annotations: REMOVE,
    description: 'Takes steps, uses or costs off a project, by their ids from get_project. Use it only when the person asked to remove these. A thing taken off a project stays in their things. A paid cost cannot be removed here, because it is in their spending too. ' +
      'What is removed goes to the person\'s trash, where the person can bring it back for 30 days.',
    inputSchema: object({ step_ids: idList('The step ids from get_project'), use_ids: idList('The use ids from get_project'), cost_ids: idList('The cost ids from get_project') }),
    async run({ db, clock, live }, args) {
      const making = projects(db, live.owner, clock);
      const lists = [
        { key: 'step_ids', table: 'project_steps', take: (id: number) => making.removeStep(id) },
        { key: 'use_ids', table: 'project_items', take: (id: number) => making.removeLine(id) },
        { key: 'cost_ids', table: 'project_costs', take: (id: number) => making.removeCost(id) },
      ] as const;
      // Every id is checked before the first is removed, so a bad one removes nothing.
      const found: { table: PartTable; id: number; label: string; take: (id: number) => Promise<unknown> }[] = [];
      for (const { key, table, take } of lists) if (args[key] !== undefined) for (const id of idsOf(args, 'get_project', key)) found.push({ table, take, ...(await ownPart(db, live, table, id)) });
      if (found.length === 0) throw new Problem(400, 'Say what to remove: step_ids, use_ids or cost_ids');
      for (const f of found) await deleting(db, { person: live.owner, area: 'Projects', table: f.table, ids: [f.id], label: f.label, now: clock() }, () => f.take(f.id));
      const names = joined(found.map((f) => f.label));
      return { text: `Removed from the project: ${names}. ${TRASH_NOTE}`, what: `Removed from a project (to the trash): ${names}`, removed: { area: 'Projects', count: found.length } };
    },
  },
  {
    name: 'remove_project', section: 'projects', add: false, remove: true, title: 'Remove a project', annotations: REMOVE,
    description: 'Removes one project, by its id from get_projects, with what it uses, its costs and its sessions. Use it only when the person asked to remove it; to finish a project, use change_project with status done instead. It goes to the person\'s trash, where the person can bring it back for 30 days.',
    inputSchema: object({ id: { type: 'integer', description: 'The project id from get_projects' } }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_projects');
      const making = projects(db, live.owner, clock);
      const project = await ownProject(making, id);
      await deleting(db, { person: live.owner, area: 'Projects', table: 'projects', ids: [id], label: project.name, now: clock() }, () => making.deleteProject(id));
      return { text: `Removed the project ${project.name}. ${TRASH_NOTE}`, what: `Removed a project (to the trash): ${project.name}`, removed: { area: 'Projects', count: 1 } };
    },
  },
  {
    name: 'mark_list_title_done', section: 'lists', add: false, edit: true, title: 'Mark a list title watched, read or played', annotations: ADD,
    description: 'Mark a title on a list as watched, read, heard or played today (or on "day"), by the list id and title id from get_lists. It goes in the person\'s own log. On a shared list or To watch it comes off the list; on a private list of their own it stays.',
    inputSchema: object({ list_id: { type: 'integer' }, title_id: { type: 'integer' }, day: { type: 'string', description: 'The day, like 2046-03-05. Left out: today' } }, ['list_id', 'title_id']),
    async run({ db, clock, live, today }, args) {
      const listId = idOf(args, 'list_id', 'get_lists');
      const mediaId = idOf(args, 'title_id', 'get_lists');
      const day = text(args, 'day', 10) ?? today;
      try { dayNumber(day); } catch { throw new Problem(400, '"day" is a day, like 2046-03-05'); }
      const lists = mediaLists(db, live.owner, clock, await asKid(db, live.owner));
      const entry = (await lists.get(listId)).entries.find((e) => e.media_id === mediaId);
      if (!entry) throw new Problem(404, 'That title is not on that list. Read get_lists for the ids.');
      await lists.watched(listId, mediaId, day);
      return { text: `Marked ${entry.title} done on ${day}.`, what: `Marked a list title done: ${entry.title}` };
    },
  },
  {
    name: 'remove_from_list', section: 'lists', add: false, remove: true, title: 'Take a title off a list', annotations: REMOVE,
    description: 'Takes a title off a list, by the list id and title id from get_lists. Use it only when the person asked. The title stays in their collection if it is there; a title kept only for this list goes to the person\'s trash for 30 days.',
    inputSchema: object({ list_id: { type: 'integer' }, title_id: { type: 'integer' } }, ['list_id', 'title_id']),
    async run({ db, clock, live }, args) {
      const listId = idOf(args, 'list_id', 'get_lists');
      const mediaId = idOf(args, 'title_id', 'get_lists');
      const lists = mediaLists(db, live.owner, clock, await asKid(db, live.owner));
      const list = await lists.get(listId);
      const entry = list.entries.find((e) => e.media_id === mediaId);
      if (!entry) throw new Problem(404, 'That title is not on that list. Read get_lists for the ids.');
      await deleting(db, { person: live.owner, area: 'Media', table: 'media', ids: [mediaId], label: entry.title, now: clock() }, () => lists.take(listId, mediaId));
      return { text: `Took ${entry.title} off ${list.name}.`, what: `Took a title off ${list.name}: ${entry.title}`, removed: { area: 'Lists', count: 1 } };
    },
  },
  {
    name: 'add_jotting', section: 'jottings', add: true, title: 'Add a jotting', annotations: ADD,
    description: "Write down one of the person's own jottings: a stray thought, in their words.",
    inputSchema: object({ text: { type: 'string' } }, ['text']),
    async run({ db, clock, live }, args) {
      const made = await jottings(db, live.owner, clock).add(text(args, 'text', 1000, true)!);
      return { text: `Jotted down: ${made.text}. Its id is ${made.id}.`, what: 'Added a jotting' };
    },
  },
  {
    name: 'change_jotting', section: 'jottings', add: false, edit: true, title: 'Change or check off a jotting', annotations: ADD,
    description: 'Change the words of one jotting, or check it off (done: true) or back on (done: false), by its id from get_jottings.',
    inputSchema: object({ id: { type: 'integer', description: 'The jotting id from get_jottings' }, text: { type: 'string' }, done: { type: 'boolean' } }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_jottings');
      if (args.done !== undefined && typeof args.done !== 'boolean') throw new Problem(400, '"done" is true or false');
      if (args.text === undefined && args.done === undefined) throw new Problem(400, 'Say what to change: text or done');
      const after = await jottings(db, live.owner, clock).update(id, { ...(args.text !== undefined ? { text: text(args, 'text', 1000, true)! } : {}), ...(args.done !== undefined ? { done: args.done as boolean } : {}) });
      return { text: `${args.done === true ? 'Checked off' : args.done === false ? 'Put back' : 'Changed'} the jotting: ${after.text}.`, what: args.done === true ? 'Checked off a jotting' : 'Changed a jotting' };
    },
  },
  {
    name: 'remove_jottings', section: 'jottings', add: false, remove: true, title: 'Remove jottings', annotations: REMOVE,
    description: 'Removes jottings, by their ids from get_jottings. Use it only when the person asked to remove these. They go to the person\'s trash, where the person can bring them back for 30 days.',
    inputSchema: object({ ids: idList('The jotting ids from get_jottings') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'get_jottings');
      const mine = jottings(db, live.owner, clock);
      const all = await mine.list();
      const missing = ids.filter((id) => !all.some((j) => j.id === id));
      if (missing.length) throw new Problem(404, `No jotting has the id ${joined(missing.map(String))}. Nothing was removed. Read get_jottings for the ids.`);
      for (const id of ids) await deleting(db, { person: live.owner, area: 'Jottings', table: 'jottings', ids: [id], label: all.find((j) => j.id === id)!.text.slice(0, 80), now: clock() }, () => mine.remove(id));
      return { text: `Removed ${ids.length === 1 ? 'one jotting' : `${ids.length} jottings`}. ${TRASH_NOTE}`, what: `Removed ${ids.length === 1 ? 'a jotting' : `${ids.length} jottings`} (to the trash)`, removed: { area: 'Jottings', count: ids.length } };
    },
  },
  {
    name: 'add_spending', section: 'money', add: true, title: 'Write down spending', annotations: ADD,
    description: 'Write down something bought: what it was, the amount in cents (1299 is 12.99), the day (today if left out), and the category, as get_spending names it.',
    inputSchema: object({ what: { type: 'string' }, cents: { type: 'integer', minimum: 0 }, day: { type: 'string' }, category: { type: 'string' }, note: { type: 'string' } }, ['what', 'cents']),
    async run({ db, clock, live, today }, args) {
      const books = money(db, live.owner, clock);
      const label = text(args, 'what', 200, true)!;
      const cents = whole(args, 'cents', -1, 0, 100_000_000_00);
      const day = text(args, 'day', 10) ?? today;
      const note = text(args, 'note', 400);
      const made = await books.addEntry({ label, cents, day, category_id: await categoryOf(books, day, text(args, 'category', 80)), note: [note, marked(live.name)].filter(Boolean).join('. ') });
      return { text: `Wrote down ${label}, ${cents} cents, on ${day}. Its id is ${made.id}.`, what: `Wrote down spending: ${label}` };
    },
  },
  {
    name: 'change_spending', section: 'money', add: false, edit: true, title: 'Change spending', annotations: ADD,
    description: 'Change one spending entry, found by its id from get_spending: what it was, cents, day, category (as get_spending names it, or null for none) or note. Only what is sent changes.',
    inputSchema: object({ id: { type: 'integer' }, what: { type: 'string' }, cents: { type: 'integer', minimum: 0 }, day: { type: 'string' }, category: { type: ['string', 'null'] }, note: { type: ['string', 'null'] } }, ['id']),
    async run({ db, clock, live }, args) {
      const id = idOf(args, 'id', 'get_spending');
      const books = money(db, live.owner, clock);
      const before = await ownEntry(db, books, id);
      const changed = ['what', 'cents', 'day', 'category', 'note'].filter((k) => args[k] !== undefined);
      if (changed.length === 0) throw new Problem(400, 'Say what to change: what, cents, day, category or note');
      const day = args.day === undefined ? before.day : text(args, 'day', 10, true)!;
      await books.updateEntry(id, {
        label: args.what === undefined ? before.label : text(args, 'what', 200, true)!,
        cents: args.cents === undefined ? before.cents : whole(args, 'cents', -1, 0, 100_000_000_00), day,
        category_id: args.category === undefined ? before.category_id : await categoryOf(books, day, text(args, 'category', 80)),
        note: args.note === undefined ? before.note : text(args, 'note', 400),
      });
      return { text: `Changed the spending ${before.label} (${changed.join(', ')}).`, what: `Changed spending: ${before.label} (${changed.join(', ')})` };
    },
  },
  {
    name: 'remove_spending', section: 'money', add: false, remove: true, title: 'Remove spending', annotations: REMOVE,
    description: 'Removes spending entries, by their ids from get_spending. Use it only when the person asked to remove these. They go to the person\'s trash, where the person can bring them back for 30 days.',
    inputSchema: object({ ids: idList('The entry ids from get_spending') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'get_spending');
      const books = money(db, live.owner, clock);
      const found = [];
      for (const id of ids) found.push(await ownEntry(db, books, id));
      for (const e of found) await deleting(db, { person: live.owner, area: 'Money', table: 'money_entries', ids: [e.id], label: e.label, now: clock() }, () => books.removeEntry(e.id));
      const names = found.map((e) => e.label);
      return { text: `Removed from spending: ${joined(names)}. ${TRASH_NOTE}`, what: `Removed spending (to the trash): ${joined(names)}`, removed: { area: 'Money', count: found.length } };
    },
  },

  // ---------- the trash ----------
  {
    name: 'get_trash', section: 'any', add: false, title: 'Read the trash', annotations: READ,
    description: `What the person deleted in the last ${TRASH_DAYS} days and can still bring back, newest first: what it was, which part of Life Is it came from, the day it was removed, and the day the trash keeps it until ("kept_until"). ` +
      'Only what came from the sections this connection was allowed is listed. Each has an id, for bring_back.',
    inputSchema: object({}),
    async run({ db, clock, live, today }) {
      return { text: answer(today, { trash: await trashSeen(db, clock, live) }), what: 'Read the trash' };
    },
  },
  {
    name: 'bring_back', section: 'any', add: true, title: 'Bring back from the trash', annotations: ADD,
    description: 'Puts things from the trash back where they were, whole, by their ids from get_trash. Use it when the person asks for something deleted to come back. If one cannot come back, it says why and the rest still do.',
    inputSchema: object({ ids: idList('The trash ids from get_trash') }, ['ids']),
    async run({ db, clock, live }, args) {
      const ids = idsOf(args, 'get_trash');
      const seen = await trashSeen(db, clock, live);
      const missing = ids.filter((id) => !seen.some((t) => t.id === id));
      if (missing.length) throw new Problem(404, `Nothing in the trash has the id ${joined(missing.map(String))}. Nothing was brought back. Read get_trash for the ids.`);
      const back: string[] = [];
      const stuck: string[] = [];
      for (const id of ids) {
        const entry = seen.find((t) => t.id === id)!;
        try { await bringBack(db, live.owner, id); back.push(entry.what); } catch (problem) {
          if (!(problem instanceof CannotBringBack)) throw problem;
          stuck.push(problem.message);
        }
      }
      if (back.length === 0) throw new Problem(409, `Nothing was brought back. ${stuck.join(' ')}`);
      return { text: `Brought back: ${joined(back)}.${stuck.length ? ` ${stuck.join(' ')}` : ''}`, what: `Brought back from the trash: ${joined(back)}` };
    },
  },
];

// ---------- helpers for the tools that change and remove ----------

/** One id, a whole number, that the AI app read from another tool. */
function idOf(args: Args, key: string, from: string): number {
  const id = whole(args, key, -1, 1, Number.MAX_SAFE_INTEGER);
  if (id < 0) throw new Problem(400, `"${key}" is an id from ${from}`);
  return id;
}
function idList(description: string) { return { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 40, description }; }
/** The "ids" list (or another list of ids, by its name): whole numbers, at most 40, each once. */
function idsOf(args: Args, from: string, key = 'ids'): number[] {
  const given = args[key];
  if (!Array.isArray(given) || given.length === 0 || given.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x < 1)) throw new Problem(400, `"${key}" is a list of ids from ${from}`);
  if (given.length > 40) throw new Problem(400, 'At most 40 at a time');
  return [...new Set(given as number[])];
}
/** A number 0 or more, or null when left out or null. */
function numberOf(args: Args, key: string): number | null {
  const given = args[key];
  if (given === undefined || given === null) return null;
  if (typeof given !== 'number' || !(given >= 0 && given < 1e9)) throw new Problem(400, `"${key}" is a number, 0 or more`);
  return given;
}
/** Whether the connection works for a kid or a helper sign-in, who never sees a title for grown-ups only. */
const asKid = async (db: Db, owner: number) => Boolean(await db.get("SELECT 1 AS one FROM users WHERE id = ? AND kind != 'adult'", [owner]));

/** An event the person can see, and its fields as they stand. */
async function ownEvent(db: Db, live: Live, id: number) {
  try { return await calendar(db, live.owner).getEvent(id); } catch { throw new Problem(404, `No event has the id ${id}. Read get_calendar for the ids.`); }
}
/** A recipe the connection may see (never one from a book). */
async function ownRecipe(kept: ReturnType<typeof kitchen>, id: number): Promise<{ id: number; title: string }> {
  const found = (await kept.listRecipes({ outward: true })).find((r) => r.id === id);
  if (!found) throw new Problem(404, `No recipe has the id ${id}. Read find_recipes for the ids.`);
  return found;
}
/** One of the person's own things, never a gun or ammunition (those are not found at all). */
async function ownThing(db: Db, live: Live, stuff: ReturnType<typeof inventory>, id: number) {
  const missing = () => new Problem(404, `No thing has the id ${id}. Read find_things for the ids.`);
  if ((await guarded(db, live.owner)).ids.has(id)) throw missing();
  try {
    const thing = await stuff.getItem(id);
    if (thing.guard !== null) throw missing();
    return thing;
  } catch { throw missing(); }
}
async function ownProject(making: ReturnType<typeof projects>, id: number) {
  try { return await making.getProject(id); } catch { throw new Problem(404, `No project has the id ${id}. Read get_projects for the ids.`); }
}
/** Text that is refused when it is too long, rather than cut: a step cut short could leave out the part that matters. */
const LONG = 20_000;
function upTo(words: string, key: string, most: number): string {
  if (words.length > most) throw new Problem(400, `"${key}" is ${most} characters at most, and one is ${words.length}. Split it, or make it shorter. Nothing was changed.`);
  return words;
}
function notesOf(args: Args): string | null {
  const notes = text(args, 'notes', LONG);
  return notes === null ? null : upTo(notes, 'notes', NOTES_LIMIT);
}
/** Words for an event's note: refused when too long, never cut. Room is left for the line that says who added it. */
function eventNote(args: Args, key: string): string | null {
  const words = text(args, key, LONG);
  return words === null ? null : upTo(words, key, EVENT_NOTE - 200);
}
/** How much of something a project uses: more than 0, or null when it is only needed (a tool). */
function amountOf(args: Args): number | null {
  const amount = numberOf(args, 'amount');
  if (amount === 0) throw new Problem(400, '"amount" is more than 0. Leave it out for something that is only needed, such as a tool.');
  return amount;
}
/** A hundred million, in cents: the most projects.ts takes for one cost. */
const MOST_CENTS = 100_000_000_00;

/** One of the person's own things, still theirs, to link to a project. It needs Things ticked as well: a link shows its name. */
async function linkable(db: Db, live: Live, id: number): Promise<{ id: number; name: string }> {
  if (!live.sections.includes('things')) throw new Problem(403, 'This connection was not allowed to use Things, so it cannot link one. Give its name instead, or check Things for it in Settings, under AI.');
  const thing = await ownThing(db, live, inventory(db, live.owner), id);
  if (thing.gone) throw new Problem(404, `No thing has the id ${id}. Read find_things for the ids.`);
  return { id: thing.id, name: thing.name };
}

type PartTable = 'project_steps' | 'project_items' | 'project_costs';
/** One step, use or cost on the person's own project. A use of a gun or ammunition is not found at all, and a paid cost is refused. */
async function ownPart(db: Db, live: Live, table: PartTable, id: number): Promise<{ id: number; project_id: number; label: string }> {
  const kind = { project_steps: 'step', project_items: 'use', project_costs: 'cost' }[table];
  const missing = new Problem(404, `No ${kind} has the id ${id}. Nothing was changed. Read get_project for the ids.`);
  const row = await db.get<{ id: number; project_id: number; label: string; item_id: number | null; paid_on: string | null }>(
    `SELECT x.id, x.project_id, ${table === 'project_steps' ? 'x.text' : 'x.label'} AS label, ${table === 'project_items' ? 'x.item_id' : 'NULL'} AS item_id, ${table === 'project_costs' ? 'x.paid_on' : 'NULL'} AS paid_on
     FROM ${table} x JOIN projects p ON p.id = x.project_id WHERE x.id = ? AND p.owner_id = ?`, [id, live.owner]);
  if (!row) throw missing;
  if (table === 'project_items' && !mayName(await guarded(db, live.owner), row)) throw missing;
  if (row.paid_on) throw new Problem(409, `${row.label} is already paid, so it is in their spending too. The person can change it in Life Is. Nothing was changed.`);
  return { id: row.id, project_id: row.project_id, label: row.label };
}

/**
 * The "steps", "uses" and "costs" lists, checked whole before anything is added. A use is one of the person's things (thing_id)
 * or, by name, something they still have to get. A name that is exactly one of their things is sent back with its id, so
 * what they own is linked and not bought again. `mark` goes on the note of each use and cost.
 */
async function partsOf({ db, live }: Ctx, args: Args, mark: string | null = null): Promise<{ steps: StepInput[]; lines: LineInput[]; costs: CostInput[] }> {
  const listOf = (key: string, most: number): unknown[] => {
    const given = args[key];
    if (given === undefined || given === null) return [];
    if (!Array.isArray(given)) throw new Problem(400, `"${key}" is a list. Nothing was added.`);
    if (given.length > most) throw new Problem(400, `Give at most ${most} in "${key}" at a time. Nothing was added.`);
    return given;
  };
  const rows = (key: string, most: number): Args[] => {
    const given = listOf(key, most);
    if (given.some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) throw new Problem(400, `Each of the "${key}" is an object. Nothing was added.`);
    return given as Args[];
  };
  const noted = (one: Args) => [text(one, 'note', 900), mark].filter(Boolean).join('. ') || null;

  const steps = listOf('steps', 60).map((x, at) => {
    // Each is its words and a spec; just the words will do.
    const one: Args = typeof x === 'string' ? { text: x } : x !== null && typeof x === 'object' && !Array.isArray(x) ? x as Args : {};
    const words = typeof one.text === 'string' ? clean(one.text, LONG) : null;
    if (!words) throw new Problem(400, `Step ${at + 1} has no words. Nothing was added.`);
    const spec = text(one, 'spec', LONG);
    return { text: upTo(words, 'steps', 300), spec: spec === null ? null : upTo(spec, 'spec', 120) };
  });

  const lines: LineInput[] = [];
  const given = rows('uses', 40);
  const owned = given.some((one) => one.thing_id == null) && live.sections.includes('things')
    ? await db.all<{ id: number; name: string }>('SELECT i.id, i.name FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL', [live.owner]) : [];
  for (const [at, one] of given.entries()) {
    const name = text(one, 'name', 200);
    const linked = one.thing_id != null;
    if (linked === (name !== null)) throw new Problem(400, `Use ${at + 1}: give "thing_id" for something they own, or "name" for something they still have to get, and not both. Nothing was added.`);
    const amount = amountOf(one);
    const unit = text(one, 'unit', 20);
    if (linked) {
      const thing = await linkable(db, live, idOf(one, 'thing_id', 'find_things'));
      if (lines.some((l) => l.item_id === thing.id)) throw new Problem(400, `${thing.name} is in "uses" twice. Nothing was added.`);
      lines.push({ item_id: thing.id, quantity: amount, unit, note: noted(one) });
    } else {
      const have = owned.filter((t) => labelKey(t.name) === labelKey(name!));
      if (have.length) throw new Problem(409, `They already own "${name}": give thing_id ${have.map((t) => t.id).join(' or ')} in place of the name. If this is one more to buy, say so in the name. Nothing was added.`);
      lines.push({ label: name, quantity: amount, unit, note: noted(one) });
    }
  }

  const costs = rows('costs', 40).map((one): CostInput => ({
    label: text(one, 'what', 200, true), planned_cents: one.planned_cents == null ? null : whole(one, 'planned_cents', 0, 0, MOST_CENTS), note: noted(one),
  }));
  return { steps, lines, costs };
}
/** "steps: 8, uses: 5, costs: 2", or "" when there is none of any. */
const countsOf = (parts: { steps: unknown[]; lines: unknown[]; costs: unknown[] }) =>
  parts.steps.length + parts.lines.length + parts.costs.length === 0 ? '' : `steps: ${parts.steps.length}, uses: ${parts.lines.length}, costs: ${parts.costs.length}`;

/** A spending entry the person may change: never one made for a gift (those stay out of reach), or a cost kept on a project. */
async function ownEntry(db: Db, books: ReturnType<typeof money>, id: number) {
  const missing = new Problem(404, `No spending has the id ${id}. Read get_spending for the ids.`);
  const row = await db.get<{ day: string }>('SELECT day FROM money_entries WHERE id = ?', [id]);
  if (!row || await db.get('SELECT 1 AS x FROM holiday_gifts WHERE entry_id = ?', [id])) throw missing;
  const entry = (await books.month(row.day.slice(0, 7))).entries.find((e) => e.id === id);
  if (!entry) throw missing;
  return entry;
}
/** A spending category by its name, as get_spending gives it. Null or left out: no category. */
async function categoryOf(books: ReturnType<typeof money>, day: string, name: string | null): Promise<number | null> {
  if (!name) return null;
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Problem(400, '"day" is a day, like 2046-03-05');
  const all = (await books.month(day.slice(0, 7))).categories;
  const found = all.find((c) => labelKey(c.name) === labelKey(name));
  if (!found) throw new Problem(400, `There is no spending category called "${name}". Categories: ${joined(all.map((c) => c.name))}.`);
  return found.id;
}
/**
 * One of the person's places, by the name find_things shows ("Garage › Shelf 2"), or the last part of it when only one place has that name.
 * A place that is not there is never made here, so a slip in a name cannot make a new place: the refusal names add_place when this connection has it.
 */
async function placeOf(db: Db, live: Live, name: string | null): Promise<number | null> {
  if (!name) return null;
  const paths = placePaths(await db.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [live.owner]));
  const key = labelKey(name.replace(/\s*(›|>)\s*/g, ' › '));
  const exact = [...paths].filter(([, path]) => labelKey(path) === key);
  const ends = exact.length ? exact : [...paths].filter(([, path]) => labelKey(path.split(' › ').pop()!) === key);
  if (ends.length === 1) return ends[0]![0];
  if (ends.length > 1) throw new Problem(400, `More than one place fits "${name}": ${joined(ends.slice(0, 8).map(([, p]) => p))}. Give the whole place.`);
  const make = TOOLS.some((t) => t.name === 'add_place' && refused(t, live) === null) ? ' To make it, use add_place first, then try again.' : '';
  throw new Problem(400, `There is no place called "${name}". Places: ${joined([...paths.values()].slice(0, 40))}.${make}`);
}

/** One event or reminder, unless the same one is already there. The note says who added it. */
async function addEvent(db: Db, clock: Clock, live: Live, { note = null, ...input }: { title: string; day: string; end_day: string | null; time: string | null; note?: string | null; repeats?: string | null; repeat_until?: string | null }, verb: string): Promise<Done> {
  dayNumber(input.day);
  const same = (await db.all<{ title: string; time: string | null }>(`SELECT title, time FROM events WHERE ${seenWhere('owner_id', 'just_me', live.owner, await reachOf(db, live.owner))} AND day = ?`, [input.day]))
    .some((e) => labelKey(e.title) === labelKey(input.title) && (e.time ?? '') === (input.time ?? ''));
  const how = isRepeats(input.repeats) ? `, ${REPEAT_WORDS[input.repeats].toLowerCase()}${input.repeat_until ? ` until ${input.repeat_until}` : ''}` : '';
  const when = `${input.day}${input.time ? ` at ${input.time}` : ''}${how}`;
  if (same) return { text: `${input.title} was already on the calendar for ${when}. Nothing was added.`, what: `Tried to add to the calendar: ${input.title}, ${when} (already there)` };
  const made = await calendar(db, live.owner, clock).createEvent({ ...input, note: [note, marked(live.name)].filter(Boolean).join('\n') });
  return { text: `${verb}: ${input.title}, ${when}.`, what: `${verb}: ${input.title}, ${when}`, added: { kind: 'event', ids: [String(made.id)] } };
}

const asInfo = (t: ToolDef): ToolInfo => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations });

type Ticks = Pick<Live, 'sections' | 'may_add' | 'may_change_pantry' | 'may_tidy_groceries' | 'may_trash_pantry' | 'may_change_wishlist' | 'may_edit' | 'may_remove'>;
/** Why this connection may not use a tool (the words go back to the AI app), or null when it may. */
function refused(def: ToolDef, live: Ticks): string | null {
  if (def.section === 'any') { if (!live.sections.some((id) => Object.values(TRASH_ROOTS).includes(id))) return 'This connection was not allowed a section that has a trash. Change what it may use in Settings, under AI.'; }
  else if (!live.sections.includes(def.section)) return `This connection was not allowed to use ${titleOf(def.section)}. Change what it may use in Settings, under AI.`;
  const edit = live.may_edit === true;
  const remove = live.may_remove === true;
  const tick = (words: string) => `Check "${words}" for it in Settings, under AI.`;
  // The older, narrower ticks keep their own words; "It may change things" and "It may remove things" cover them too.
  if (def.trash) {
    if (remove) return null;
    if (!live.may_add) return `This connection may not add things. ${tick('It may add things')}`;
    return live.may_trash_pantry === true ? null : `This connection may not remove pantry items. ${tick('It may move pantry items to the trash')}`;
  }
  if (def.tidy) return live.may_tidy_groceries === true || (def.remove ? remove : edit) ? null : `This connection may not check off or remove grocery lines. ${tick('It may check off and remove grocery lines')}`;
  if (def.change) return live.may_change_pantry === true || edit ? null : `This connection may not change pantry amounts. ${tick('It may change pantry amounts')}`;
  if (def.wish) return live.may_change_wishlist === true ? null : `This connection may not change the wishlist. ${tick('It may add to and change the wishlist')}`;
  if (def.remove) return remove ? null : `This connection may not remove things. ${tick(REMOVE_TICK)}`;
  if (def.edit) return edit ? null : `This connection may not change things. ${tick(EDIT_TICK)}`;
  if (def.add) return live.may_add ? null : `This connection may not add things. ${tick('It may add things')}`;
  return null;
}

/** The tools this connection may see: reads for its sections, and adds, changes and removals only with their ticks, and the section too. */
export function connectionTools(live: Ticks): ToolInfo[] {
  return TOOLS.filter((t) => refused(t, live) === null).map(asInfo);
}

/**
 * What an AI app is told when it connects: what these tools are, and how to set up a repair or any other project. Only what this
 * connection may do is named, so an app is never sent to a tool it does not have.
 */
export function connectorInstructions(live: Ticks): string {
  const has = (name: string) => TOOLS.some((t) => t.name === name && refused(t, live) === null);
  const about = 'Life Is is a private home organizer. These tools read what the person allowed and, if they allowed it, add things, change things, and move things to the trash, each only with its own box checked. Removing is only on request, always goes to the trash for 30 days, and the person in charge sees it on Home. Nothing is deleted for good.';
  if (!has('add_project')) return about;
  const steps = [
    `Look first. ${has('find_things') ? 'find_things shows the tools, parts and supplies they own and where each is kept, and get_projects' : 'get_projects'} shows whether the project is already there.`,
    'Ask for what matters and is not known, such as the make, model and year.',
    `Use add_project once, with the steps in order, what it uses and what it should cost.${has('find_things') ? ' Link what they own with its thing_id.' : ''} Name only what they still have to get, and give a cost only for that.`,
    'Never guess a size, an amount or a torque. Take it from the maker\'s manual or from the person, and say in the notes where it came from.',
    ...(has('add_thing') ? ['When they say they own something Life Is does not have, offer to add it with add_thing and the place it is kept, then link it. If that place is not in Life Is yet, make it with add_place first.'] : []),
    `Read get_project before adding more${has('change_project_step') ? ', and check a step off with change_project_step when they say it is done' : ''}.`,
  ];
  return `${about}\n\nTo set up a repair (a car, an appliance, a faucet) or any other project:\n${steps.map((s, at) => `${at + 1}. ${s}`).join('\n')}`;
}

/** Whether a tool reads only, adds, changes, or removes: the in-app assistant runs a read at once and asks Yes or No before the rest. */
export function toolKind(name: string): 'read' | 'add' | 'change' | 'remove' | null {
  const t = TOOLS.find((one) => one.name === name);
  if (!t) return null;
  return t.remove || t.trash ? 'remove' : t.edit || t.change || t.tidy || t.wish ? 'change' : t.add ? 'add' : 'read';
}
/** A tool's short title ("Remove a recipe"), for the in-app assistant's Yes or No. */
export const toolTitle = (name: string): string | null => TOOLS.find((t) => t.name === name)?.title ?? null;

// ---------- the log ----------

const cutoff = (clock: Clock) => stamp(new Date(clock().getTime() - LOG_DAYS * DAY_MS));

async function writeLog(db: Db, clock: Clock, live: Live, kind: 'read' | 'add' | 'change', what: string, added?: Done['added']): Promise<void> {
  await db.run('DELETE FROM ai_log WHERE at < ?', [cutoff(clock)]);
  await db.run('INSERT INTO ai_log (connection_id, owner_id, at, kind, what, added_kind, added_ids) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [live.id, live.owner, stamp(clock()), kind, what.slice(0, 500), added?.kind ?? null, added ? added.ids.join(',') : null]);
}

/** The person in charge is told each time an AI moved something to the trash (dontForget.ts shows it): who for, which AI, where and how many. */
async function noteRemoval(db: Db, clock: Clock, live: Live, removed: NonNullable<Done['removed']>): Promise<void> {
  if (removed.count < 1) return;
  await db.run('DELETE FROM ai_removals WHERE at < ?', [cutoff(clock)]);
  await db.run('INSERT INTO ai_removals (owner_id, at, by_name, area, count) VALUES (?, ?, ?, ?, ?)', [live.owner, stamp(clock()), live.name.slice(0, 80), removed.area, removed.count]);
}

/**
 * Runs one tool for a connection, writes its log line, and returns text: JSON for a read, a sentence for an add.
 * Never longer than RESULT_LIMIT. Problem 403 when the section or a tick does not allow it, 400 for bad
 * arguments, 404 for a tool that is not there. For the in-app assistant (`live.id` 0) nothing is written to the
 * connector's log: the person tapped Yes in Life Is itself. A removal is noted for the person in charge either way.
 */
export async function callTool(db: Db, clock: Clock, live: Live, tool: string, args: Record<string, unknown>): Promise<string> {
  return (await callToolFull(db, clock, live, tool, args)).text;
}

/** As callTool, and when the tool made stickers, what to print as well (the connector's address turns it into a link). */
export async function callToolFull(db: Db, clock: Clock, live: Live, tool: string, args: Record<string, unknown>): Promise<{ text: string; stickers?: Done['stickers'] }> {
  const def = TOOLS.find((t) => t.name === tool);
  if (!def) throw new Problem(404, `There is no tool called ${tool}`);
  if (def.file && live.id === 0) throw new Problem(404, `There is no tool called ${tool}`);
  const no = refused(def, live);
  if (no) throw new Problem(403, no);
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Problem(400, 'The arguments must be an object');
  const today = todayOf(clock);
  const done = await def.run({ db, clock, live, today }, args);
  if (done.removed) await noteRemoval(db, clock, live, done.removed);
  if (live.id !== 0) {
    await db.run('UPDATE ai_connections SET last_used_on = ? WHERE id = ?', [today, live.id]);
    await writeLog(db, clock, live, def.wish ? (done.added ? 'add' : 'change') : def.change || def.tidy || def.trash || def.edit || def.remove ? 'change' : def.add ? 'add' : 'read', done.what, done.added);
  }
  return { text: done.text.length > RESULT_LIMIT ? done.text.slice(0, RESULT_LIMIT) : done.text, ...(done.stickers ? { stickers: done.stickers } : {}) };
}

/** The full tool definitions the in-app assistant offers its model, for the parts of Life Is it may read. */
export function assistantTools(sections: SectionId[]): ToolInfo[] {
  return connectionTools({ sections, may_add: true, may_edit: true, may_remove: true }).filter((t) => !TOOLS.find((d) => d.name === t.name)?.file);
}

// ---------- one person's connections ----------

type Row = {
  id: number; owner_id: number; app_name: string; name: string; sections: string; may_add: number; may_change_pantry: number; may_tidy_groceries: number; may_trash_pantry: number; may_change_wishlist: number; may_edit: number; may_remove: number;
  created_at: string; last_used_on: string | null; ended_at: string | null;
};
const CLEARED = 'code_hash = NULL, code_challenge = NULL, code_redirect = NULL, code_expires_at = NULL, access_hash = NULL, access_expires_at = NULL, refresh_hash = NULL, old_refresh_hash = NULL, old_refresh_until = NULL';

export function connector(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  const info = (r: Row): ConnectionInfo => ({
    id: r.id, name: r.name, app_name: r.app_name, sections: parseSections(r.sections), may_add: r.may_add === 1, may_change_pantry: r.may_change_pantry === 1, may_tidy_groceries: r.may_tidy_groceries === 1, may_trash_pantry: r.may_trash_pantry === 1, may_change_wishlist: r.may_change_wishlist === 1, may_edit: r.may_edit === 1, may_remove: r.may_remove === 1,
    created_at: r.created_at, last_used_on: r.last_used_on, ends_on: endsOn(r),
  });
  const COLUMNS = 'id, owner_id, app_name, name, sections, may_add, may_change_pantry, may_tidy_groceries, may_trash_pantry, may_change_wishlist, may_edit, may_remove, created_at, last_used_on, ended_at';

  /** One of this person's own connections that has not ended. Anyone else's is not there. */
  async function mine(id: number): Promise<Row> {
    const row = await db.get<Row>(`SELECT ${COLUMNS} FROM ai_connections WHERE id = ? AND owner_id = ?`, [id, owner]);
    if (!row) throw new Problem(404, "That connection isn't here anymore. It may have been deleted.");
    if (!stillLive(row, today())) throw new Problem(409, 'That connection has ended');
    return row;
  }

  return {
    async status(): Promise<ConnectorStatus> {
      // A connection nobody used for a long time ends here, if nothing else has ended it yet.
      const all = await db.all<Row>(`SELECT ${COLUMNS} FROM ai_connections WHERE owner_id = ? AND ended_at IS NULL ORDER BY id`, [owner]);
      for (const r of all) if (!stillLive(r, today())) await db.run(`UPDATE ai_connections SET ended_at = ?, ${CLEARED} WHERE id = ?`, [stamp(clock()), r.id]);
      const live = all.filter((r) => stillLive(r, today()));
      const log = await db.all<{ id: number; at: string; connection: string; kind: string; what: string; added_ids: string | null; undone_at: string | null }>(
        `SELECT l.id, l.at, c.name AS connection, l.kind, l.what, l.added_ids, l.undone_at FROM ai_log l JOIN ai_connections c ON c.id = l.connection_id
         WHERE l.owner_id = ? AND l.at >= ? ORDER BY l.id DESC LIMIT ?`, [owner, cutoff(clock), LOG_SHOWN]);
      return {
        household_on: await householdOn(db), service: CONNECTOR_SERVICE, sections: CONNECTOR_SECTIONS, never: CONNECTOR_NEVER, adds: CONNECTOR_ADDS, adds_more: CONNECTOR_ADDS_MORE, edit_tick: EDIT_TICK, remove_tick: REMOVE_TICK, unused_days: UNUSED_DAYS,
        connections: live.map(info),
        log: log.map((l): LogLine => ({
          id: l.id, at: l.at, connection: l.connection, kind: l.kind === 'add' ? 'add' : l.kind === 'change' ? 'change' : 'read', what: l.what,
          can_undo: l.kind === 'add' && l.added_ids !== null && l.undone_at === null, undone: l.undone_at !== null,
        })),
      };
    },

    /** The person in charge's switch. Turning it off ends every connection of everyone, at once. */
    async setHousehold(on: boolean, isAdmin: boolean): Promise<void> {
      if (!isAdmin) throw new Problem(403, 'Only the person in charge can turn this on or off');
      await atomic(db, async (tx) => {
        await tx.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [HOUSEHOLD_KEY, on ? '1' : '0']);
        if (!on) await tx.run(`UPDATE ai_connections SET ended_at = ?, ${CLEARED} WHERE ended_at IS NULL`, [stamp(clock())]);
      });
    },

    async update(id: number, input: { name?: string | null; sections?: string[]; may_add?: boolean; may_change_pantry?: boolean; may_tidy_groceries?: boolean; may_trash_pantry?: boolean; may_change_wishlist?: boolean; may_edit?: boolean; may_remove?: boolean }): Promise<ConnectionInfo> {
      const row = await mine(id);
      const next = checkConnection({
        name: input.name === undefined || input.name === null ? row.name : input.name,
        sections: input.sections === undefined ? parseSections(row.sections) : input.sections,
        may_add: input.may_add === undefined ? row.may_add === 1 : input.may_add,
        may_change_pantry: input.may_change_pantry === undefined ? row.may_change_pantry === 1 : input.may_change_pantry,
        may_tidy_groceries: input.may_tidy_groceries === undefined ? row.may_tidy_groceries === 1 : input.may_tidy_groceries,
        may_trash_pantry: input.may_trash_pantry === undefined ? row.may_trash_pantry === 1 : input.may_trash_pantry,
        may_change_wishlist: input.may_change_wishlist === undefined ? row.may_change_wishlist === 1 : input.may_change_wishlist,
        may_edit: input.may_edit === undefined ? row.may_edit === 1 : input.may_edit,
        may_remove: input.may_remove === undefined ? row.may_remove === 1 : input.may_remove,
      });
      await db.run('UPDATE ai_connections SET name = ?, sections = ?, may_add = ?, may_change_pantry = ?, may_tidy_groceries = ?, may_trash_pantry = ?, may_change_wishlist = ?, may_edit = ?, may_remove = ? WHERE id = ? AND owner_id = ?',
        [next.name, next.sections.join(','), next.may_add ? 1 : 0, next.may_change_pantry ? 1 : 0, next.may_tidy_groceries ? 1 : 0, next.may_trash_pantry ? 1 : 0, next.may_change_wishlist ? 1 : 0, next.may_edit ? 1 : 0, next.may_remove ? 1 : 0, id, owner]);
      return info((await db.get<Row>(`SELECT ${COLUMNS} FROM ai_connections WHERE id = ?`, [id]))!);
    },

    /** Ends a connection now. The row stays, so the log still names it. */
    async cutOff(id: number): Promise<void> {
      const row = await db.get<Row>(`SELECT ${COLUMNS} FROM ai_connections WHERE id = ? AND owner_id = ?`, [id, owner]);
      if (!row) throw new Problem(404, "That connection isn't here anymore. It may have been deleted.");
      await db.run(`UPDATE ai_connections SET ended_at = COALESCE(ended_at, ?), ${CLEARED} WHERE id = ? AND owner_id = ?`, [stamp(clock()), id, owner]);
    },

    /** Takes back what an add put in: exactly those rows, and only if they are still there and are this person's. */
    async undo(logId: number): Promise<void> {
      const line = await db.get<{ id: number; kind: string; added_kind: string | null; added_ids: string | null; undone_at: string | null }>(
        'SELECT id, kind, added_kind, added_ids, undone_at FROM ai_log WHERE id = ? AND owner_id = ?', [logId, owner]);
      if (!line) throw new Problem(404, "That action isn't here anymore. It may have been deleted.");
      if (line.undone_at !== null) throw new Problem(409, 'That was already undone');
      if (line.kind !== 'add' || !line.added_ids || !line.added_kind) throw new Problem(409, 'There is nothing to undo on that line');
      const ids = line.added_ids.split(',');
      if (line.added_kind === 'grocery') {
        const kept = kitchen(db, owner, clock);
        for (const id of ids) if (await db.get('SELECT id FROM grocery WHERE id = ? AND owner_id = ?', [Number(id), owner])) await kept.deleteGrocery(Number(id));
      } else if (line.added_kind === 'event') {
        const cal = calendar(db, owner, clock);
        for (const id of ids) if (await db.get('SELECT id FROM events WHERE id = ? AND owner_id = ?', [Number(id), owner])) await cal.deleteEvent(Number(id));
      } else if (line.added_kind === 'list_item') {
        const lists = mediaLists(db, owner, clock);
        for (const id of ids) {
          const [listId, mediaId] = id.split(':').map(Number) as [number, number];
          const list = await db.get<{ builtin: string | null }>('SELECT builtin FROM media_lists WHERE id = ? AND owner_id = ?', [listId, owner]);
          if (!list) continue;
          const there = list.builtin === 'wanted'
            ? await db.get('SELECT id FROM media WHERE id = ? AND owner_id = ? AND wanted = 1', [mediaId, owner])
            : await db.get('SELECT id FROM media_list_items WHERE list_id = ? AND media_id = ?', [listId, mediaId]);
          if (there) await lists.take(listId, mediaId);
        }
      } else if (line.added_kind === 'meal') {
        // A meal already cooked stays: cooking took food out of the pantry, and the meal is the record of it.
        const kept = kitchen(db, owner, clock);
        for (const id of ids) if (await db.get('SELECT id FROM meal_plan WHERE id = ? AND owner_id = ? AND cooked_on IS NULL', [Number(id), owner])) await kept.deletePlan(Number(id));
      } else if (line.added_kind === 'wish') {
        // Only a wish this person put on, and never one meant as a gift for them (wishlist.ts keeps those out of reach anyway).
        const id = Number(ids[0]);
        if (await db.get('SELECT id FROM wishlist_items WHERE id = ? AND owner_id = ? AND (for_user IS NULL OR for_user != ?)', [id, owner, owner])) await wishlist(db, owner, clock).remove(id);
      } else if (line.added_kind === 'recipe') {
        // Taking out a recipe that a planned meal uses, or that was cooked, would leave that meal or its record empty, so it is refused.
        const id = Number(ids[0]);
        const there = await db.get('SELECT id FROM recipes WHERE id = ? AND owner_id = ?', [id, owner]);
        if (there) {
          if (await db.get('SELECT id FROM meal_plan WHERE recipe_id = ? UNION ALL SELECT id FROM recipe_cooked WHERE recipe_id = ? LIMIT 1', [id, id])) {
            throw new Problem(409, 'A planned or cooked meal uses this recipe, so it stays. Remove that meal first, or remove the recipe in Kitchen.');
          }
          await kitchen(db, owner, clock).deleteRecipe(id);
        }
      }
      await db.run('UPDATE ai_log SET undone_at = ? WHERE id = ? AND owner_id = ?', [stamp(clock()), logId, owner]);
    },
  };
}
