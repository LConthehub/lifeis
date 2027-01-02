/**
 * Everything a person keeps, taken out in open files, and brought back in part by part.
 *
 * "Download everything" is one zip: a README in plain words, a spreadsheet (CSV) for each kind of record, the
 * recipes in the open recipe format other recipe apps read, and every picture and paper in a folder named for
 * what it belongs to. It is made here, from the database, so the phone makes the very same file; it is held
 * in memory while it is made (see MAX_EXPORT_BYTES) and goes nowhere but to the person's own device.
 *
 * "Bring it in" reads such a zip back and MERGES it into the Life Is that is open. It never overwrites and
 * never deletes: a record that matches one already kept (the matches are listed in `KINDS`) is left exactly as
 * it is and counted as already there; a new one is added. Each kind is brought in in its own transaction, so
 * one that fails undoes only itself. Links between kinds are rebuilt by the names in the files (a thing's place
 * by its path, a meal's recipe by its title); a link that can't be rebuilt leaves the record without it and is
 * counted. Reading the same zip twice adds nothing the second time. Restoring a whole Life Is exactly is the
 * encrypted backup's job (backup.ts); this is for the open files.
 *
 * What is never in the zip: a password or its hash, two-step sign-in, passkeys, recovery codes, sessions, and
 * anything locked with a key (the key of a media server, an email password, the assistant's key). See `LEFT_OUT`.
 */
import { csvRows } from './bookList.ts';
import { MAX_DAY_COUNTERS } from './dayCounters.ts';
import { atomic, type Db, type Queries, type Row, type Value } from './db.ts';
import { calendarMonths, CALENDARS, type CalendarName } from './holidayDates.ts';
import { addressFrom, chosenNames, SERVICE_COLORS, SERVICE_ICONS, servicesSeenBy } from './homeServices.ts';
import { noteHistory } from './history.ts';
import { reachOf, within } from './household.ts';
import { guardOfKindName, readyByKey } from './catalog.ts';
import { MAX_SAFE_NOTE, MAX_TEMP_F, MIN_TEMP_F, SAFE_USES, STOVES } from './safeFor.ts';
import { assetLabel, assetNumber, GONE_HOW, placePaths } from './inventory.ts';
import { fits, MAX_ACROSS, MAX_DOWN } from './roomMap.ts';
import { MAX_METERS, METER_UNITS, type MeterKind } from './meters.ts';
import { kitchen } from './kitchen.ts';
import { stepKey } from './cookingMode.ts';
import { readChoices } from './foodWords.ts';
import { halvesOf } from './letterboxd.ts';
import { BUILT_IN_NAMES, LIST_TYPES, TO_WATCH } from './mediaLists.ts';
import { manualId, manualLink } from './lookups.ts';
import { Problem } from './problem.ts';
import { nearestMeal, prepAsText, prepFromText, type PrepRule } from './prep.ts';
import { recipeKey } from './recipeFiles.ts';
import { hasPaperNumber, restoreCare } from './care.ts';
import { foodById } from './nutrition.ts';
import type { Label } from './nutritionLabel.ts';
import { giveTurn, turnKeys } from './turnKeys.ts';
import { restoreMedicine } from './medicines.ts';
import { daysAsText, daysFromText, MAX_STEPS, MAX_TIMES, NO_NUMBERS, tidyNumbers, type StepRule } from './routines.ts';
import { cut, linesAsText, splitLines } from './recipeText.ts';
import { clean, dayNumber, labelKey, pictureType, stamp, todayOf, type Clock } from './small.ts';
import { ensurePath, exportRows, setByPaths, tagKindOfLabel, tagsOnto, targetsByTitle, type TagKind } from './tags.ts';
import * as units from './units.ts';
import { addInterval, dueOf, type EveryUnit } from './upkeep.ts';
import { PLAN_PARTS } from './plans.ts';
import { isRepeats, REPEAT_WORDS, REPEATS } from './repeats.ts';
import { tieTargets, type TieKind, type TieRef } from './ties.ts';
import { CANNING, METHODS, SOURCES, UNITS } from './preserving.ts';
import { ALLERGENS, allergyRows } from './allergens.ts';
import { exportLanguage, SPANISH, type ExportLanguage } from './exportAllEs.ts';

// ==================== limits ====================

/**
 * The most the pictures and papers in one download may add up to. The zip is built in memory (the pictures
 * are read from the database, then copied into the zip), so a household with a great many large photos could
 * otherwise exhaust a small computer or a phone. Pictures are shrunk when they are added, so this is a very
 * large household's worth.
 */
export const MAX_EXPORT_BYTES = 300 * 1024 * 1024;
/** A zip file's own limit on how many files it holds. */
const MAX_FILES = 60_000;
/** The most that is sent to be brought in at one time (the server reads 8 MB of JSON at once). */
export const MAX_SENT_BYTES = 5 * 1024 * 1024;

// ==================== the kinds of record, in the order they are brought in ====================

export type KindInfo = {
  key: string;
  label: string;
  /** The file whose rows are counted. */
  file: string;
  /** Whether it can be brought back in. */
  importable: boolean;
  /** How a record is matched against what is already kept, in words. */
  matched: string;
};

export const KINDS: KindInfo[] = [
  { key: 'places', label: 'Places', file: 'places.csv', importable: true, matched: 'by its full path' },
  { key: 'things', label: 'Things, with their photos and papers', file: 'things.csv', importable: true, matched: 'by name and place' },
  { key: 'recipes', label: 'Recipes', file: 'recipes.csv', importable: true, matched: 'by title and first ingredient' },
  { key: 'meals', label: "The week's meals", file: 'meal-plan.csv', importable: true, matched: 'by day, meal and recipe' },
  { key: 'cooked', label: 'Cooked it: the days each recipe was cooked, with a short note', file: 'recipe-cooked.csv', importable: true, matched: 'by recipe, day and note' },
  { key: 'stepfixes', label: 'Cooking mode: which ingredients a recipe step uses, as you fixed it', file: 'cooking-step-fixes.csv', importable: true, matched: 'by recipe and step' },
  { key: 'cookingplaces', label: 'Cooking mode: your place in the dishes you have open (private to you: only your own download holds them)', file: 'cooking-places.csv', importable: true, matched: 'by recipe' },
  { key: 'grocery', label: 'Grocery list', file: 'grocery-list.csv', importable: true, matched: 'by what it is' },
  { key: 'pantry', label: 'Pantry', file: 'pantry.csv', importable: true, matched: 'by what it is' },
  { key: 'leftovers', label: 'Leftovers: what was cooked, its last day to eat it, and the meals planned for it', file: 'leftovers.csv', importable: true, matched: 'by name and the day it was made' },
  { key: 'preserving', label: 'Canning and preserving: the batches you put up, with where the recipe was from, the seal check, and the note for next year', file: 'preserving.csv', importable: true, matched: 'by what it is, the method and the day it was put up' },
  { key: 'preservingsupplies', label: 'Canning and preserving: the jar sizes you count, with the things that hold your empty jars, lids and rings', file: 'preserving-supplies.csv', importable: true, matched: 'by size' },
  { key: 'allergies', label: 'Allergy watch: the allergens you watch, your own words and swaps, and the day each food was last checked', file: 'allergies.csv', importable: true, matched: 'by allergen and word; a check by food' },
  { key: 'household', label: 'People in the household (for chores)', file: 'household.csv', importable: true, matched: 'by name' },
  { key: 'pets', label: 'Pets, with their weights and photos', file: 'pets.csv', importable: true, matched: 'by name' },
  { key: 'upkeep', label: 'Upkeep jobs, bills, renewals and chores, with when each was done', file: 'upkeep.csv', importable: true, matched: 'by name (and pet)' },
  { key: 'renting', label: 'Renting: the lease, the notes written to the landlord, and the move-in and move-out record with its photos', file: 'lease.csv', importable: true, matched: 'the lease only when none is kept; a room by name; a note by job, day and words' },
  { key: 'routines', label: 'Routines, with their times and steps, and the days each time was finished', file: 'routines.csv', importable: true, matched: 'by name' },
  { key: 'medicines', label: 'Medicines (private to you: only your own download holds them), with who each is for, where it shows in a routine, who it is shared with and the doses taken', file: 'medicines.csv', importable: true, matched: 'by name and who it is for' },
  { key: 'care', label: 'People you care for (private to you: only your own download holds them): who they are, their visits, contacts, papers by name and date, the care log, and who each is shared with', file: 'caring.csv', importable: true, matched: 'a person by name; a visit by day, time and title; a contact by name; a paper by name; a note by when it was written and its words' },
  { key: 'measures', label: 'Your own measures, with their entries (private to you: only your own download holds them)', file: 'measures.csv', importable: true, matched: 'a measure by name; an entry by day and value' },
  { key: 'daycounts', label: 'Day counts: each name and its day', file: 'day-counts.csv', importable: true, matched: 'by name' },
  { key: 'jottings', label: 'Your jottings (private to you: only your own download holds them)', file: 'jottings.csv', importable: true, matched: 'by the words and the day' },
  { key: 'checkups', label: 'Your own checkups (private to you: only your own download holds them)', file: 'checkups.csv', importable: true, matched: 'by name' },
  { key: 'checkins', label: 'Your own daily check-ins (private to you: only your own download holds them)', file: 'check-ins.csv', importable: true, matched: 'by day' },
  { key: 'incidents', label: 'Your own incident log, with what was added to each entry (private to you: only your own download holds it)', file: 'incident-log.csv', importable: true, matched: 'an entry by when it was written and what it says; an addition by when and words' },
  { key: 'manual', label: 'The house manual', file: 'house-manual.csv', importable: true, matched: 'by part and title' },
  { key: 'services', label: 'Home lab: your links, and who sees each', file: 'home-services.csv', importable: true, matched: 'by name and address' },
  { key: 'meters', label: 'Meters: the power, water and gas readings', file: 'meters.csv', importable: true, matched: 'a meter by name and kind; a reading by day and number' },
  { key: 'licenses', label: 'Licenses and permits', file: 'licenses.csv', importable: true, matched: 'by name and holder' },
  { key: 'collection', label: 'The collection: titles, copies and what was watched or read', file: 'collection.csv', importable: true, matched: 'by title and type' },
  { key: 'lists', label: 'Lists of titles: To watch, read or hear, and the ones you made, in their order and whether they are shared', file: 'lists.csv', importable: true, matched: 'a list by its name; a title on it by title and type' },
  { key: 'events', label: 'Calendar events', file: 'events.csv', importable: true, matched: 'by title and day' },
  { key: 'money', label: 'Spending: categories and entries', file: 'money-entries.csv', importable: true, matched: 'by day, amount, label and category' },
  { key: 'stores', label: 'Your stores', file: 'stores.csv', importable: true, matched: 'by name' },
  { key: 'barcodes', label: 'Barcodes taught for groceries', file: 'barcodes.csv', importable: true, matched: 'by barcode' },
  { key: 'prices', label: 'Prices paid', file: 'prices.csv', importable: true, matched: 'by day, price, what and store' },
  { key: 'coupons', label: 'Coupons', file: 'coupons.csv', importable: true, matched: 'by name, store and code' },
  { key: 'projects', label: 'Projects, with their lines, time and costs', file: 'projects.csv', importable: true, matched: 'by name' },
  { key: 'plans', label: 'Plans, with their things to do and photos', file: 'plans.csv', importable: true, matched: 'by name and first day' },
  { key: 'garden', label: 'The garden: plants, harvests, photos and frost dates', file: 'garden.csv', importable: true, matched: 'a plant by its name and place' },
  { key: 'budget', label: 'Income and goals, with the money put toward each, what each is for, and its own cost lines', file: 'money-income.csv', importable: true, matched: 'income by name, amount and how often; goals by name' },
  { key: 'splits', label: 'Splits of bills and purchases: who paid, each share, and what was settled', file: 'splits.csv', importable: true, matched: 'by what it was for, the total and the day' },
  { key: 'pots', label: 'Savings pots, with each line put in or taken out', file: 'money-pots.csv', importable: true, matched: 'a pot by name; a line by day, amount and note' },
  { key: 'holidays', label: 'Holidays: how each finds its day, and what each year kept (guests, cards, gifts, decorations, countdown)', file: 'holidays.csv', importable: true, matched: 'by name; a year by its plan' },
  { key: 'trips', label: 'Outdoor trips: the parts each has on, and what each year kept (bring list, seasons, catch and harvest logs, site booking)', file: 'outdoor-trips.csv', importable: true, matched: 'by name; a year by its plan' },
  { key: 'wishlists', label: 'Wishlists: gifts spotted in a store, with price, store, link, note and the day a sale ends (never a wish for you)', file: 'wishlists.csv', importable: false, matched: '' },
  { key: 'house-wishlist', label: 'House wishlist: what you want for the house, with price, store, link, note, who added it and the day it was bought', file: 'house-wishlist.csv', importable: false, matched: '' },
  { key: 'nutrition', label: 'Nutrition: what you matched each food to, numbers typed from labels, and foods left out of a recipe', file: 'nutrition-foods.csv', importable: false, matched: '' },
  { key: 'tags', label: 'Tags, and what carries them', file: 'tags.csv', importable: true, matched: 'by path; a tag on something by that thing’s name' },
  { key: 'connections', label: 'Servers and accounts you connected (names and addresses only)', file: 'connections.csv', importable: false, matched: '' },
  { key: 'signins', label: 'Sign-ins made for kids and helpers: who each is for, when each ends, what a helper was shared and given, and what outside services a kid may use (never a password)', file: 'sign-ins.csv', importable: false, matched: '' },
  { key: 'settings', label: 'Preferences', file: 'settings.csv', importable: false, matched: '' },
];

/** What is left out of a download, and why. Shown in the README; the tests look for none of it in the zip. */
export const LEFT_OUT: { what: string; why: string }[] = [
  { what: 'Your password', why: 'It is kept only as a scrambled form that cannot be turned back into it, and it is the one thing a download must never carry.' },
  { what: 'Two-step sign-in, passkeys and recovery codes', why: 'They are the keys to your account, so they stay where they were made. Set them up again on the new Life Is.' },
  { what: 'Personal keys (for Siri Shortcuts)', why: 'A key is shown once and only a scrambled form is kept, so there is nothing to write down. Make new keys on the new Life Is.' },
  { what: 'Who is signed in where', why: 'Sign-ins belong to the place they were made.' },
  { what: 'Whether an adult was turned off', why: 'It is about who may sign in to the Life Is it was set on. Turn them off again on the new one if you want to.' },
  { what: 'The key of a media server, a book server or the photo library, an email password, and the assistant’s key', why: 'They are kept locked with a key that stays on this Life Is, so they could not be read anywhere else, and they should not travel in a file. Only the name and address of each is listed.' },
  { what: 'The access address of a bank connection (SimpleFIN)', why: 'It is a key to read your bank accounts, kept locked on this Life Is. Spending entries you brought in from the bank are in money-entries.csv like any other.' },
  { what: 'The link of a calendar you follow, your phone-calendar link, and the link of the shared house manual', why: 'Each link is a key: anyone holding it can use it.' },
  { what: 'Browsers set up for reminders, and the reminder settings (the topic, the addresses reminders are sent to)', why: 'They name where reminders are sent, and belong to this Life Is.' },
  { what: 'Stickers’ codes', why: 'Each printed sticker’s code can belong to one place or thing in one Life Is only. The things themselves are all here.' },
  { what: 'What was last read from outside (the forecast, recall look-ups, followed calendars’ events)', why: 'It is copied from elsewhere, not yours, and is read again when needed.' },
  { what: 'Medicines that another person shared with you', why: 'They belong to the person who keeps them. Your own are here, with the sign-in names of the people each is shared with.' },
  { what: 'Savings pots that another person shared with you', why: 'A shared pot belongs to the person who made it. Your own pots are here, with who each is shared with.' },
  { what: 'Categories of spending that another person shared with you, and their entries', why: 'They belong to the person who made them. Your own entries in them are here, with the category’s name.' },
];

// ==================== CSV ====================

/** Cents as plain dollars for a spreadsheet: 79900 is 799.00. Whole-number arithmetic, so nothing drifts. */
const plainDollars = (cents: number | null): string => (cents === null ? '' : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`);

/**
 * One spreadsheet field: quoted when it holds a comma, a quote or a line break; a leading = + @ (or - before a
 * letter) is defused so Excel doesn't run it. The same rule as the home inventory's (inventory.ts), which keeps
 * its own copy private; a test holds the two to the same answers.
 */
export function csvField(text: string): string {
  const safe = /^[=+@\t\r]|^-[^0-9.]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

type Cell = string | number | null | undefined;
const cellText = (cell: Cell): string => (cell === null || cell === undefined ? '' : String(cell));

/** A table as a CSV file: a byte-order mark so Excel reads it as UTF-8, and CRLF line ends. */
export function csvText(headers: string[], rows: Cell[][]): string {
  return '﻿' + [headers, ...rows].map((row) => row.map((cell) => csvField(cellText(cell))).join(',')).join('\r\n') + '\r\n';
}

// ==================== a zip, with room for pictures ====================

export type ZipFile = { path: string; bytes: Uint8Array };

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());
}
async function deflated(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try { return await through(bytes, new CompressionStream('deflate-raw')); } catch { return null; }
}

const TEXTUAL = /\.(csv|txt|json)$/i;

/**
 * A zip file. Text files are deflated; pictures and papers (which are already packed) are stored as they are,
 * which is also what lets any bytes go in. Names are UTF-8. Nothing here needs a Node module.
 */
export async function makeZip(files: ZipFile[], at: Date): Promise<Uint8Array> {
  if (files.length > MAX_FILES) throw new Problem(422, `A download holds ${MAX_FILES.toLocaleString('en-US')} files at most, and this one would hold ${files.length.toLocaleString('en-US')}.`);
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((Math.max(at.getFullYear(), 1980) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const encoder = new TextEncoder();
  for (const file of files) {
    const name = encoder.encode(file.path);
    const packed = TEXTUAL.test(file.path) ? await deflated(file.bytes) : null;
    const body = packed && packed.length < file.bytes.length ? packed : file.bytes;
    const method = body === file.bytes ? 0 : 8;
    const shared = new DataView(new ArrayBuffer(26));
    shared.setUint16(0, 20, true);
    shared.setUint16(2, 0x0800, true);
    shared.setUint16(4, method, true);
    shared.setUint16(6, time, true);
    shared.setUint16(8, date, true);
    shared.setUint32(10, crc32(file.bytes), true);
    shared.setUint32(14, body.length, true);
    shared.setUint32(18, file.bytes.length, true);
    shared.setUint16(22, name.length, true);
    shared.setUint16(24, 0, true);
    const sharedBytes = new Uint8Array(shared.buffer);
    const local = new Uint8Array(4 + 26 + name.length);
    local.set([0x50, 0x4b, 0x03, 0x04], 0);
    local.set(sharedBytes, 4);
    local.set(name, 30);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(sharedBytes, 6);
    entry.setUint32(42, offset, true);
    directory.push(new Uint8Array(entry.buffer), name);
    parts.push(local, body);
    offset += local.length + body.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...directory, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let place = 0;
  for (const part of all) { out.set(part, place); place += part.length; }
  return out;
}

/** The files inside a zip (stored or deflated). The pages read a zip themselves; this is for the tests and for anywhere else that holds one. */
export async function readZip(bytes: Uint8Array): Promise<ZipFile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Problem(400, "That isn't a zip file");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: ZipFile[] = [];
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Problem(400, 'That zip file is damaged');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const rest = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Problem(400, 'It is packed in a way that is not supported');
    if (!path.endsWith('/')) files.push({ path, bytes: method === 0 ? packed : await through(packed, new DecompressionStream('deflate-raw')) });
    at += 46 + nameLength + rest;
  }
  return files;
}

// ==================== the zip, being made ====================

class Out {
  files: ZipFile[] = [];
  counts = new Map<string, number>();
  /** Every CSV again as rows keyed by column, for everything.json. */
  tables = new Map<string, Record<string, Cell>[]>();
  pictures = 0;
  private used = new Set<string>();
  private encoder = new TextEncoder();

  /** A CSV file. Returns the path it was written at. */
  csv(path: string, headers: string[], rows: Cell[][]): void {
    this.files.push({ path, bytes: this.encoder.encode(csvText(headers, rows)) });
    this.counts.set(path, rows.length);
    this.tables.set(path, rows.map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? null]))));
  }
  /** One JSON file with every table, named by its CSV file without ".csv". The same records as the CSVs. */
  json(): void {
    const tables = Object.fromEntries([...this.tables].map(([path, rows]) => [path.replace(/\.csv$/, ''), rows]));
    this.text('everything.json', JSON.stringify({ format: 'lifeis-everything', version: 1, tables }, null, 2));
  }
  text(path: string, text: string): void { this.files.push({ path, bytes: this.encoder.encode(text) }); }
  /** A picture or paper, in a folder named for what it belongs to. Returns the path it is at. */
  binary(folder: string, name: string, type: string, bytes: Uint8Array): string {
    const ext = EXTENSIONS[type] ?? 'bin';
    let path = `${folder}/${name}.${ext}`;
    for (let n = 2; this.used.has(path.toLowerCase()); n += 1) path = `${folder}/${name}-${n}.${ext}`;
    this.used.add(path.toLowerCase());
    this.files.push({ path, bytes });
    this.pictures += 1;
    return path;
  }
}
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** A name that is safe as a file or folder name anywhere, kept readable. */
const plainName = (name: string) => name.normalize('NFKD').replace(/[^A-Za-z0-9._ -]+/g, '').trim().replace(/\s+/g, '-').replace(/^[.-]+/, '').slice(0, 40);
const slug = (name: string, id: number): string => `${plainName(name) || 'item'}-${id}`;

type R = Record<string, Value>;
const str = (v: Value | undefined): string => (v === null || v === undefined ? '' : String(v));
/** Why a meter's reading is lower than the one before it (meters.ts), as the download says it. */
const RESTART_WORDS: Record<string, string> = { rolled: 'started over', replaced: 'new meter' };
const num = (v: Value | undefined): number | null => (typeof v === 'number' ? v : null);
const yes = (v: Value | undefined): string => (v ? 'yes' : 'no');
const bytesOf = (v: Value | undefined): Uint8Array | null => (v instanceof Uint8Array ? v : null);
const dollars = (v: Value | undefined): string => plainDollars(num(v));
const signedDollars = (v: Value | undefined): string => ((num(v) ?? 0) < 0 ? '-' : '') + plainDollars(Math.abs(num(v) ?? 0));

/**
 * Spells out the household words in the SQL of a download (household.ts). `HOUSE(col)` is a row the person added or any
 * adult did (it takes the place of `col = ?` and keeps its one parameter, the person). `SHOWN(col, just_me)` is the same,
 * but not another adult's just-me row. `SURPRISE(col, end_day)` leaves out a gift for the person themselves until the
 * plan's days are over.
 */
function household(sql: string, reach: number[], owner: number, today: string): string {
  return sql
    .replace(/HOUSE\(([\w.]+)\)/g, (_, col: string) => `(${col} = ? OR ${within(col, reach)})`)
    .replace(/SHOWN\(([\w.]+), ([\w.]+)\)/g, (_, col: string, justMe: string) => `(${col} = ? OR (${justMe} = 0 AND ${within(col, reach)}))`)
    .replace(/SURPRISE\(([\w.]+), ([\w.]+)\)/g, (_, col: string, end: string) => `(${col} IS NULL OR ${col} != ${Math.trunc(owner)} OR ${end} < '${today.replace(/[^0-9-]/g, '')}')`);
}

async function hasTable(q: Queries, table: string): Promise<boolean> {
  return Boolean(await q.get("SELECT 1 AS there FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

/** Preferences that are plain choices (nothing secret), by their name in the database, and what they are called in the download. */
const PLAIN_SETTINGS: Record<string, string> = {
  life_areas: 'Parts of Life Is you chose to show',
  home_hidden_cards: 'Cards hidden on the front page',
  home_card_order: 'The order of cards on the front page',
  home_card_wide: 'The size of cards on the front page',
  lookup_books: 'Look books up from a barcode',
  lookup_groceries: 'Look groceries up from a barcode',
  lookup_titles: 'Look films, music and games up from a barcode',
  lookup_manuals: "Look for owner's manuals at the Internet Archive",
  shopping_currency: 'Money sign',
  shopping_store: 'Shop the grocery list is read by',
  cold_last: 'Cold and frozen food last on the grocery list (0 is off; no line means on)',
  shopping_tax_bp: 'Sales tax rate for the grocery list, in hundredths of a percent (825 is 8.25%)',
  shopping_trip_budget: 'Budget for this shopping trip, in cents',
  shopping_trip_treat: 'Treat money for this shopping trip, in cents (part of the budget)',
  chore_point_cents: 'What a chore point is worth, in cents',
  allowance_paid: 'Allowance paid up to',
  recalls_on: 'Car recall alerts',
  display_name: 'The name Life Is calls you',
  idle_minutes: 'Sign out after being idle, in minutes',
  weather_place: 'Town for the weather',
  medicines_show_names: 'Show medicine names in reminders (1 is yes)',
};

/** The preferences that are left out, in words (a name not listed here is shown as it is). */
const LEFT_SETTINGS: Record<string, string> = {
  assistant: 'the assistant’s settings and key',
  photo_library: 'the photo library’s address and key',
  reminders: 'where your reminders are sent',
  weather_forecast: 'the forecast kept from the last look',
  start_setup: 'what the two-minute start made',
  weekly_question: 'how many weeks the weekly question has gone',
  recalls_checked_at: 'when car recalls were last checked',
  license_lead_: 'how long before each license runs out you are reminded',
  sso_link: 'which sign-in provider account opens yours',
};

/** A server's address without anything that could be a sign-in in it (a name and password in the address, or a key after the ?). */
function plainAddress(address: string): string {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
  } catch { return ''; }
}

/** The weeks a person saved (kept with their settings), read for the download. A week kept before own meal names has none of them. */
async function weekTemplatesOf(q: Queries, owner: number): Promise<{ name: string; meals: { weekday: number; meal: string; meal_name?: string | null; any_time?: boolean; leftover?: boolean; note?: string | null; recipe_title: string | null; title: string | null; servings: number | null }[] }[]> {
  const row = await q.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'week_templates'", [owner]);
  try {
    const list = JSON.parse(row?.value ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((t) => t && typeof t.name === 'string' && Array.isArray(t.meals)) : [];
  } catch { return []; }
}

/** The aisles in the person's own order, from their settings. */
async function ownAisleOrderOf(q: Queries, owner: number): Promise<string[]> {
  const row = await q.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'own_aisle_order'", [owner]);
  try {
    const list = JSON.parse(row?.value ?? 'null') as unknown;
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string') : [];
  } catch { return []; }
}

/** The ingredients a person's fix names, as kept: [{ name, amount }]. */
function fixUses(text: Value | undefined): { name: string; amount: string }[] {
  try {
    const list = JSON.parse(String(text ?? '[]')) as unknown;
    return Array.isArray(list) ? list.filter((u) => u && typeof u.name === 'string').map((u) => ({ name: u.name as string, amount: typeof u.amount === 'string' ? u.amount : '' })) : [];
  } catch { return []; }
}

/** A kept list of positions as "0 2 3". */
function numbersText(text: Value | undefined): string {
  try {
    const list = JSON.parse(String(text ?? '[]')) as unknown;
    return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)).join(' ') : '';
  } catch { return ''; }
}

async function gather(q: Queries, owner: number, today: string, out: Out): Promise<string[]> {
  // The kitchen and the calendar are the household's: the download holds what this person can see (see `household`).
  const reach = await reachOf(q, owner);
  const all = (sql: string, params: Value[] = [owner]) => q.all<R>(household(sql, reach, owner, today), params);
  const missing: string[] = [];

  // ---------- places ----------
  const placeRows = await all('SELECT id, parent_id, name, note, box_state, box_destination, map_cols, map_rows, map_x, map_y, map_w, map_h FROM places WHERE owner_id = ?');
  const paths = placePaths(placeRows.map((p) => ({ id: p.id as number, parent_id: num(p.parent_id), name: str(p.name), note: null })));
  const where = (id: Value | undefined): string => (typeof id === 'number' ? paths.get(id) ?? '' : '');
  const inPlace = new Map((await all('SELECT place_id, COUNT(*) AS n FROM items WHERE owner_id = ? AND place_id IS NOT NULL GROUP BY place_id')).map((r) => [r.place_id as number, r.n as number]));
  out.csv('places.csv', ['Place', 'Note', 'Box packed', 'Box is going to', 'Things in it', 'Map boxes across', 'Map boxes down', 'Map column', 'Map row', 'Map width', 'Map height'],
    placeRows.map((p) => [where(p.id), str(p.note), str(p.box_state), str(p.box_destination), inPlace.get(p.id as number) ?? 0,
      num(p.map_cols) ?? '', num(p.map_rows) ?? '', typeof p.map_x === 'number' ? p.map_x + 1 : '', typeof p.map_y === 'number' ? p.map_y + 1 : '', num(p.map_w) ?? '', num(p.map_h) ?? ''])
      .sort((a, b) => String(a[0]).toLowerCase() < String(b[0]).toLowerCase() ? -1 : 1));

  // ---------- recipes, the week's meals, the grocery list, the pantry ----------
  const recipes = await all('SELECT id, title, description, servings, prep_minutes, cook_minutes, source_url, notes, rating, nutrition, created_at FROM recipes WHERE HOUSE(owner_id) ORDER BY title COLLATE NOCASE, id');
  const recipeTags = await tagsOnto(q, owner, 'recipe', recipes.map((r) => r.id as number));
  const recipeLines = await all('SELECT l.recipe_id, l.part, l.is_heading, l.text FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE HOUSE(r.owner_id) ORDER BY l.recipe_id, l.part, l.sort_order, l.id');
  const prepOf = (column: 'recipe_id' | 'meal_plan_id') =>
    all(`SELECT ${column} AS parent, words, rule, at_time, hours, remind FROM prep_steps WHERE HOUSE(owner_id) AND ${column} IS NOT NULL ORDER BY ${column}, sort_order, id`);
  const prepText = (rows: R[], parent: Value | undefined) => prepAsText(rows.filter((p) => p.parent === parent)
    .map((p) => ({ words: str(p.words), rule: str(p.rule) as PrepRule, at: p.at_time === null || p.at_time === undefined ? null : str(p.at_time), hours: num(p.hours) || null, remind: num(p.remind) !== 0 })));
  const recipePrep = await prepOf('recipe_id');
  const equipment = await all('SELECT e.recipe_id, e.label, e.quantity FROM recipe_equipment e JOIN recipes r ON r.id = e.recipe_id WHERE HOUSE(r.owner_id) ORDER BY e.recipe_id, e.sort_order, e.id');
  const linesOf = (id: Value | undefined) => recipeLines.filter((l) => l.recipe_id === id).map((l) => ({ part: l.part as 'ingredients' | 'steps', text: str(l.text), is_heading: Boolean(l.is_heading) }));
  out.csv('recipes.csv', ['Title', 'Description', 'Servings', 'Prep minutes', 'Cook minutes', 'Tags', 'Ingredients', 'Steps', 'Source address', 'Notes', 'Cooked in', 'Prep reminders', 'Rating', 'Nutrition', 'Added on'],
    recipes.map((r) => [
      str(r.title), str(r.description), str(r.servings), str(r.prep_minutes), str(r.cook_minutes), (recipeTags.get(r.id as number) ?? []).map((t) => t.path).join(', '),
      linesAsText(linesOf(r.id), 'ingredients'), linesAsText(linesOf(r.id), 'steps'), str(r.source_url), str(r.notes),
      equipment.filter((e) => e.recipe_id === r.id).map((e) => (num(e.quantity) !== 1 ? `${str(e.label)} x${str(e.quantity)}` : str(e.label))).join('; '),
      prepText(recipePrep, r.id), str(r.rating), str(r.nutrition), str(r.created_at).slice(0, 10),
    ]));
  if (await hasTable(q, 'tags')) out.csv('tags.csv', ['Tag', 'Used on', 'Name'], await exportRows(q, owner));
  if (await hasTable(q, 'recipe_photos')) {
    for (const p of await all('SELECT r.id, r.title, p.type, p.bytes FROM recipe_photos p JOIN recipes r ON r.id = p.recipe_id WHERE HOUSE(r.owner_id)')) {
      const bytes = bytesOf(p.bytes);
      if (bytes) out.binary('pictures/recipes', slug(str(p.title), p.id as number), str(p.type), bytes);
    }
  }

  const mealPrep = await prepOf('meal_plan_id');
  // "For leftover" and "For leftover made on" name the saved leftover a planned meal is for (see leftovers.csv).
  out.csv('meal-plan.csv', ['Day', 'Meal', 'Recipe', 'Or something else', 'Servings', 'Cooked on', 'Eat at', 'Prep reminders', 'Meal name', 'Any time', 'Leftover', 'Note', 'For leftover', 'For leftover made on'],
    (await all(`SELECT m.id, m.day, m.meal, r.title AS recipe, m.title, m.servings, m.cooked_on, m.eat_time, n.name AS meal_name, m.any_time, m.leftover, m.note, l.label AS for_label, l.made_on AS for_made FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id LEFT JOIN meal_names n ON n.id = m.meal_name_id LEFT JOIN leftovers l ON l.id = m.leftover_id WHERE HOUSE(m.owner_id) ORDER BY m.day, m.id`))
      .map((m) => [str(m.day), str(m.meal), str(m.recipe), str(m.title), str(m.servings), str(m.cooked_on), str(m.eat_time), prepText(mealPrep, m.id), str(m.meal_name), yes(m.any_time), yes(m.leftover), str(m.note), str(m.for_label), str(m.for_made)]));
  // The person's own meal names, with their times and in their order; the weeks they saved; their aisle order; and names offered while typing.
  out.csv('meal-names.csv', ['Meal name', 'Eat at'],
    (await all('SELECT name, eat_time FROM meal_names WHERE HOUSE(owner_id) ORDER BY owner_id = ? DESC, sort_order, id', [owner, owner])).map((n) => [str(n.name), str(n.eat_time)]));
  const savedWeeks: Cell[][] = [];
  for (const week of await weekTemplatesOf(q, owner)) {
    for (const m of week.meals) {
      savedWeeks.push([week.name, m.weekday + 1, str(m.meal), str(m.meal_name), yes(m.any_time ? 1 : 0), str(m.recipe_title), str(m.title), str(m.servings), yes(m.leftover ? 1 : 0), str(m.note)]);
    }
  }
  out.csv('week-templates.csv', ['Week', 'Day of the week', 'Meal', 'Meal name', 'Any time', 'Recipe', 'Or something else', 'Servings', 'Leftover', 'Note'], savedWeeks);
  out.csv('aisle-order.csv', ['Aisle'], (await ownAisleOrderOf(q, owner)).map((a) => [a]));
  // Foods marked taxable or a treat for the shopping trip's tax and treat money.
  out.csv('food-marks.csv', ['Food', 'Taxable', 'Treat', 'Off budget'],
    (await all('SELECT name, taxable, treat, off_budget FROM ingredients WHERE HOUSE(owner_id) AND (taxable = 1 OR treat = 1 OR off_budget = 1) ORDER BY name COLLATE NOCASE, id')).map((f) => [str(f.name), yes(f.taxable), yes(f.treat), yes(f.off_budget)]));
  out.csv('food-suggestions.csv', ['Name'],
    (await q.all<R>('SELECT name FROM food_suggestions WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id', [owner])).map((s) => [str(s.name)]));
  // The days a recipe was cooked, with the short line added each time.
  out.csv('recipe-cooked.csv', ['Recipe', 'Day', 'Note'],
    (await all('SELECT r.title AS recipe, c.day, c.note FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id WHERE HOUSE(r.owner_id) ORDER BY r.title COLLATE NOCASE, r.id, c.day, c.id'))
      .map((c) => [str(c.recipe), str(c.day), str(c.note)]));
  // Cooking mode. A step is told by its words, so a fix comes back to the same step. A place is the person's own.
  out.csv('cooking-step-fixes.csv', ['Recipe', 'Step', 'Ingredient', 'Amount'],
    (await all('SELECT r.title AS recipe, f.step_key, f.uses FROM cooking_step_fixes f JOIN recipes r ON r.id = f.recipe_id WHERE HOUSE(r.owner_id) ORDER BY r.title COLLATE NOCASE, r.id, f.step_key'))
      .flatMap((f) => {
        const uses = fixUses(f.uses);
        return uses.length ? uses.map((u) => [str(f.recipe), str(f.step_key), u.name, u.amount]) : [[str(f.recipe), str(f.step_key), '', '']];
      }));
  out.csv('cooking-places.csv', ['Recipe', 'Step', 'Servings', 'Checked ingredients', 'Checked steps', 'Meal day', 'Meal', 'Saved at'],
    (await all(`SELECT r.title AS recipe, p.step, p.servings, p.checked_ingredients, p.checked_steps, m.day, m.meal, p.client_at
      FROM cooking_places p JOIN recipes r ON r.id = p.recipe_id LEFT JOIN meal_plan m ON m.id = p.meal_plan_id WHERE p.owner_id = ? ORDER BY p.client_at, r.id`))
      .map((p) => [str(p.recipe), str(p.step), str(p.servings), numbersText(p.checked_ingredients), numbersText(p.checked_steps), str(p.day), str(p.meal), new Date(p.client_at as number).toISOString()]));
  out.csv('grocery-list.csv', ['What', 'Amount', 'Unit', 'Notes', 'From the week’s meals', 'Got it', 'Off budget'],
    (await all('SELECT label, quantity, unit, note, from_plan, done, off_budget FROM grocery WHERE HOUSE(owner_id) ORDER BY done, id'))
      .map((g) => [str(g.label), str(g.quantity), str(g.unit), str(g.note), yes(g.from_plan), yes(g.done), yes(g.off_budget)]));
  // Things kept off the list for the next trip, with the day a sale ends when one was typed (a deal from the savings book is read again, not kept).
  out.csv('next-trip.csv', ['What', 'Amount', 'Unit', 'Notes', 'Sale ends'],
    (await all('SELECT label, quantity, unit, note, sale_until FROM next_trip_items WHERE HOUSE(owner_id) ORDER BY id'))
      .map((n) => [str(n.label), str(n.quantity), str(n.unit), str(n.note), str(n.sale_until)]));
  // "Where" is the place as its full path ("Kitchen › Fridge"); food with no place says its older spot. "Older spot" keeps that spot as it was saved.
  // A food kept in more than one batch has one row for each batch, with the same name. "Opened on", "Frozen on" and "Thawed on" are each batch's own.
  out.csv('pantry.csv', ['What', 'Amount', 'Unit', 'Where', 'Use by', 'Running low at', 'Older spot', 'Frozen on', 'Opened on', 'Thawed on'],
    (await all(`SELECT i.name, p.quantity, p.unit, p.location, p.low_at, b.quantity AS bq, COALESCE(b.id, 0) AS bid,
      CASE WHEN b.id IS NULL THEN p.place_id ELSE b.place_id END AS place_id, CASE WHEN b.id IS NULL THEN p.expires_on ELSE b.expires_on END AS expires_on,
      CASE WHEN b.id IS NULL THEN p.frozen_on ELSE b.frozen_on END AS frozen_on, CASE WHEN b.id IS NULL THEN p.opened_on ELSE b.opened_on END AS opened_on,
      CASE WHEN b.id IS NULL THEN p.thawed_on ELSE b.thawed_on END AS thawed_on
      FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id LEFT JOIN pantry_batches b ON b.pantry_id = p.id WHERE HOUSE(p.owner_id) ORDER BY i.name COLLATE NOCASE, p.id, b.id`))
      .map((p) => [str(p.name), str(p.bid ? p.bq : p.quantity), str(p.unit), where(p.place_id) || str(p.location), str(p.expires_on), str(p.low_at), str(p.location), str(p.frozen_on), str(p.opened_on), str(p.thawed_on)]));
  // Canning and preserving: the log of batches. The jars themselves are in pantry.csv; "How many" is what was put up, and "Where" is the place as its full path.
  out.csv('preserving.csv', ['What', 'Method', 'Recipe from', 'Put up on', 'How many', 'Container', 'Size', 'Note', 'Use by', 'Where', 'Seal check', 'Did not seal', 'Ran out on', 'Put up more next year',
    'Jar size used', 'Jars used', 'Lids used', 'Rings used', 'Jars back', 'Rings back', 'Jar thing', 'Ring thing', 'Made in'],
    (await all(`SELECT what, method, source, made_on, count, unit, size, note, use_by, place_id, seal_state, unsealed, ended_on, next_year, supply_size, jars_taken, lids_taken, rings_taken, jars_back, rings_back,
      (SELECT name FROM items WHERE id = jar_item_id) AS jar_thing, (SELECT name FROM items WHERE id = ring_item_id) AS ring_thing, (SELECT name FROM items WHERE id = gear_item_id) AS gear
      FROM preserve_batches WHERE HOUSE(owner_id) ORDER BY made_on, id`))
      .map((b) => [str(b.what), str(b.method), str(b.source), str(b.made_on), str(b.count), str(b.unit), str(b.size), str(b.note), str(b.use_by), where(b.place_id), b.seal_state === 'pending' ? 'waiting' : b.seal_state === 'done' ? 'done' : '', str(b.unsealed || ''), str(b.ended_on), str(b.next_year),
        str(b.supply_size), str(b.jars_taken || ''), str(b.lids_taken || ''), str(b.rings_taken || ''), str(b.jars_back || ''), str(b.rings_back || ''), str(b.jar_thing), str(b.ring_thing), str(b.gear)]));
  // The jar sizes you count: the things that hold the empty jars, lids and rings, by name.
  out.csv('preserving-supplies.csv', ['Size', 'Empty jars', 'Lids', 'Rings'],
    (await all(`SELECT size, (SELECT name FROM items WHERE id = jar_item_id) AS jar, (SELECT name FROM items WHERE id = lid_item_id) AS lid, (SELECT name FROM items WHERE id = ring_item_id) AS ring
      FROM preserve_supplies WHERE HOUSE(owner_id) ORDER BY size COLLATE NOCASE, id`))
      .map((s) => [str(s.size), str(s.jar), str(s.lid), str(s.ring)]));
  // Leftovers: "Where" is the place as its full path. "Food" is the pantry food a leftover counts as (by name); the pantry itself is in pantry.csv.
  out.csv('leftovers.csv', ['What', 'Recipe', 'Portions', 'Made on', 'Eat by', 'Where', 'Counts as food', 'Food', 'Food amount', 'Food unit', 'Closed on', 'Outcome'],
    (await all(`SELECT l.label, r.title AS recipe, l.portions, l.made_on, l.eat_by, l.place_id, l.as_food, i.name AS food, l.food_quantity, l.food_unit, l.closed_on, l.outcome
      FROM leftovers l LEFT JOIN recipes r ON r.id = l.recipe_id LEFT JOIN pantry p ON p.id = l.pantry_id LEFT JOIN ingredients i ON i.id = p.ingredient_id
      WHERE HOUSE(l.owner_id) ORDER BY l.made_on, l.id`))
      .map((l) => [str(l.label), str(l.recipe), str(l.portions), str(l.made_on), str(l.eat_by), where(l.place_id), yes(l.as_food), str(l.food), str(l.food_quantity), str(l.food_unit), str(l.closed_on), str(l.outcome)]));
  // "Price" is what was paid; "Saved" is what was taken off it (the full price is the two together).
  out.csv('prices.csv', ['What', 'Price', 'Amount', 'Unit', 'Shop', 'Day', 'A guess, not a receipt', 'Barcode', 'Saved'],
    (await all('SELECT label, cents, quantity, unit, store, day, assumed, barcode, saved_cents FROM prices WHERE HOUSE(owner_id) ORDER BY day, id'))
      .map((p) => [str(p.label), dollars(p.cents), str(p.quantity), str(p.unit), str(p.store), str(p.day), yes(p.assumed), str(p.barcode), num(p.saved_cents) ? dollars(p.saved_cents) : '']));
  out.csv('coupons.csv', ['Coupon', 'What it is for', 'Dollars off', 'Percent off', 'Shop', 'Code', 'Runs out on', 'Used on', 'Notes', 'From the shop’s savings book', 'Starts on'],
    (await all('SELECT c.label, i.name AS what, c.cents_off, c.percent_off, c.store, c.code, c.expires_on, c.used_on, c.note, c.book, c.starts_on FROM coupons c LEFT JOIN ingredients i ON i.id = c.ingredient_id WHERE HOUSE(c.owner_id) ORDER BY c.id'))
      .map((c) => [str(c.label), str(c.what), dollars(c.cents_off), str(c.percent_off), str(c.store), str(c.code), str(c.expires_on), str(c.used_on), str(c.note), yes(c.book), str(c.starts_on)]));
  // A wish for an adult who signs in is a gift idea: it is never in that adult's own download (the same rule as a holiday gift).
  out.csv('wishlists.csv', ['For', 'Item', 'Price', 'Store', 'Sale ends on', 'Added by', 'Link', 'Note', 'Got on'],
    (await all(`SELECT u.username AS signin, m.name AS member, w.label, w.cents, w.store, w.sale_until, w.link, w.note, w.got_on, a.username AS added FROM wishlist_items w JOIN users a ON a.id = w.owner_id
      LEFT JOIN users u ON u.id = w.for_user LEFT JOIN household_members m ON m.id = w.for_member WHERE HOUSE(w.owner_id) AND (w.for_user IS NULL OR w.for_user != ${Math.trunc(owner)}) ORDER BY w.id`))
      .map((w) => [str(w.signin ?? w.member), str(w.label), dollars(w.cents), str(w.store), str(w.sale_until), str(w.added), str(w.link), str(w.note), str(w.got_on)]));
  // Nutrition: what each food was matched to by hand, and foods left out of a recipe's numbers. The label is one serving's numbers.
  if (await hasTable(q, 'food_nutrition')) {
    const label = (kept: unknown): string => {
      try {
        const l = JSON.parse(String(kept)) as Label;
        return [`${l.serving_quantity}${l.serving_unit ? ` ${l.serving_unit}` : ''} (${l.serving_grams} g)`, ...Object.entries(l.values).map(([key, value]) => `${key} ${value}`)].join('; ');
      } catch { return ''; }
    };
    const matched = (await all('SELECT i.name, f.usda_id, f.label, f.makes_quantity, f.makes_unit, r.title FROM food_nutrition f JOIN ingredients i ON i.id = f.ingredient_id LEFT JOIN recipes r ON r.id = f.recipe_id WHERE HOUSE(f.owner_id) ORDER BY i.name COLLATE NOCASE, f.id'))
      .map((f) => [str(f.name), f.label !== null ? '' : f.title !== null ? str(f.title) : f.usda_id !== null ? foodById(f.usda_id as number)?.name ?? '' : 'Not counted', f.makes_quantity !== null ? `${str(f.makes_quantity)} ${str(f.makes_unit)}`.trim() : '', f.label !== null ? label(f.label) : '', '']);
    const skipped = (await all('SELECT i.name, r.title FROM recipe_nutrition_skips s JOIN recipes r ON r.id = s.recipe_id JOIN ingredients i ON i.id = s.ingredient_id WHERE HOUSE(r.owner_id) ORDER BY r.title COLLATE NOCASE, i.name COLLATE NOCASE'))
      .map((s) => [str(s.name), '', '', '', str(s.title)]);
    out.csv('nutrition-foods.csv', ['Food', 'Counted as', 'The recipe makes', 'From its label (one serving)', 'Left out of this recipe'], [...matched, ...skipped]);
  }
  if (await hasTable(q, 'house_wishes')) {
    out.csv('house-wishlist.csv', ['Item', 'Price', 'Store', 'Link', 'Note', 'Added by', 'Bought on'],
      (await all('SELECT w.label, w.cents, w.store, w.link, w.note, w.bought_on, a.username AS added FROM house_wishes w LEFT JOIN users a ON a.id = w.added_by WHERE HOUSE(w.owner_id) ORDER BY w.id'))
        .map((w) => [str(w.label), dollars(w.cents), str(w.store), str(w.link), str(w.note), str(w.added), str(w.bought_on)]));
  }
  out.csv('stores.csv', ['Store', 'Notes', 'Price adjustment days'],
    (await all('SELECT name, note, adjust_days FROM stores WHERE HOUSE(owner_id) ORDER BY name COLLATE NOCASE, id')).map((s) => [str(s.name), str(s.note), str(s.adjust_days)]));
  // Allergy watch: one row for each allergen watched, word added, swap changed (an empty swap means the built-in one was removed), and food checked.
  {
    const watch = await allergyRows(q, reach);
    const rows: string[][] = [
      ...watch.watch.map((w) => ['Watching', w.allergen, '', str(w.person), '', '']),
      ...watch.words.map((w) => ['Word', w.allergen, w.word, '', '', '']),
      ...watch.swaps.map((w) => ['Swap', w.allergen, w.word, w.swap, '', '']),
      ...watch.checks.map((k) => ['Checked', '', k.name, str(k.allergen_found), k.allergen_checked_on, str(k.allergen_text)]),
    ];
    out.csv('allergies.csv', ['Kind', 'Allergen', 'Word or food', 'Detail', 'Day', 'Text read'], rows);
  }
  if (await hasTable(q, 'trip_receipts')) {
    for (const p of await all('SELECT t.id, t.store, t.day, r.type, r.bytes FROM trip_receipts r JOIN shopping_trips t ON t.id = r.trip_id WHERE t.owner_id = ? ORDER BY t.day, t.id')) {
      const bytes = bytesOf(p.bytes);
      if (bytes) out.binary('pictures/receipts', slug(`${str(p.store)} ${str(p.day)}`, p.id as number), str(p.type), bytes);
    }
  }
  out.csv('barcodes.csv', ['Barcode', 'What it is', 'Product name', 'Size amount', 'Size unit'],
    (await all('SELECT b.barcode, i.name, b.label, b.size_quantity, b.size_unit FROM ingredient_barcodes b JOIN ingredients i ON i.id = b.ingredient_id WHERE HOUSE(b.owner_id) ORDER BY b.barcode'))
      .map((b) => [str(b.barcode), str(b.name), str(b.label), str(b.size_quantity), str(b.size_unit)]));

  // ---------- things ----------
  const kinds = await all('SELECT id, name, icon, unit, activity, ready, safe_for FROM kinds WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id');
  const fields = await all('SELECT f.id, f.kind_id, f.name, f.type, f.unit, f.choices, f.shown_for FROM kind_fields f JOIN kinds k ON k.id = f.kind_id WHERE k.owner_id = ? ORDER BY f.kind_id, f.sort_order, f.id');
  const kindRows: Cell[][] = [];
  for (const k of kinds) {
    const mine = fields.filter((f) => f.kind_id === k.id);
    const choices = (f: R) => { try { return (JSON.parse(str(f.choices) || '[]') as string[]).join('; '); } catch { return ''; } };
    const extra = [str(k.ready), k.safe_for ? 'yes' : ''];
    if (mine.length === 0) kindRows.push([str(k.name), str(k.icon), str(k.unit), str(k.activity), '', '', '', '', ...extra, '']);
    for (const f of mine) kindRows.push([str(k.name), str(k.icon), str(k.unit), str(k.activity), str(f.name), str(f.type), str(f.unit), choices(f), ...extra, str(f.shown_for)]);
  }
  out.csv('kinds.csv', ['Kind', 'Icon', 'Usual unit', 'For activity', 'Field', 'Field is', 'Field unit', 'Choices', 'Ready-made key', 'Safe for', 'Field shown when'], kindRows);

  const items = await all(`SELECT i.id, i.name, i.kind_id, k.name AS kind, i.quantity, i.unit, i.place_id, i.low_at, i.note, i.barcode, i.model, i.serial,
      i.bought_on, i.bought_at, i.price_cents, i.value_cents, i.warranty_until, i.battery_size, i.battery_count,
      i.asset_no, i.insured, i.gone_on, i.gone_how, i.gone_to, i.gone_cents
    FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? ORDER BY i.name COLLATE NOCASE, i.id`);
  const values = new Map<string, string>();
  for (const v of await all('SELECT v.item_id, v.field_id, v.value FROM item_values v JOIN items i ON i.id = v.item_id WHERE i.owner_id = ?')) values.set(`${v.item_id}:${v.field_id}`, str(v.value));
  const doing = new Map<number, string[]>();
  for (const a of await all('SELECT a.item_id, a.activity FROM item_activities a JOIN items i ON i.id = a.item_id WHERE i.owner_id = ? ORDER BY a.activity COLLATE NOCASE')) {
    doing.set(a.item_id as number, [...(doing.get(a.item_id as number) ?? []), str(a.activity)]);
  }
  const fieldColumns = fields.map((f) => ({ field: f, heading: `${str(kinds.find((k) => k.id === f.kind_id)?.name)}: ${str(f.name)}` }));
  const photoPath = new Map<number, string>();
  for (const p of await all('SELECT p.item_id, p.type, p.bytes, i.name FROM item_photos p JOIN items i ON i.id = p.item_id WHERE i.owner_id = ?')) {
    const bytes = bytesOf(p.bytes);
    if (bytes) photoPath.set(p.item_id as number, out.binary('pictures/things', slug(str(p.name), p.item_id as number), str(p.type), bytes));
  }
  // A private thing (a gun, ammunition) is shared only with the people chosen for it, by sign-in name.
  const sharedItems = new Map<number, string[]>();
  for (const s of await all('SELECT s.item_id, u.username FROM item_shares s JOIN items i ON i.id = s.item_id JOIN users u ON u.id = s.user_id WHERE i.owner_id = ? ORDER BY u.username')) {
    sharedItems.set(s.item_id as number, [...(sharedItems.get(s.item_id as number) ?? []), str(s.username)]);
  }
  const shownValue = (f: R, stored: string | undefined) => (stored === undefined ? '' : f.type === 'yesno' ? (stored === '1' ? 'yes' : 'no') : stored);
  out.csv('things.csv',
    ['Name', 'Kind', 'Place', 'Amount', 'Unit', 'Running low at', 'Notes', 'For activities', 'Barcode', 'Make or model', 'Serial number', 'Bought on', 'Bought at', 'Cost', 'Worth now', 'Warranty until', 'Photo file',
      'Battery size', 'Battery count', 'Asset number', 'Insured', 'No longer have', 'Gone on', 'Gone to', 'Gone price', 'Shared with', ...fieldColumns.map((c) => c.heading)],
    items.map((i) => [
      str(i.name), str(i.kind), where(i.place_id), str(i.quantity), str(i.unit), str(i.low_at), str(i.note), (doing.get(i.id as number) ?? []).join('; '), str(i.barcode),
      str(i.model), str(i.serial), str(i.bought_on), str(i.bought_at), dollars(i.price_cents), dollars(i.value_cents), str(i.warranty_until), photoPath.get(i.id as number) ?? '',
      str(i.battery_size), str(i.battery_count), assetLabel(num(i.asset_no) ?? 0), i.insured ? 'yes' : 'no', str(i.gone_how), str(i.gone_on), str(i.gone_to), dollars(i.gone_cents), (sharedItems.get(i.id as number) ?? []).join('; '),
      ...fieldColumns.map((c) => (c.field.kind_id === i.kind_id ? shownValue(c.field, values.get(`${i.id}:${c.field.id}`)) : '')),
    ]));
  const itemName = new Map(items.map((i) => [i.id as number, i]));
  const paperRows: Cell[][] = [];
  const documents = await all('SELECT d.id, d.item_id, d.kind, d.name, d.type, d.bytes FROM item_documents d JOIN items i ON i.id = d.item_id WHERE i.owner_id = ? ORDER BY d.item_id, d.id');
  for (const d of documents) {
    const thing = itemName.get(d.item_id as number)!;
    const bytes = bytesOf(d.bytes);
    if (!bytes) continue;
    const file = out.binary(`papers/${slug(str(thing.name), thing.id as number)}`, plainName(str(d.name)) || 'paper', str(d.type), bytes);
    paperRows.push([str(thing.name), where(thing.place_id), str(d.kind), str(d.name), file]);
  }
  out.csv('thing-papers.csv', ['Thing', 'Place', 'Kind of paper', 'Name', 'File'], paperRows);
  const ownRows: Cell[][] = [];
  for (const f of await all('SELECT f.item_id, f.name, f.value FROM item_fields f JOIN items i ON i.id = f.item_id WHERE i.owner_id = ? ORDER BY f.item_id, f.sort_order, f.id')) {
    const thing = itemName.get(f.item_id as number)!;
    ownRows.push([str(thing.name), where(thing.place_id), str(f.name), str(f.value)]);
  }
  out.csv('thing-own-fields.csv', ['Thing', 'Place', 'Field', 'Value'], ownRows);
  out.csv('thing-manuals.csv', ['Thing', 'Place', 'Manual', 'Link'],
    (await all('SELECT m.item_id, m.archive_id, m.title FROM item_manuals m JOIN items i ON i.id = m.item_id JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND k.guard IS NULL ORDER BY m.item_id'))
      .filter((m) => manualId(m.archive_id)).map((m) => { const t = itemName.get(m.item_id as number)!; return [str(t.name), where(t.place_id), str(m.title), manualLink(str(m.archive_id))]; }));
  // "Safe for" answers. Only a yes or a no is kept: a use with no row is "not sure", and comes back that way.
  out.csv('thing-safe-for.csv', ['Thing', 'Place', 'Use', 'Answer', 'Highest temperature (F)', 'Stoves', 'Note'],
    (await all('SELECT s.item_id, s.use, s.answer, s.max_temp_f, s.stoves, s.note FROM item_safe_for s JOIN items i ON i.id = s.item_id WHERE i.owner_id = ? ORDER BY s.item_id, s.use'))
      .map((a) => { const t = itemName.get(a.item_id as number)!; return [str(t.name), where(t.place_id), str(a.use), str(a.answer), str(a.max_temp_f), str(a.stoves).replaceAll(',', '; '), str(a.note)]; }));
  const piecesChecked = new Map<number, { on: Value | undefined; missing: Value | undefined }>();
  for (const c of await all('SELECT id, pieces_checked_on, pieces_checked_missing FROM items WHERE owner_id = ? AND pieces_checked_on IS NOT NULL')) {
    piecesChecked.set(c.id as number, { on: c.pieces_checked_on, missing: c.pieces_checked_missing });
  }
  out.csv('thing-pieces.csv', ['Thing', 'Place', 'Piece', 'How many', 'Where it is kept', 'State', 'Replace every', 'Replace every (unit)', 'Last checked', 'Missing at last check'],
    (await all('SELECT p.item_id, p.name, p.quantity, p.place, p.state, p.every_n, p.every_unit FROM item_pieces p JOIN items i ON i.id = p.item_id WHERE i.owner_id = ? ORDER BY p.item_id, p.sort_order, p.id'))
      .map((p) => {
        const t = itemName.get(p.item_id as number)!;
        return [str(t.name), where(t.place_id), str(p.name), str(p.quantity), str(p.place), str(p.state), str(p.every_n), str(p.every_unit), str(piecesChecked.get(p.item_id as number)?.on), str(piecesChecked.get(p.item_id as number)?.missing)];
      }));
  out.csv('thing-links.csv', ['From', 'From place', 'Link', 'To', 'To place'],
    (await all("SELECT l.from_thing_id, l.to_thing_id, l.kind FROM thing_links l JOIN items a ON a.id = l.from_thing_id JOIN items b ON b.id = l.to_thing_id WHERE l.owner_id = ? AND a.owner_id = ? AND b.owner_id = ? ORDER BY l.id", [owner, owner, owner]))
      .flatMap((l) => {
        const a = itemName.get(l.from_thing_id as number);
        const b = itemName.get(l.to_thing_id as number);
        return a && b ? [[str(a.name), where(a.place_id), str(l.kind), str(b.name), where(b.place_id)]] : [];
      }));
  out.csv('thing-history.csv', ['Thing', 'Place now', 'What happened', 'Day', 'From', 'To', 'For project', 'For job', 'For activity', 'Notes'],
    (await all("SELECT h.item_id, h.what, h.day, h.from_place, h.to_place, h.project, h.job, h.activity, h.note FROM item_history h JOIN items i ON i.id = h.item_id WHERE h.owner_id = ? AND i.owner_id = ? ORDER BY h.item_id, h.day, h.id", [owner, owner]))
      .map((h) => { const t = itemName.get(h.item_id as number)!; return [str(t.name), where(t.place_id), str(h.what), str(h.day), str(h.from_place), str(h.to_place), str(h.project), str(h.job), str(h.activity), str(h.note)]; }));

  // ---------- upkeep ----------
  const readingOf = new Map<string, number>();
  for (const r of await all('SELECT item_id, job_id, value FROM readings WHERE owner_id = ? ORDER BY day, id')) {
    if (r.item_id !== null) readingOf.set(`i${r.item_id}`, r.value as number);
    if (r.job_id !== null) readingOf.set(`j${r.job_id}`, r.value as number);
  }
  const done = await all(`SELECT d.job_id, d.day, d.reading, d.minutes, d.cost_cents, d.points, d.note, d.turn_of, COALESCE(d.done_name, u.username) AS who
    FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id LEFT JOIN users u ON u.id = d.done_by WHERE j.owner_id = ? ORDER BY d.job_id, d.day, d.id`);
  const tools = await all('SELECT t.job_id, i.name FROM upkeep_tools t JOIN items i ON i.id = t.item_id JOIN upkeep_jobs j ON j.id = t.job_id WHERE j.owner_id = ? ORDER BY t.job_id, t.sort_order');
  const supplies = await all('SELECT s.job_id, i.name, s.quantity, s.unit FROM upkeep_supplies s JOIN items i ON i.id = s.item_id JOIN upkeep_jobs j ON j.id = s.job_id WHERE j.owner_id = ? ORDER BY s.job_id, s.sort_order, s.id');
  const jobs = await all(`SELECT j.*, it.name AS thing, it.place_id AS thing_place, p.name AS pet, u.username AS signin, m.name AS member
    FROM upkeep_jobs j LEFT JOIN items it ON it.id = j.item_id LEFT JOIN pets p ON p.id = j.pet_id LEFT JOIN users u ON u.id = j.assigned_to
    LEFT JOIN household_members m ON m.id = j.assigned_member WHERE j.owner_id = ? ORDER BY j.name COLLATE NOCASE, j.id`);
  const jobName = new Map(jobs.map((j) => [j.id as number, j]));
  // The people a chore takes turns between, by name, in order. A sign-in says so, as a household member can have the same name.
  const turnNames = new Map<string, string>();
  for (const key of new Set([...jobs.flatMap((j) => turnKeys(j.turns as string | null)), ...done.map((d) => str(d.turn_of)).filter(Boolean)])) {
    const found = await q.get<{ name: string }>(key.startsWith('m') ? 'SELECT name FROM household_members WHERE id = ?' : 'SELECT username AS name FROM users WHERE id = ?', [Number(key.slice(1))]);
    if (found) turnNames.set(key, key.startsWith('u') ? `${found.name}${SIGN_IN}` : found.name);
  }
  out.csv('upkeep.csv',
    ['Job', 'Kind', 'Activity', 'For this thing', 'Its place', 'For this pet', 'Repeats every', 'Repeats every (unit)', 'Or every (miles, hours)', 'Counted in', 'First due', 'Last done', 'Next due', 'Amount', 'Points', 'Pays by itself', 'Assigned to (sign-in)', 'Assigned to (household)', 'Steps', 'Notes', 'Tools', 'Supplies', 'The landlord’s job', 'Asked the landlord on', 'Fixed on', 'Made on', 'Takes turns', 'Turn given by hand on'],
    jobs.map((j) => {
      const mine = done.filter((d) => d.job_id === j.id);
      const last = mine.length ? { day: str(mine[mine.length - 1]!.day), reading: num(mine[mine.length - 1]!.reading) } : null;
      const latest = readingOf.get(j.item_id !== null ? `i${j.item_id}` : `j${j.id}`) ?? null;
      let next = '';
      try { next = dueOf(j as unknown as Parameters<typeof dueOf>[0], last, latest, today).next_day ?? ''; } catch { next = ''; }
      return [
        str(j.name), str(j.kind), str(j.activity), str(j.thing), where(j.thing_place), str(j.pet), str(j.every_n), str(j.every_unit), str(j.every_reading), str(j.reading_unit),
        str(j.first_due), last?.day ?? '', next, dollars(j.amount_cents), str(j.points), yes(j.autopay), str(j.signin), str(j.member), str(j.steps), str(j.note),
        tools.filter((t) => t.job_id === j.id).map((t) => str(t.name)).join('; '),
        supplies.filter((s) => s.job_id === j.id).map((s) => `${str(s.name)} | ${str(s.quantity)} | ${str(s.unit)}`).join('\n'),
        yes(j.landlord), str(j.asked_on), str(j.fixed_on), str(j.made_on),
        turnKeys(j.turns as string | null).map((k) => turnNames.get(k)).filter(Boolean).join('; '), str(j.turn_from),
      ];
    }));
  out.csv('upkeep-history.csv', ['Job', 'For this pet', 'Done on', 'Done by', 'Reading', 'Minutes', 'Cost', 'Points', 'Notes', 'Whose turn it was'],
    done.map((d) => { const j = jobName.get(d.job_id as number)!; return [str(j.name), str(j.pet), str(d.day), str(d.who), str(d.reading), str(d.minutes), dollars(d.cost_cents), str(d.points), str(d.note), turnNames.get(str(d.turn_of)) ?? '']; }));
  const earned = new Map((await all(`SELECT d.done_member AS id, COUNT(*) AS n, COALESCE(SUM(d.points), 0) AS points FROM upkeep_done d
    JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ? AND d.done_member IS NOT NULL GROUP BY d.done_member`)).map((r) => [r.id as number, r]));
  out.csv('household.csv', ['Name', 'Chores done', 'Points earned', 'Shared by the whole household'],
    (await all('SELECT id, name, shared FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id')).map((m) => [str(m.name), str(earned.get(m.id as number)?.n ?? 0), str(earned.get(m.id as number)?.points ?? 0), num(m.shared) === 1 ? 'Yes' : 'No']));

  // ---------- routines ----------
  const routineRows = await all('SELECT r.id, r.name, r.kind, r.cycle_length, r.points, r.note, u.username AS signin, m.name AS member, p.name AS pet FROM routines r LEFT JOIN users u ON u.id = r.for_user LEFT JOIN household_members m ON m.id = r.for_member LEFT JOIN pets p ON p.id = r.for_pet WHERE r.owner_id = ? ORDER BY r.sort_order, r.id');
  const routineSteps = await all(`SELECT t.routine_id, t.name AS time_name, t.at_time, s.words, s.rule, s.weekdays, s.night, s.every_days, s.every_from, i.name AS thing, s.wait_seconds, s.sets, s.reps, s.weight, s.weight_unit, s.minutes, s.distance, s.distance_unit
    FROM routine_steps s JOIN routine_times t ON t.id = s.time_id JOIN routines r ON r.id = t.routine_id LEFT JOIN items i ON i.id = s.item_id
    WHERE r.owner_id = ? AND s.medicine_id IS NULL ORDER BY r.sort_order, r.id, t.sort_order, t.id, s.sort_order, s.id`);
  const routineById = new Map(routineRows.map((r) => [r.id as number, r]));
  out.csv('routines.csv', ['Routine', 'For (sign-in)', 'For (household)', 'For (pet)', 'Cycle nights', 'Points', 'Notes', 'Time', 'At', 'Step', 'Days', 'Thing', 'Wait (seconds)', 'Kind', 'Sets', 'Reps', 'Weight', 'Weight unit', 'Minutes', 'Distance', 'Distance unit'],
    routineSteps.map((s) => {
      const r = routineById.get(s.routine_id as number)!;
      const weekdays = str(s.weekdays).split(',').map(Number).filter((n) => n >= 1 && n <= 7);
      return [str(r.name), str(r.signin), str(r.member), str(r.pet), str(r.cycle_length), str(r.points), str(r.note), str(s.time_name), str(s.at_time), str(s.words),
        daysAsText({ rule: s.every_days && s.every_from ? 'every' : str(s.rule) as StepRule, weekdays, night: num(s.night), every: num(s.every_days), start: str(s.every_from) || null }), str(s.thing), str(s.wait_seconds),
        str(r.kind) === 'workout' ? 'workout' : '', str(s.sets), str(s.reps), str(s.weight), str(s.weight_unit), str(s.minutes), str(s.distance), str(s.distance_unit)];
    }));
  out.csv('routine-history.csv', ['Routine', 'Time', 'Day finished', 'Night of the cycle', 'Points'],
    (await all(`SELECT r.name, t.name AS time_name, f.day, f.night, f.points FROM routine_finished f JOIN routine_times t ON t.id = f.time_id JOIN routines r ON r.id = t.routine_id
      WHERE r.owner_id = ? ORDER BY r.id, t.id, f.day`)).map((f) => [str(f.name), str(f.time_name), str(f.day), str(f.night), str(f.points)]));

  // Each tick of each step: the day, when and by whom, and the numbers a workout step was done with (what "last time" reads from).
  out.csv('routine-ticks.csv', ['Routine', 'Time', 'Step', 'Day', 'Ticked at', 'By (sign-in)', 'Sets', 'Reps', 'Weight', 'Weight unit', 'Minutes', 'Distance', 'Distance unit'],
    (await all(`SELECT r.name, t.name AS time_name, s.words, k.day, k.ticked_at, u.username AS by_name, k.sets, k.reps, k.weight, k.weight_unit, k.minutes, k.distance, k.distance_unit
      FROM routine_ticks k JOIN routine_steps s ON s.id = k.step_id JOIN routine_times t ON t.id = s.time_id JOIN routines r ON r.id = t.routine_id LEFT JOIN users u ON u.id = k.by_user
      WHERE r.owner_id = ? AND s.medicine_id IS NULL ORDER BY r.id, t.id, s.id, k.day`)).map((k) => [str(k.name), str(k.time_name), str(k.words), str(k.day), str(k.ticked_at), str(k.by_name), str(k.sets), str(k.reps), str(k.weight),
      str(k.weight_unit), str(k.minutes), str(k.distance), str(k.distance_unit)]));

  out.csv('day-counts.csv', ['Name', 'Day', 'Just me'],
    (await all('SELECT name, day, just_me FROM day_counters WHERE SHOWN(owner_id, just_me) ORDER BY day, id')).map((r) => [str(r.name), str(r.day), yes(r.just_me)]));

  // ---------- jottings: the person's own, never anyone else's ----------
  // What each jotting is tied to goes by name ("Project: Fix the gate"), so it can be tied again when brought back in.
  const tieNames = new Map((await tieTargets(q, owner)).map((t) => [`${t.kind} ${t.id}`, `${TIE_WORDS[t.kind]}: ${t.title}`]));
  const tiedTo = new Map<number, string[]>();
  for (const t of await all('SELECT t.jotting_id, t.kind, t.target_id FROM jotting_ties t JOIN jottings j ON j.id = t.jotting_id WHERE j.owner_id = ? AND t.tied = 1 ORDER BY t.id')) {
    const name = tieNames.get(`${str(t.kind)} ${t.target_id as number}`);
    if (name) tiedTo.set(t.jotting_id as number, [...(tiedTo.get(t.jotting_id as number) ?? []), name]);
  }
  out.csv('jottings.csv', ['Jotting', 'Day', 'Checked off', 'Tied to'],
    (await all('SELECT id, text, created_at, done FROM jottings WHERE owner_id = ? ORDER BY id')).map((j) => [str(j.text), str(String(j.created_at).slice(0, 10)), yes(j.done), (tiedTo.get(j.id as number) ?? []).join('; ')]));

  // ---------- measures: the person's own, never anyone else's ----------
  const measureRows = await all('SELECT id, name, unit, target FROM measures WHERE owner_id = ? ORDER BY sort_order, id');
  const measureEntries = await all('SELECT e.measure_id, e.day, e.value FROM measure_entries e JOIN measures m ON m.id = e.measure_id WHERE m.owner_id = ? ORDER BY m.id, e.day, e.id');
  const entriesOf = new Map<number, typeof measureEntries>();
  for (const e of measureEntries) entriesOf.set(e.measure_id as number, [...(entriesOf.get(e.measure_id as number) ?? []), e]);
  out.csv('measures.csv', ['Measure', 'Unit', 'Target', 'Day', 'Value'],
    measureRows.flatMap((m) => {
      const es = entriesOf.get(m.id as number) ?? [];
      return es.length ? es.map((e) => [str(m.name), str(m.unit), str(m.target), str(e.day), str(e.value)]) : [[str(m.name), str(m.unit), str(m.target), '', '']];
    }));

  // ---------- meters: the household's ----------
  if (await hasTable(q, 'meters')) {
    // Every meter with its readings, oldest first; one with none has a row of its own.
    out.csv('meters.csv', ['Meter', 'Kind', 'Unit', 'Day', 'Reading', 'What happened', 'Highest number on the dial'],
      (await all('SELECT m.name, m.kind, m.unit, r.day, r.value, r.restart, r.top FROM meters m LEFT JOIN meter_readings r ON r.meter_id = m.id WHERE HOUSE(m.owner_id) ORDER BY m.id, r.day, r.id'))
        .map((r) => [str(r.name), str(r.kind), str(r.unit), str(r.day), str(r.value), RESTART_WORDS[str(r.restart)] ?? '', typeof r.top === 'number' ? r.top - 1 : '']));
  }

  // ---------- checkups, check-ins and the incident log: the person's own, never anyone else's ----------
  out.csv('checkups.csv', ['Checkup', 'Every', 'Unit', 'Last done', 'Next due', 'Note', 'Cost (cents)'],
    (await all('SELECT name, every_n, every_unit, last_on, note, cost_cents FROM checkups WHERE owner_id = ? ORDER BY id')).map((c) => [str(c.name), str(c.every_n), str(c.every_unit), str(c.last_on),
      c.last_on ? addInterval(c.last_on as string, c.every_n as number, c.every_unit as EveryUnit) : '', str(c.note), str(c.cost_cents)]));
  out.csv('check-ins.csv', ['Day', 'Sleep (hours)', 'Water (glasses)', 'Energy (1 to 5)', 'Line'],
    (await all('SELECT day, sleep_hours, water, energy, line FROM checkins WHERE owner_id = ? ORDER BY day')).map((k) => [str(k.day), str(k.sleep_hours), str(k.water), str(k.energy), str(k.line)]));
  const incidentRows = await all('SELECT id, happened_on, happened_time, what, who, kept, written_at FROM incidents WHERE owner_id = ? ORDER BY happened_on, happened_time, id');
  const additionRows = await all('SELECT a.incident_id, a.words, a.written_at FROM incident_additions a JOIN incidents i ON i.id = a.incident_id WHERE i.owner_id = ? ORDER BY a.written_at, a.id');
  out.csv('incident-log.csv', ['Written at', 'Day', 'Time', 'What happened', 'Who was there', 'What was kept', 'Added at', 'Added words'],
    incidentRows.flatMap((i) => {
      const base = [str(i.written_at), str(i.happened_on), str(i.happened_time), str(i.what), str(i.who), str(i.kept)];
      return [[...base, '', ''], ...additionRows.filter((a) => a.incident_id === i.id).map((a) => [...base, str(a.written_at), str(a.words)])];
    }));

  // ---------- pets ----------
  const pets = await all('SELECT id, name, species, breed, born_on, microchip, vet_name, vet_phone, food, note, photo_type, photo, shared FROM pets WHERE (owner_id = ? OR shared = 1) ORDER BY name COLLATE NOCASE, id');
  const petPhoto = new Map<number, string>();
  for (const p of pets) {
    const bytes = bytesOf(p.photo);
    if (bytes && p.photo_type) petPhoto.set(p.id as number, out.binary('pictures/pets', slug(str(p.name), p.id as number), str(p.photo_type), bytes));
  }
  out.csv('pets.csv', ['Name', 'Kind of animal', 'Breed', 'Born on', 'Microchip number', 'Vet', 'Vet phone', 'Food', 'Notes', 'Photo file', 'Shared by the whole household'],
    pets.map((p) => [str(p.name), str(p.species), str(p.breed), str(p.born_on), str(p.microchip), str(p.vet_name), str(p.vet_phone), str(p.food), str(p.note), petPhoto.get(p.id as number) ?? '', num(p.shared) === 1 ? 'Yes' : 'No']));
  out.csv('pet-weights.csv', ['Pet', 'Day', 'Weight', 'Unit'],
    (await all('SELECT p.name, w.day, w.value, w.unit FROM pet_weights w JOIN pets p ON p.id = w.pet_id WHERE (p.owner_id = ? OR p.shared = 1) ORDER BY p.id, w.day, w.id')).map((w) => [str(w.name), str(w.day), str(w.value), str(w.unit)]));

  // ---------- medicines: the person's own, never anyone else's ----------
  const medRows = await all(`SELECT m.id, m.name, m.dose, m.when_taken, m.left_count, m.per_dose, m.fill_size, m.prescriber_name, m.prescriber_phone, m.pharmacy_name, m.pharmacy_phone, m.reason, m.note, m.photo_type, m.photo, pt.name AS pet, hm.name AS member
    FROM medicines m LEFT JOIN pets pt ON pt.id = m.for_pet LEFT JOIN household_members hm ON hm.id = m.for_member WHERE m.owner_id = ? ORDER BY m.sort_order, m.id`);
  const medPlaces = await all(`SELECT s.medicine_id, r.name AS routine, t.name AS time FROM routine_steps s JOIN routine_times t ON t.id = s.time_id JOIN routines r ON r.id = t.routine_id JOIN medicines m ON m.id = s.medicine_id
    WHERE m.owner_id = ? ORDER BY s.medicine_id, r.sort_order, r.id, t.sort_order, t.id`);
  const medShared = await all(`SELECT x.medicine_id, u.username FROM medicine_shares x JOIN users u ON u.id = x.user_id JOIN medicines m ON m.id = x.medicine_id WHERE m.owner_id = ? ORDER BY u.username`);
  const medPhoto = new Map<number, string>();
  for (const m of medRows) {
    const bytes = bytesOf(m.photo);
    if (bytes && m.photo_type) medPhoto.set(m.id as number, out.binary('pictures/medicines', slug(str(m.name), m.id as number), str(m.photo_type), bytes));
  }
  out.csv('medicines.csv', ['Medicine', 'For (pet)', 'For (household)', 'Dose', 'When taken', 'Left', 'Used each dose', 'A refill adds', 'Prescriber', 'Prescriber phone', 'Pharmacy', 'Pharmacy phone', 'What it is for', 'Notes', 'Shown in (routine > time)', 'Shared with (sign-in)', 'Photo file'],
    medRows.map((m) => [str(m.name), str(m.pet), str(m.member), str(m.dose), str(m.when_taken), str(m.left_count), str(m.per_dose), str(m.fill_size), str(m.prescriber_name), str(m.prescriber_phone), str(m.pharmacy_name), str(m.pharmacy_phone),
      str(m.reason), str(m.note), medPlaces.filter((p) => p.medicine_id === m.id).map((p) => `${str(p.routine)} > ${str(p.time)}`).join('; '),
      medShared.filter((p) => p.medicine_id === m.id).map((p) => str(p.username)).join('; '), medPhoto.get(m.id as number) ?? '']));
  out.csv('medicine-doses.csv', ['Medicine', 'For (pet)', 'For (household)', 'Routine', 'Time', 'Day', 'Taken at', 'By (sign-in)'],
    (await all(`SELECT m.name, pt.name AS pet, hm.name AS member, r.name AS routine, t.name AS time, k.day, k.ticked_at, u.username AS by_name
      FROM routine_ticks k JOIN routine_steps s ON s.id = k.step_id JOIN medicines m ON m.id = s.medicine_id JOIN routine_times t ON t.id = s.time_id JOIN routines r ON r.id = t.routine_id
      LEFT JOIN pets pt ON pt.id = m.for_pet LEFT JOIN household_members hm ON hm.id = m.for_member LEFT JOIN users u ON u.id = k.by_user
      WHERE m.owner_id = ? ORDER BY m.id, k.day, k.step_id`)).map((k) => [str(k.name), str(k.pet), str(k.member), str(k.routine), str(k.time), str(k.day), str(k.ticked_at), str(k.by_name)]));

  // ---------- caring for a parent: the person's own, shared only with the people they chose ----------
  const careRows = await all('SELECT c.id, hm.name, c.relation, c.emergency, c.note FROM care_people c JOIN household_members hm ON hm.id = c.member_id WHERE c.owner_id = ? ORDER BY hm.name COLLATE NOCASE, c.id');
  const careShared = await all('SELECT s.care_id, u.username FROM care_shares s JOIN users u ON u.id = s.user_id JOIN care_people c ON c.id = s.care_id WHERE c.owner_id = ? ORDER BY u.username');
  const careVisits = await all('SELECT v.care_id, v.kind, v.title, v.day, v.time, v.place, v.driver, v.note FROM care_visits v JOIN care_people c ON c.id = v.care_id WHERE c.owner_id = ? ORDER BY v.day, v.time, v.id');
  const careContacts = await all('SELECT k.care_id, k.name, k.role, k.phone, k.note FROM care_contacts k JOIN care_people c ON c.id = k.care_id WHERE c.owner_id = ? ORDER BY k.id');
  const carePapers = await all('SELECT p.care_id, p.name, p.held_on, p.where_kept, p.note FROM care_papers p JOIN care_people c ON c.id = p.care_id WHERE c.owner_id = ? ORDER BY p.id');
  const careNotes = await all('SELECT l.care_id, l.day, l.words, l.written_at, u.username AS by_name FROM care_log l JOIN care_people c ON c.id = l.care_id LEFT JOIN users u ON u.id = l.author_id WHERE c.owner_id = ? ORDER BY l.day, l.written_at, l.id');
  out.csv('caring.csv', ['Person', 'Part', 'Title', 'Day', 'Time', 'Kind', 'Who', 'Phone', 'Place', 'Note', 'Words', 'Written at', 'Shared with (sign-in)'],
    careRows.flatMap((c) => {
      const who = [str(c.name)];
      return [
        [...who, 'person', str(c.relation), '', '', '', '', '', '', str(c.note), str(c.emergency), '', careShared.filter((x) => x.care_id === c.id).map((x) => str(x.username)).join('; ')],
        ...careVisits.filter((v) => v.care_id === c.id).map((v) => [...who, 'visit', str(v.title), str(v.day), str(v.time), str(v.kind), str(v.driver), '', str(v.place), str(v.note), '', '', '']),
        ...careContacts.filter((k) => k.care_id === c.id).map((k) => [...who, 'contact', str(k.name), '', '', '', str(k.role), str(k.phone), '', str(k.note), '', '', '']),
        ...carePapers.filter((p) => p.care_id === c.id).map((p) => [...who, 'paper', str(p.name), str(p.held_on), '', '', '', '', str(p.where_kept), str(p.note), '', '', '']),
        ...careNotes.filter((l) => l.care_id === c.id).map((l) => [...who, 'note', '', str(l.day), '', '', str(l.by_name), '', '', '', str(l.words), str(l.written_at), '']),
      ];
    }));

  // ---------- the house manual, licenses ----------
  const sections: Record<string, string> = { emergency: 'In an emergency', contacts: 'Who to call', house: 'How the house works', routines: 'Day to day' };
  out.csv('house-manual.csv', ['Part', 'Title', 'Details', 'Phone', 'Place', 'Private', 'Order'],
    (await all('SELECT section, title, body, phone, place_id, private, sort_order FROM manual_entries WHERE owner_id = ? ORDER BY sort_order, id'))
      .map((m) => [sections[str(m.section)] ?? str(m.section), str(m.title), str(m.body), str(m.phone), where(m.place_id), yes(m.private), str(m.sort_order)]));
  out.csv('licenses.csv', ['License', 'Kind', 'Whose it is', 'Number', 'Issued by', 'Issued on', 'Runs out on', 'Notes'],
    (await all('SELECT name, category, holder, number, issuer, issued_on, expires_on, note FROM licenses WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id'))
      .map((l) => [str(l.name), str(l.category), str(l.holder), str(l.number), str(l.issuer), str(l.issued_on), str(l.expires_on), str(l.note)]));

  // ---------- renting: the lease, the notes to the landlord, the move-in and move-out record ----------
  out.csv('lease.csv', ['Lease starts', 'Lease ends', 'Rent due on day', 'Deposit', 'Landlord', 'Landlord contact', 'Notice due on', 'What the notice is for'],
    (await all('SELECT start_day, end_day, rent_day, deposit_cents, landlord_name, landlord_contact, notice_day, notice_label FROM leases WHERE owner_id = ?'))
      .map((l) => [str(l.start_day), str(l.end_day), str(l.rent_day), dollars(l.deposit_cents), str(l.landlord_name), str(l.landlord_contact), str(l.notice_day), str(l.notice_label)]));
  out.csv('landlord-notes.csv', ['Job', 'Written on', 'Note'],
    (await all('SELECT j.name, n.day, n.body FROM landlord_notes n JOIN upkeep_jobs j ON j.id = n.job_id WHERE j.owner_id = ? ORDER BY n.job_id, n.day, n.id'))
      .map((n) => [str(n.name), str(n.day), str(n.body)]));
  const rentalRooms = await all('SELECT id, name, in_note, out_note FROM rental_rooms WHERE owner_id = ? ORDER BY sort_order, id');
  out.csv('rental-rooms.csv', ['Room', 'Condition at move-in', 'Condition at move-out'], rentalRooms.map((r) => [str(r.name), str(r.in_note), str(r.out_note)]));
  const rentalPhotos: Cell[][] = [];
  for (const p of await all('SELECT p.id, p.room_id, p.phase, p.day, p.type, p.bytes FROM rental_photos p JOIN rental_rooms r ON r.id = p.room_id WHERE r.owner_id = ? ORDER BY p.room_id, p.phase, p.day, p.id')) {
    const room = rentalRooms.find((r) => r.id === p.room_id)!;
    const bytes = bytesOf(p.bytes);
    const file = bytes ? out.binary(`pictures/renting/${slug(str(room.name), room.id as number)}`, `${p.phase === 'in' ? 'move-in' : 'move-out'}-${p.id}`, str(p.type), bytes) : '';
    rentalPhotos.push([str(room.name), p.phase === 'in' ? 'Move-in' : 'Move-out', str(p.day), file]);
  }
  out.csv('rental-photos.csv', ['Room', 'When', 'Taken on', 'File'], rentalPhotos);

  // ---------- home services ----------
  // The links this person may see. The person in charge also gets who sees each and which are for guests; anyone else is not told that.
  const inCharge = Boolean(await q.get('SELECT 1 AS yes FROM users WHERE id = ? AND is_admin = 1', [owner]));
  const pinnedIds = new Set((await all('SELECT service_id FROM home_service_pins WHERE user_id = ?')).map((p) => p.service_id as number));
  const serviceRows: Cell[][] = [];
  for (const s of await servicesSeenBy(q, owner)) {
    serviceRows.push([s.name, s.url, s.url_at, str(s.url2), str(s.url2_at), s.icon, s.color, str(s.grp), s.sort_order, str(s.note),
      inCharge ? ({ everyone: 'Everyone', chosen: 'Chosen people', me: 'Only the person in charge' })[s.who] : '', inCharge ? (await chosenNames(q, s.id)).join('; ') : '',
      inCharge ? yes(s.guests) : '', pinnedIds.has(s.id) ? 'yes' : 'no']);
  }
  out.csv('home-services.csv', ['Name', 'Address', 'Address works', 'Second address', 'Second works', 'Icon', 'Color', 'Group', 'Order', 'Notes', 'Who sees it', 'Chosen people', 'Shown to guests', 'On my Home page'], serviceRows);

  // ---------- the collection ----------
  const titles = await all('SELECT id, type, title, creator, year, summary, genres, minutes, wanted, listed_only, grown_ups, stars, ids, note FROM media WHERE owner_id = ? ORDER BY title COLLATE NOCASE, id');
  const titleOf = new Map(titles.map((t) => [t.id as number, t]));
  const covers = new Map<number, string>();
  for (const c of await all('SELECT c.media_id, c.type, c.bytes FROM media_covers c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ?')) {
    const bytes = bytesOf(c.bytes);
    if (bytes) covers.set(c.media_id as number, out.binary('pictures/covers', slug(str(titleOf.get(c.media_id as number)?.title), c.media_id as number), str(c.type), bytes));
  }
  // A title only on a list, or wanted, with no copy yet is in this file too (Not owned yet: yes), so it comes back; it is not part of what the collection counts.
  out.csv('collection.csv', ['Title', 'Type', 'By', 'Year', 'About it', 'Genres', 'Minutes', 'On the wish list', 'Notes', 'Cover file', 'Not owned yet', 'Stars', 'Letterboxd link', 'Grown-ups only'],
    titles.map((t) => [str(t.title), str(t.type), str(t.creator), str(t.year), str(t.summary), str(t.genres).split(',').filter(Boolean).join(', '), str(t.minutes), yes(t.wanted), str(t.note), covers.get(t.id as number) ?? '', yes(t.listed_only), t.stars === null || t.stars === undefined ? '' : String(Number(t.stars) / 2), letterboxdLinkOf(t.ids), yes(t.grown_ups)]));
  out.csv('copies.csv', ['Title', 'Type', 'Format', 'Place', 'Discs or tapes', 'Barcode', 'Lent to', 'Lent on', 'Link', 'Notes', 'Kept in step with this server', 'Order on the shelf', 'Due back'],
    (await all(`SELECT c.media_id, c.format, c.place_id, c.shelf_order, c.pieces, c.barcode, COALESCE(hm.name, c.lent_to) AS lent_to, c.lent_on, c.due_on, c.link, c.note, COALESCE(ms.name, ls.name) AS server
      FROM media_copies c JOIN media m ON m.id = c.media_id LEFT JOIN household_members hm ON hm.id = c.lent_member LEFT JOIN media_sources ms ON ms.id = c.connection_id LEFT JOIN library_sources ls ON ls.id = c.library_source_id
      WHERE m.owner_id = ? ORDER BY c.media_id, c.id`)).map((c) => { const t = titleOf.get(c.media_id as number)!; return [str(t.title), str(t.type), str(c.format), where(c.place_id), str(c.pieces), str(c.barcode), str(c.lent_to), str(c.lent_on), str(c.link), str(c.note), str(c.server), str(c.shelf_order), str(c.due_on)]; }));
  out.csv('checkout-history.csv', ['Title', 'Type', 'Format', 'Who had it', 'From', 'To'],
    (await all(`SELECT t.media_id, t.format, COALESCE(hm.name, t.person) AS person, t.from_day, t.to_day FROM media_turns t JOIN media m ON m.id = t.media_id
      LEFT JOIN household_members hm ON hm.id = t.member_id WHERE m.owner_id = ? ORDER BY t.id`))
      .map((r) => { const t = titleOf.get(r.media_id as number)!; return [str(t.title), str(t.type), str(r.format), str(r.person), str(r.from_day), str(r.to_day)]; }));
  out.csv('collection-log.csv', ['Title', 'Type', 'Day', 'Notes'],
    (await all('SELECT l.media_id, l.day, l.note FROM media_log l JOIN media m ON m.id = l.media_id WHERE m.owner_id = ? ORDER BY l.day, l.id'))
      .map((l) => { const t = titleOf.get(l.media_id as number)!; return [str(t.title), str(t.type), str(l.day), str(l.note)]; }));
  // The lists the person made, and To watch, read or hear: one row for each title on a list, in its order. (Wanted is the "On the wish list" column above.)
  // A list with nothing on it has one row with no title, so its name and whether it is shared are kept.
  const titleListRows: Cell[][] = [];
  for (const l of await all("SELECT id, name, builtin, shared FROM media_lists WHERE owner_id = ? AND (builtin IS NULL OR builtin = 'to_watch') ORDER BY sort_order, id")) {
    const items = await all('SELECT i.media_id, i.note, u.username AS by FROM media_list_items i LEFT JOIN users u ON u.id = i.added_by WHERE i.list_id = ? ORDER BY i.sort_order, i.id', [l.id as number]);
    if (!items.length && (l.builtin && !l.shared)) continue;
    const base = [str(l.name), yes(l.builtin), yes(l.shared)];
    if (!items.length) titleListRows.push([...base, '', '', '', '', '']);
    for (const [n, i] of items.entries()) { const t = titleOf.get(i.media_id as number)!; titleListRows.push([...base, str(n + 1), str(t.title), str(t.type), str(i.by), str(i.note)]); }
  }
  out.csv('lists.csv', ['List', 'Built in', 'Shared with everyone', 'Order', 'Title', 'Type', 'Added by', 'Notes'], titleListRows);

  // ---------- the calendar, projects, plans ----------
  // "Repeats" says how one comes round ("Every week"), in the calendar's own words, and is empty for one that is on once.
  out.csv('events.csv', ['Title', 'Day', 'Ends on', 'Time', 'Every year', 'Notes', 'Minutes to get there', 'Just me', 'Repeats', 'Repeats until'],
    (await all('SELECT title, day, end_day, time, yearly, note, travel_minutes, just_me, repeats, repeat_until FROM events WHERE SHOWN(owner_id, just_me) ORDER BY day, time, id'))
      .map((e) => [str(e.title), str(e.day), str(e.end_day), str(e.time), yes(e.yearly), str(e.note), str(e.travel_minutes), yes(e.just_me), isRepeats(e.repeats) ? REPEAT_WORDS[e.repeats] : '', str(e.repeat_until)]));
  const projects = await all('SELECT * FROM projects WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id');
  const projectOf = new Map(projects.map((p) => [p.id as number, p]));
  out.csv('projects.csv', ['Project', 'Activity', 'Status', 'Due on', 'Started on', 'Finished on', 'Notes', 'For the upkeep job'],
    projects.map((p) => [str(p.name), str(p.activity), str(p.status), str(p.due_on), str(p.started_on), str(p.finished_on), str(p.notes), str(jobName.get(p.job_id as number)?.name)]));
  out.csv('project-lines.csv', ['Project', 'What it uses', 'Amount', 'Unit', 'Used on', 'Notes'],
    (await all('SELECT pi.project_id, pi.label, pi.quantity, pi.unit, pi.used_on, pi.note FROM project_items pi JOIN projects p ON p.id = pi.project_id WHERE p.owner_id = ? ORDER BY pi.project_id, pi.sort_order, pi.id'))
      .map((l) => [str(projectOf.get(l.project_id as number)?.name), str(l.label), str(l.quantity), str(l.unit), str(l.used_on), str(l.note)]));
  out.csv('project-time.csv', ['Project', 'Day', 'Minutes', 'Notes'],
    (await all('SELECT s.project_id, s.day, s.minutes, s.note FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? ORDER BY s.day, s.id'))
      .map((s) => [str(projectOf.get(s.project_id as number)?.name), str(s.day), str(s.minutes), str(s.note)]));
  out.csv('project-steps.csv', ['Project', 'Step', 'Spec', 'Done on'],
    (await all('SELECT t.project_id, t.text, t.spec, t.done_on FROM project_steps t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ? ORDER BY t.project_id, t.position, t.id'))
      .map((t) => [str(projectOf.get(t.project_id as number)?.name), str(t.text), str(t.spec), str(t.done_on)]));
  // Jobs saved to do again (the job planner): steps as "words [spec]", one to a line, and what each uses. Not brought in again.
  if (await hasTable(q, 'project_templates')) {
    const listed = (kept: unknown): Record<string, Value>[] => { try { const v: unknown = JSON.parse(String(kept)); return Array.isArray(v) ? v : []; } catch { return []; } };
    out.csv('project-templates.csv', ['Template', 'Kind', 'Steps', 'Uses'],
      (await all('SELECT name, activity, steps, uses FROM project_templates WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id'))
        .map((t) => [str(t.name), str(t.activity),
          listed(t.steps).map((x) => `${str(x.text)}${x.spec ? ` [${str(x.spec)}]` : ''}`).join('\n'),
          listed(t.uses).map((u) => [u.quantity, u.unit, u.label].map((v) => str(v)).filter(Boolean).join(' ')).join('\n')]));
  }
  out.csv('project-costs.csv', ['Project', 'What', 'Planned', 'Spent', 'Paid on', 'Notes'],
    (await all('SELECT c.project_id, c.label, c.planned_cents, c.actual_cents, c.paid_on, c.note FROM project_costs c JOIN projects p ON p.id = c.project_id WHERE p.owner_id = ? ORDER BY c.project_id, c.sort_order, c.id'))
      .map((c) => [str(projectOf.get(c.project_id as number)?.name), str(c.label), dollars(c.planned_cents), dollars(c.actual_cents), str(c.paid_on), str(c.note)]));
  const plans = await all('SELECT id, name, start_day, end_day, note, story, parts, served_at, food_kind, start_time, end_time, place, just_me FROM plans WHERE SHOWN(owner_id, just_me) ORDER BY start_day, id');
  // A project's pictures: one kept here has its file in pictures/projects; one linked from a photo library says which photo it is.
  const projectPictures: Cell[][] = [];
  for (const p of await all('SELECT x.id, x.project_id, x.source, x.kind, x.asset_id, x.type, x.bytes, x.caption FROM project_pictures x JOIN projects pr ON pr.id = x.project_id WHERE pr.owner_id = ? ORDER BY x.project_id, x.sort_order, x.id')) {
    const project = projectOf.get(p.project_id as number)!;
    const bytes = bytesOf(p.bytes);
    const file = bytes && p.type ? out.binary(`pictures/projects/${slug(str(project.name), project.id as number)}`, `picture-${p.id}`, str(p.type), bytes) : '';
    projectPictures.push([str(project.name), p.kind === 'mine' ? 'Mine' : 'Idea', str(p.caption), p.source === 'immich' ? 'In your photo library, not copied here' : 'Kept here', file, p.source === 'immich' ? str(p.asset_id) : '']);
  }
  out.csv('project-pictures.csv', ['Project', 'Idea or mine', 'Caption', 'Where the picture is', 'File', 'Photo library id'], projectPictures);
  const planOf = new Map(plans.map((p) => [p.id as number, p]));
  out.csv('plans.csv', ['Plan', 'Starts', 'Ends', 'Notes', 'The story', 'Parts', 'Served at', 'Food is', 'Starts at', 'Ends at', 'Place', 'Just me'], plans.map((p) => [str(p.name), str(p.start_day), str(p.end_day), str(p.note), str(p.story),
    p.parts === null ? '' : String(p.parts).split(',').map((k) => PLAN_PARTS.find((x) => x.key === k)?.label ?? k).join('; '), str(p.served_at), str(p.food_kind), str(p.start_time), str(p.end_time), str(p.place), yes(p.just_me)]));
  // Food that is bought or brought comes after the things on the plan, as rows of kind "food" (Done: it is here).
  const foodRows = await all('SELECT f.plan_id, f.label, f.brought_by, f.thaw_pounds, f.done FROM plan_food f JOIN plans p ON p.id = f.plan_id WHERE SHOWN(p.owner_id, p.just_me) ORDER BY f.plan_id, f.sort_order, f.id');
  // A task that is an upkeep job names the job, so it can be put back on it.
  // A gun or ammunition that another adult put on a shared plan is not named in this person's download.
  const othersGuns = new Set((await all('SELECT i.id FROM items i JOIN kinds k ON k.id = i.kind_id WHERE k.guard IS NOT NULL AND i.owner_id <> ?')).map((g) => g.id as number));
  const jobNames = new Map((await all('SELECT id, name FROM upkeep_jobs WHERE owner_id = ?')).map((j) => [j.id as number, j.name as string]));
  // What is always done comes last, as rows of kind "tradition" (Done: checked off this year).
  const traditionRows = await all('SELECT r.plan_id, r.words, r.done FROM plan_traditions r JOIN plans p ON p.id = r.plan_id WHERE SHOWN(p.owner_id, p.just_me) ORDER BY r.plan_id, r.sort_order, r.id');
  out.csv('plan-items.csv', ['Plan', 'Kind', 'What', 'Amount', 'Done', 'Notes', 'Back home', 'After the trip', 'After the trip done', 'Brought by', 'Frozen (pounds)', 'Upkeep job'], [
    ...(await all('SELECT i.plan_id, i.kind, i.ref_id, i.label, i.quantity, i.done, i.note, i.returned, i.after_trip, i.after_done, i.thaw_pounds, i.job_id FROM plan_items i JOIN plans p ON p.id = i.plan_id WHERE SHOWN(p.owner_id, p.just_me) ORDER BY i.plan_id, i.sort_order, i.id'))
      .map((i) => [str(planOf.get(i.plan_id as number)?.name), str(i.kind), str(i.kind === 'thing' && othersGuns.has(i.ref_id as number) ? 'A private thing' : i.label), str(i.quantity), yes(i.done), str(i.note), yes(i.returned), str(i.after_trip), yes(i.after_done), '', str(i.thaw_pounds), i.kind === 'task' ? str(jobNames.get(i.job_id as number)) : '']),
    ...traditionRows.map((r) => [str(planOf.get(r.plan_id as number)?.name), 'tradition', str(r.words), '', yes(r.done), '', '', '', '', '', '', '']),
    ...foodRows.map((f) => [str(planOf.get(f.plan_id as number)?.name), 'food', str(f.label), '', yes(f.done), '', '', '', '', str(f.brought_by), str(f.thaw_pounds), '']),
  ]);
  // The check marks on a plan's countdown that are not steps of its own (thawing, cooking, a recipe's prep steps), by name, because their numbers do not travel.
  const foodName = new Map((await all('SELECT f.id, f.label FROM plan_food f JOIN plans p ON p.id = f.plan_id WHERE SHOWN(p.owner_id, p.just_me)')).map((f) => [f.id as number, str(f.label)]));
  const itemLabel = new Map((await all("SELECT i.id, i.label FROM plan_items i JOIN plans p ON p.id = i.plan_id WHERE SHOWN(p.owner_id, p.just_me) AND i.kind = 'recipe'")).map((i) => [i.id as number, str(i.label)]));
  const recipeName = new Map((await all('SELECT id, title FROM recipes WHERE HOUSE(owner_id)')).map((r) => [r.id as number, str(r.title)]));
  const stepWords = new Map((await all('SELECT id, words FROM prep_steps WHERE HOUSE(owner_id)')).map((s) => [s.id as number, str(s.words)]));
  const checkRows: Cell[][] = [];
  for (const t of await all('SELECT t.plan_id, t.key FROM holiday_ticks t JOIN plans p ON p.id = t.plan_id WHERE SHOWN(p.owner_id, p.just_me) ORDER BY t.plan_id, t.key')) {
    const key = str(t.key);
    const plan = [str(planOf.get(t.plan_id as number)?.name), str(planOf.get(t.plan_id as number)?.start_day)];
    const one = /^([ftc])(\d+)$/.exec(key);
    const step = /^r(\d+):(\d+)$/.exec(key);
    if (one?.[1] === 'f' && foodName.has(Number(one[2]))) checkRows.push([...plan, 'thaw food', foodName.get(Number(one[2]))!, '']);
    else if (one?.[1] === 't' && itemLabel.has(Number(one[2]))) checkRows.push([...plan, 'thaw recipe', itemLabel.get(Number(one[2]))!, '']);
    else if (one?.[1] === 'c' && recipeName.has(Number(one[2]))) checkRows.push([...plan, 'cook', recipeName.get(Number(one[2]))!, '']);
    else if (step && recipeName.has(Number(step[1])) && stepWords.has(Number(step[2]))) checkRows.push([...plan, 'recipe step', recipeName.get(Number(step[1]))!, stepWords.get(Number(step[2]))!]);
  }
  out.csv('plan-checks.csv', ['Plan', 'Starts', 'Checked off', 'What', 'Step'], checkRows);
  const planPhotos: Cell[][] = [];
  for (const p of await all('SELECT p.id, p.plan_id, p.source, p.type, p.bytes, p.caption, p.spot FROM plan_photos p JOIN plans pl ON pl.id = p.plan_id WHERE SHOWN(pl.owner_id, pl.just_me) ORDER BY p.plan_id, p.sort_order, p.id')) {
    const plan = planOf.get(p.plan_id as number)!;
    const bytes = bytesOf(p.bytes);
    const file = bytes && p.type ? out.binary(`pictures/plans/${slug(str(plan.name), plan.id as number)}`, `photo-${p.id}`, str(p.type), bytes) : '';
    planPhotos.push([str(plan.name), str(p.caption), p.source === 'immich' ? 'In your photo library, not copied here' : 'Kept here', file, str(p.spot)]);
  }
  out.csv('plan-photos.csv', ['Plan', 'Caption', 'Where the photo is', 'File', 'Decoration spot'], planPhotos);

  // ---------- the garden: plants (the things themselves are in things.csv, their watering in upkeep.csv) ----------
  const plantRows = await all(`SELECT p.id, p.crop, p.outdoor, p.water_every, p.planted_on, p.how_it_did, i.name, i.place_id, k.name AS kind FROM plants p JOIN items i ON i.id = p.item_id JOIN kinds k ON k.id = i.kind_id
    WHERE p.owner_id = ? ORDER BY i.name COLLATE NOCASE, p.id`);
  const plantOf = new Map(plantRows.map((p) => [p.id as number, p]));
  out.csv('garden.csv', ['Plant', 'Place', 'Kind of thing', 'Kind of plant', 'Lives', 'Planted on', 'Water every (days)', 'How it did'],
    plantRows.map((p) => [str(p.name), where(p.place_id), str(p.kind), str(p.crop), p.outdoor ? 'outdoors' : 'indoors', str(p.planted_on), str(p.water_every), str(p.how_it_did)]));
  out.csv('garden-harvests.csv', ['Plant', 'Place', 'Day', 'Amount', 'Unit', 'Notes'],
    (await all('SELECT h.plant_id, h.day, h.amount, h.unit, h.note FROM plant_harvests h JOIN plants p ON p.id = h.plant_id WHERE p.owner_id = ? ORDER BY h.day, h.id'))
      .map((h) => [str(plantOf.get(h.plant_id as number)?.name), where(plantOf.get(h.plant_id as number)?.place_id), str(h.day), str(h.amount), str(h.unit), str(h.note)]));
  const frostRows = await all('SELECT last_spring, first_fall, how, worked_out_on FROM garden_frost WHERE owner_id = ?');
  out.csv('garden-frost.csv', ['Last spring frost (month-day)', 'First fall frost (month-day)', 'How it was found', 'Worked out on'], frostRows.map((f) => [str(f.last_spring), str(f.first_fall), str(f.how), str(f.worked_out_on)]));
  const gardenPhotos: Cell[][] = [];
  for (const p of await all('SELECT f.id, f.plant_id, f.source, f.type, f.bytes, f.caption FROM plant_photos f JOIN plants pl ON pl.id = f.plant_id WHERE pl.owner_id = ? ORDER BY f.plant_id, f.sort_order, f.id')) {
    const plant = plantOf.get(p.plant_id as number)!;
    const bytes = bytesOf(p.bytes);
    const file = bytes && p.type ? out.binary(`pictures/garden/${slug(str(plant.name), plant.id as number)}`, `photo-${p.id}`, str(p.type), bytes) : '';
    gardenPhotos.push([str(plant.name), where(plant.place_id), str(p.caption), p.source === 'immich' ? 'In your photo library, not copied here' : 'Kept here', file]);
  }
  out.csv('garden-photos.csv', ['Plant', 'Place', 'Caption', 'Where the photo is', 'File'], gardenPhotos);

  // ---------- holidays: how each finds its day, and what each year keeps ----------
  const holidayRows = await all('SELECT id, name, rule, month, day_of_month, weekday, nth, lead_weeks, first_year, rule_kind, calendar, cal_month, cal_day, every_years, every_from FROM holidays WHERE HOUSE(owner_id) ORDER BY id');
  const holidayOf = new Map(holidayRows.map((h) => [h.id as number, h]));
  out.csv('holidays.csv', ['Holiday', 'How it finds its day', 'Month', 'Day of the month', 'Weekday (0 is Sunday)', 'Which one (1 to 4, or -1 for the last)', 'Start planning (weeks ahead)', 'First year of the date',
    'Other way it finds its day (after or calendar)', 'Calendar', 'Month on that calendar', 'Day on that calendar', 'Comes back every (years)', 'Counted from year'],
    holidayRows.map((h) => [str(h.name), str(h.rule), str(h.month), str(h.day_of_month), str(h.weekday), str(h.nth), str(h.lead_weeks), str(h.first_year),
      str(h.rule_kind), str(h.calendar), str(h.cal_month), str(h.cal_day), str(h.every_years), str(h.every_from)]));
  const yearRows = await all(`SELECT y.plan_id, y.holiday_id, y.year, y.put_up_on, y.take_down_on, y.taken_down_on, y.budget_cents, y.notes_next, y.notes_done
    FROM holiday_years y JOIN plans p ON p.id = y.plan_id WHERE SHOWN(p.owner_id, p.just_me) ORDER BY y.holiday_id, y.year`);
  out.csv('holiday-years.csv', ['Holiday', 'Plan', 'Starts', 'Put up on', 'Take down on', 'Taken down on', 'Budget', 'Notes for next year', 'Notes for next year asked for'],
    yearRows.map((y) => [str(holidayOf.get(y.holiday_id as number)?.name), str(planOf.get(y.plan_id as number)?.name), str(planOf.get(y.plan_id as number)?.start_day),
      str(y.put_up_on), str(y.take_down_on), str(y.taken_down_on), dollars(y.budget_cents), str(y.notes_next), yes(y.notes_done)]));
  const listRows: Cell[][] = [];
  const planCells = (planId: Value | undefined) => [str(planOf.get(planId as number)?.name), str(planOf.get(planId as number)?.start_day)];
  for (const p of await all(`SELECT h.plan_id, h.role, h.name, h.done, h.note, u.username AS signin, m.name AS member FROM holiday_people h JOIN plans pl ON pl.id = h.plan_id
    LEFT JOIN users u ON u.id = h.user_id LEFT JOIN household_members m ON m.id = h.member_id WHERE SHOWN(pl.owner_id, pl.just_me) ORDER BY h.plan_id, h.role, h.sort_order, h.id`)) {
    listRows.push([...planCells(p.plan_id), str(p.role), str(p.name), '', '', '', yes(p.done), str(p.note), str(p.signin ?? p.member)]);
  }
  for (const g of await all(`SELECT g.plan_id, g.who, g.idea, g.status, g.cents, g.note, u.username AS signin, m.name AS member FROM holiday_gifts g JOIN plans pl ON pl.id = g.plan_id
    LEFT JOIN users u ON u.id = g.for_user LEFT JOIN household_members m ON m.id = g.for_member WHERE SHOWN(pl.owner_id, pl.just_me) AND SURPRISE(g.for_user, pl.end_day) ORDER BY g.plan_id, g.sort_order, g.id`)) {
    listRows.push([...planCells(g.plan_id), 'gift', str(g.idea), str(g.who), str(g.status), dollars(g.cents), '', str(g.note), str(g.signin ?? g.member)]);
  }
  for (const d of await all(`SELECT d.plan_id, d.spot, d.label, d.put_up, d.taken_down, d.boxed, d.fix, d.need, d.need_done, d.note, i.name AS thing FROM holiday_decor d JOIN plans pl ON pl.id = d.plan_id
    LEFT JOIN items i ON i.id = d.thing_id WHERE SHOWN(pl.owner_id, pl.just_me) ORDER BY d.plan_id, d.sort_order, d.id`)) {
    const status = [d.put_up ? 'put up' : '', d.taken_down ? 'taken down' : '', d.boxed ? 'boxed' : '', d.fix ? `found ${d.fix}` : '', d.need ? `need ${d.need}` : '', d.need && d.need_done ? 'bought' : ''].filter(Boolean).join('; ');
    listRows.push([...planCells(d.plan_id), 'decoration', str(d.label), str(d.spot), status, '', '', str(d.note), str(d.thing)]);
  }
  for (const s of await all(`SELECT s.plan_id, s.words, s.rule, s.at_time, s.hours, s.done FROM holiday_steps s JOIN plans pl ON pl.id = s.plan_id WHERE SHOWN(pl.owner_id, pl.just_me) ORDER BY s.plan_id, s.sort_order, s.id`)) {
    listRows.push([...planCells(s.plan_id), 'countdown step', str(s.words), '', str(s.rule), str(s.hours), yes(s.done), '', str(s.at_time)]);
  }
  out.csv('holiday-lists.csv', ['Plan', 'Starts', 'List', 'Name', 'Where, or who it is for', 'Status', 'Amount', 'Done', 'Note', 'Also'], listRows);

  // ---------- outdoor trips: the parts each has on, and what each year kept ----------
  const tripRows = await all('SELECT id, name, camping, fishing, hunting, private FROM outdoor_trips WHERE owner_id = ? ORDER BY id');
  const tripOf = new Map(tripRows.map((t) => [t.id as number, t]));
  out.csv('outdoor-trips.csv', ['Trip', 'Camping', 'Fishing', 'Hunting', 'Private'],
    tripRows.map((t) => [str(t.name), yes(t.camping), yes(t.fishing), yes(t.hunting), yes(t.private)]));
  const tripYears = await all(`SELECT y.plan_id, y.trip_id, y.water, y.campground, y.site, y.confirmation, y.check_in, y.check_out, y.budget_cents, y.notes_next, y.notes_done
    FROM outdoor_trip_years y JOIN plans p ON p.id = y.plan_id WHERE p.owner_id = ? ORDER BY y.trip_id, y.year`);
  out.csv('outdoor-trip-years.csv', ['Trip', 'Plan', 'Starts', 'Water', 'Campground', 'Site', 'Confirmation', 'Check in', 'Check out', 'Budget', 'Notes for next year', 'Notes for next year asked for'],
    tripYears.map((y) => [str(tripOf.get(y.trip_id as number)?.name), str(planOf.get(y.plan_id as number)?.name), str(planOf.get(y.plan_id as number)?.start_day), str(y.water), str(y.campground), str(y.site),
      str(y.confirmation), str(y.check_in), str(y.check_out), dollars(y.budget_cents), str(y.notes_next), yes(y.notes_done)]));
  // One list file for what a year keeps. After the plan and its first day come: list, name, part, day, place or water, length, weight, amount, status, also, note, tag number or caliber.
  const tripList: Cell[][] = [];
  for (const g of await all(`SELECT g.plan_id, g.part, g.label, g.quantity, g.caliber, g.packed, g.returned, g.after_trip, g.after_done, g.note, i.name AS thing FROM outdoor_gear g JOIN plans pl ON pl.id = g.plan_id
    LEFT JOIN items i ON i.id = g.thing_id WHERE pl.owner_id = ? ORDER BY g.plan_id, g.sort_order, g.id`)) {
    const status = [g.packed ? 'packed' : '', g.returned ? 'returned' : '', g.after_trip ? `after ${g.after_trip}` : '', g.after_trip && g.after_done ? 'after done' : ''].filter(Boolean).join('; ');
    tripList.push([...planCells(g.plan_id), 'gear', str(g.label), str(g.part), '', '', '', '', str(g.quantity), status, str(g.thing), str(g.note), str(g.caliber)]);
  }
  for (const s of await all(`SELECT s.plan_id, s.part, s.label, s.opens_on, s.closes_on, s.remind_days, s.note FROM outdoor_seasons s JOIN plans pl ON pl.id = s.plan_id WHERE pl.owner_id = ? ORDER BY s.plan_id, s.opens_on, s.id`)) {
    tripList.push([...planCells(s.plan_id), 'season', str(s.label), str(s.part), str(s.opens_on), str(s.closes_on), '', '', str(s.remind_days), '', '', str(s.note), '']);
  }
  for (const c of await all(`SELECT c.plan_id, c.fish, c.day, c.water, c.length_inches, c.weight_lb, c.kept, c.lure, c.frozen, c.note, i.name AS thing FROM outdoor_catch c JOIN plans pl ON pl.id = c.plan_id
    LEFT JOIN items i ON i.id = c.lure_thing_id WHERE pl.owner_id = ? ORDER BY c.plan_id, c.day, c.id`)) {
    tripList.push([...planCells(c.plan_id), 'catch', str(c.fish), 'fishing', str(c.day), str(c.water), str(c.length_inches), str(c.weight_lb), '', [c.kept ? 'kept' : 'released', c.frozen ? 'frozen' : ''].filter(Boolean).join('; '), str(c.thing ?? c.lure), str(c.note), '']);
  }
  for (const h of await all(`SELECT h.plan_id, h.animal, h.day, h.place, h.tag_number, h.weight_lb, h.frozen, h.note FROM outdoor_harvest h JOIN plans pl ON pl.id = h.plan_id WHERE pl.owner_id = ? ORDER BY h.plan_id, h.day, h.id`)) {
    tripList.push([...planCells(h.plan_id), 'harvest', str(h.animal), 'hunting', str(h.day), str(h.place), '', str(h.weight_lb), '', h.frozen ? 'frozen' : '', '', str(h.note), str(h.tag_number)]);
  }
  out.csv('outdoor-trip-lists.csv', ['Plan', 'Starts', 'List', 'Name', 'Part', 'Day', 'Place or water', 'Length (inches)', 'Weight (pounds)', 'Amount', 'Status', 'Also', 'Note', 'Tag number or caliber'], tripList);

  // ---------- spending ----------
  const categories = await all('SELECT id, name, monthly_cents FROM money_categories WHERE owner_id = ? ORDER BY sort_order, id');
  const sharedWith = await all('SELECT s.category_id, u.username FROM money_shares s JOIN users u ON u.id = s.user_id JOIN money_categories c ON c.id = s.category_id WHERE c.owner_id = ? ORDER BY u.username');
  out.csv('money-categories.csv', ['Category', 'Each month', 'Shared with'],
    categories.map((c) => [str(c.name), dollars(c.monthly_cents), sharedWith.filter((s) => s.category_id === c.id).map((s) => str(s.username)).join('; ')]));
  // What was paid on a project is an entry too, but it is in project-costs.csv (with the project), so it is not listed twice.
  out.csv('money-entries.csv', ['What', 'Amount', 'Day', 'Category', 'Category shared with you by', 'Notes'],
    (await all(`SELECT e.label, CASE WHEN e.refund = 1 THEN -e.cents ELSE e.cents END AS cents, e.day, e.note, c.name AS category, c.owner_id AS category_owner, cu.username AS category_by
      FROM money_entries e LEFT JOIN money_categories c ON c.id = e.category_id LEFT JOIN users cu ON cu.id = c.owner_id WHERE e.owner_id = ? AND e.project_id IS NULL ORDER BY e.day, e.id`))
      .map((e) => [str(e.label), signedDollars(e.cents), str(e.day), str(e.category), e.category !== null && e.category_owner !== owner ? str(e.category_by) : '', str(e.note)]));

  // Income and goals (bills are upkeep jobs, in upkeep.csv).
  if (await hasTable(q, 'money_income')) {
    out.csv('money-income.csv', ['What', 'Amount', 'How often', 'First day', 'Last day'],
      (await all('SELECT name, cents, every, start_day, end_day FROM money_income WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id'))
        .map((i) => [str(i.name), dollars(i.cents), str(i.every).replace('_', ' '), str(i.start_day), str(i.end_day)]));
    out.csv('money-goals.csv', ['Goal', 'Target', 'Reach it by', 'Saved so far', 'For project', 'For plan', 'Plan starts', 'Settled on', 'Made on'],
      (await all(`SELECT g.name, g.target_cents, g.by_day, COALESCE((SELECT SUM(s.cents) FROM money_goal_saved s WHERE s.goal_id = g.id), 0) AS saved,
          (SELECT p.name FROM projects p WHERE p.id = g.project_id AND p.owner_id = g.owner_id) AS project,
          (SELECT pl.name FROM plans pl WHERE pl.id = g.plan_id AND pl.owner_id = g.owner_id) AS plan, (SELECT pl.start_day FROM plans pl WHERE pl.id = g.plan_id AND pl.owner_id = g.owner_id) AS plan_day,
          g.settled_on, g.made_on FROM money_goals g WHERE g.owner_id = ? ORDER BY g.id`))
        .map((g) => [str(g.name), dollars(g.target_cents), str(g.by_day), signedDollars(g.saved), str(g.project), str(g.plan), str(g.plan_day), str(g.settled_on), str(g.made_on)]));
    out.csv('money-goal-lines.csv', ['Goal', 'Line', 'Price', 'Hidden from'],
      (await all('SELECT g.name AS goal, l.label, l.cents, u.username AS hidden FROM money_goal_lines l JOIN money_goals g ON g.id = l.goal_id LEFT JOIN users u ON u.id = l.hidden_from WHERE g.owner_id = ? ORDER BY l.goal_id, l.id'))
        .map((l) => [str(l.goal), str(l.label), l.cents === null ? '' : dollars(l.cents), str(l.hidden)]));
    out.csv('money-goal-saved.csv', ['Goal', 'Day', 'Amount (below zero is taken out)'],
      (await all('SELECT g.name, s.day, s.cents FROM money_goal_saved s JOIN money_goals g ON g.id = s.goal_id WHERE g.owner_id = ? ORDER BY s.day, s.id'))
        .map((s) => [str(s.name), str(s.day), signedDollars(s.cents)]));
  }

  // Splits: one row for each person in each split you made or are in. People who sign in are by their sign-in name; typed names as typed.
  const splitRows: Cell[][] = [];
  const splitList = await all(`SELECT s.id, s.what, s.total_cents, s.day, s.note, cu.username AS made_by FROM splits s JOIN users cu ON cu.id = s.creator_id
    WHERE s.creator_id = ? OR EXISTS (SELECT 1 FROM split_shares x WHERE x.split_id = s.id AND x.user_id = ?) ORDER BY s.day, s.id`, [owner, owner]);
  for (const [n, s] of splitList.entries()) {
    for (const x of await all('SELECT x.user_id, x.name, x.cents, x.paid, x.settled_on, u.username FROM split_shares x LEFT JOIN users u ON u.id = x.user_id WHERE x.split_id = ? ORDER BY x.sort_order, x.id', [s.id as number])) {
      splitRows.push([str(n + 1), str(s.what), dollars(s.total_cents), str(s.day), str(s.note), str(s.made_by), x.user_id !== null ? str(x.username) : str(x.name), x.user_id !== null ? 'sign-in' : 'typed', dollars(x.cents), yes(x.paid), str(x.settled_on)]);
    }
  }
  out.csv('splits.csv', ['Split', 'What', 'Total', 'Day', 'Note', 'Made by', 'Person', 'Kind of person', 'Share', 'Paid it', 'Settled on'], splitRows);
  // Savings pots you made: one row for each line, or one row with no day for a pot with no lines.
  const potRows: Cell[][] = [];
  for (const p of await all('SELECT id, name, closed_on FROM money_pots WHERE owner_id = ? ORDER BY id')) {
    const withWho = (await all('SELECT u.username FROM money_pot_shares s JOIN users u ON u.id = s.user_id WHERE s.pot_id = ? ORDER BY u.username', [p.id as number])).map((r) => str(r.username)).join('; ');
    const lines = await all('SELECT l.day, l.cents, l.note, u.username FROM money_pot_lines l LEFT JOIN users u ON u.id = l.user_id WHERE l.pot_id = ? ORDER BY l.day, l.id', [p.id as number]);
    if (!lines.length) potRows.push([str(p.name), str(p.closed_on), withWho, '', '', '', '']);
    for (const l of lines) potRows.push([str(p.name), str(p.closed_on), withWho, str(l.day), signedDollars(l.cents), str(l.note), str(l.username)]);
  }
  out.csv('money-pots.csv', ['Pot', 'Closed on', 'Shared with', 'Day', 'Amount (below zero is taken out)', 'Note', 'Added by'], potRows);

  // ---------- servers and accounts: names and addresses only ----------
  const connections: Cell[][] = [];
  for (const s of await all('SELECT kind, name, url, every_hours, last_sync_at FROM media_sources WHERE owner_id = ? ORDER BY id')) connections.push([str(s.kind) === 'emby' ? 'Emby server' : 'Jellyfin server', str(s.name), plainAddress(str(s.url)), str(s.every_hours), str(s.last_sync_at)]);
  for (const s of await all('SELECT kind, name, url, every_hours, last_sync_at FROM library_sources WHERE owner_id = ? ORDER BY id')) connections.push([`Book server (${str(s.kind)})`, str(s.name), plainAddress(str(s.url)), str(s.every_hours), str(s.last_sync_at)]);
  for (const m of await all('SELECT address, name FROM mail_accounts WHERE owner_id = ? ORDER BY id')) connections.push(['Email account', str(m.name), str(m.address), '', '']);
  for (const c of await all('SELECT name, show, zone FROM followed_calendars WHERE owner_id = ? ORDER BY id')) connections.push(['Calendar you follow', str(c.name), '', '', `${str(c.show) === 'titles' ? 'titles shown' : 'busy times only'}; ${str(c.zone)}`]);
  out.csv('connections.csv', ['What it is', 'Name', 'Address', 'Read every (hours)', 'Last read or note'], connections);

  // ---------- kinds of sign-in: the kids' and helpers' sign-ins in this household (their names and end dates, no password) ----------
  const signInRows: Cell[][] = [];
  for (const u of await all(`SELECT u.id, u.username, u.kind, u.ends_on, m.name AS child, b.username AS made_by FROM users u LEFT JOIN household_members m ON m.id = u.member_id LEFT JOIN users b ON b.id = u.made_by WHERE u.kind != 'adult' ORDER BY u.id`, [])) {
    const shared = (await all('SELECT part FROM helper_shares WHERE helper_id = ? ORDER BY part', [u.id as number])).map((r) => str(r.part)).join('; ');
    const outside = (await all('SELECT service FROM kid_services WHERE kid_id = ? ORDER BY service', [u.id as number])).map((r) => str(r.service)).join('; ');
    const gave = (column: string, table: string) => `SELECT t.name FROM helper_gives g JOIN ${table} t ON t.id = g.${column} WHERE g.helper_id = ? ORDER BY g.id`;
    const chores = (await all(gave('chore_id', 'upkeep_jobs'), [u.id as number])).map((r) => str(r.name)).join('; ');
    const lists = (await all(gave('routine_id', 'routines'), [u.id as number])).map((r) => str(r.name)).join('; ');
    signInRows.push([str(u.username), str(u.kind) === 'kid' ? 'Kid' : str(u.kind) === 'family' ? 'Family screen' : 'Helper', str(u.child), str(u.ends_on), shared, outside, str(u.made_by), chores, lists]);
  }
  out.csv('sign-ins.csv', ['Sign-in name', 'Kind', 'The child it is for', 'Last day it works', 'Shared with a helper', 'Outside services turned on for a kid', 'Made by', 'Chores given to a helper', 'Lists given to a helper'], signInRows);

  // ---------- preferences ----------
  const settingRows: Cell[][] = [];
  for (const s of await all('SELECT key, value FROM user_settings WHERE user_id = ? ORDER BY key')) {
    const key = str(s.key);
    if (key === 'whats_new') continue; // only which note after an update was closed
    if (key === 'week_templates' || key === 'own_aisle_order') continue; // they have their own files: week-templates.csv and aisle-order.csv
    if (PLAIN_SETTINGS[key]) settingRows.push([PLAIN_SETTINGS[key], str(s.value)]);
    else missing.push(LEFT_SETTINGS[key] ?? (key.startsWith('license_lead_') ? LEFT_SETTINGS.license_lead_! : key));
  }
  const loanDays = await q.get<{ value: string | null }>("SELECT value FROM settings WHERE key = 'media_loan_days'");
  if (loanDays?.value) settingRows.push(['Days until something checked out is due', loanDays.value]);
  // Whether this person is one of the people in charge of the household. Said here, never given back: nobody becomes a person in charge from a file.
  settingRows.push(['A person in charge of the household', (await q.get('SELECT 1 AS yes FROM users WHERE id = ? AND in_charge = 1', [owner])) ? 'Yes' : 'No']);
  out.csv('settings.csv', ['Preference', 'Value'], settingRows);
  return missing;
}

export type Everything = {
  filename: string;
  bytes: Uint8Array;
  /** The files in it. */
  files: number;
  /** How many of them are pictures and papers. */
  pictures: number;
  /** Records in each spreadsheet, by file name. */
  counts: Record<string, number>;
};

/**
 * One person's own data as a zip. Never anyone else's: everything is read by that person's id. Held in memory
 * while it is made; refused, in plain words, when the pictures and papers alone would pass MAX_EXPORT_BYTES.
 * `language` ('es' or anything else) is the language of the words only the person reads (the README); file names,
 * column headings and everything the import reads stay the same in every language.
 */
export async function exportEverything(db: Db, owner: number, clock: Clock = () => new Date(), most = MAX_EXPORT_BYTES, language: string = 'en'): Promise<Everything> {
  const at = clock();
  const today = todayOf(clock);
  const out = new Out();
  let leftOut: string[] = [];
  const person = await db.get<{ username: string }>('SELECT username FROM users WHERE id = ?', [owner]);
  if (!person) throw new Problem(404, "That person isn't here anymore. It may have been deleted.");
  await atomic(db, async (tx) => {
    // The pictures are the weight: counted first, so a download too large is refused before any is read.
    let weight = 0;
    for (const sql of [
      'SELECT COALESCE(SUM(LENGTH(p.bytes)), 0) AS n FROM item_photos p JOIN items i ON i.id = p.item_id WHERE i.owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(d.bytes)), 0) AS n FROM item_documents d JOIN items i ON i.id = d.item_id WHERE i.owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(photo)), 0) AS n FROM pets WHERE (owner_id = ? OR shared = 1)',
      'SELECT COALESCE(SUM(LENGTH(photo)), 0) AS n FROM medicines WHERE owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(p.bytes)), 0) AS n FROM plan_photos p JOIN plans l ON l.id = p.plan_id WHERE l.owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(p.bytes)), 0) AS n FROM project_pictures p JOIN projects l ON l.id = p.project_id WHERE l.owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(c.bytes)), 0) AS n FROM media_covers c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ?',
      'SELECT COALESCE(SUM(LENGTH(p.bytes)), 0) AS n FROM rental_photos p JOIN rental_rooms r ON r.id = p.room_id WHERE r.owner_id = ?',
    ]) weight += (await tx.get<{ n: number }>(sql, [owner]))?.n ?? 0;
    if (await hasTable(tx, 'trip_receipts')) weight += (await tx.get<{ n: number }>('SELECT COALESCE(SUM(LENGTH(bytes)), 0) AS n FROM trip_receipts WHERE owner_id = ?', [owner]))?.n ?? 0;
    if (await hasTable(tx, 'recipe_photos')) weight += (await tx.get<{ n: number }>('SELECT COALESCE(SUM(LENGTH(p.bytes)), 0) AS n FROM recipe_photos p JOIN recipes r ON r.id = p.recipe_id WHERE r.owner_id = ?', [owner]))?.n ?? 0;
    if (weight > most) {
      const mb = (n: number) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) / 1024 : Math.round(n / (1024 * 1024))).toLocaleString('en-US');
      throw new Problem(422, `Your pictures and papers add up to ${mb(weight)} MB, which is more than one download can hold (${mb(most)} MB). Make an encrypted backup instead, which keeps everything, or remove some large pictures and try again.`);
    }
    leftOut = await gather(tx, owner, today, out);
  });

  // The recipes again, in the open format other recipe apps read (one folder for each, a recipe.json inside).
  const open = await kitchen(db, owner, clock).exportRecipes();
  for (const file of open) out.text(`recipes-open-format/${file.path}`, file.text);

  out.json();
  const counts = Object.fromEntries(out.counts);
  out.files.unshift({ path: 'README.txt', bytes: new TextEncoder().encode(readme(exportLanguage(language), at, today, counts, out.pictures, open.length, leftOut)) });
  const bytes = await makeZip(out.files, at);
  return { filename: `lifeis-everything-${today}.zip`, bytes, files: out.files.length, pictures: out.pictures, counts };
}

const FILE_ABOUT: [string, string][] = [
  ['everything.json', 'Every spreadsheet below in one JSON file, for programs and other apps. Each table is named after its CSV file.'],
  ['recipes.csv', 'Your recipes: title, servings, times, tags, ingredients and steps as text, where it came from, notes, stars, nutrition, the day it was added, and prep reminders (one marked "no reminder" is shown and never sent).'],
  ['tags.csv', 'Your tags as paths such as Kitchen > Appliances, and each thing, recipe, project, plan, spending line, title, pet, job or date that carries them.'],
  ['recipes-open-format/', 'The same recipes in the open format other recipe apps read (a folder each, with a recipe.json). Put the Recipes folder into a Nextcloud Cookbook.'],
  ['meal-plan.csv', 'The meals planned on the week: which meal, or your own meal name, or any time; whether it is leftovers; and a note.'],
  ['meal-names.csv', 'Your own meal names (such as Meal prep), each with its time of day, in your order.'],
  ['week-templates.csv', 'The weeks you saved, one row for each meal in each week.'],
  ['aisle-order.csv', 'The order you walk the aisles of a store in, first to last.'],
  ['food-marks.csv', 'Foods you marked as taxable, as a treat or as off budget, for the tax and treat money on a shopping trip.'],
  ['food-suggestions.csv', 'Names Life Is offers while you type a food. They are not foods until you pick one.'],
  ['recipe-cooked.csv', 'Cooked it: each day a recipe was cooked, with the short line you added (less salt, the kids ate it all).'],
  ['cooking-step-fixes.csv', 'Cooking mode: for a recipe step you fixed, the ingredients it uses and how much, in your words. A step is named by its words, in lower case. A row with no ingredient says the step uses none.'],
  ['cooking-places.csv', 'Cooking mode: your place in each dish you have open (the step, the servings, what is checked off, and the meal of the week it was opened from). They are private to you, so only your own download holds them.'],
  ['grocery-list.csv', 'The grocery list, with what is already checked off.'],
  ['next-trip.csv', 'The things you kept for the next trip, off the grocery list, with the day a sale ends when you typed one.'],
  ['pantry.csv', 'What you have in the pantry, fridge and freezer.'],
  ['preserving.csv', 'Canning and preserving: each batch you put up, with the method, where the recipe was from, how many jars or containers, the seal check, and your note for next year. The jars are in pantry.csv.'],
  ['preserving-supplies.csv', 'Canning and preserving: each jar size you count, with the names of the things that hold its empty jars, lids and rings. The things themselves are in your things file.'],
  ['leftovers.csv', 'Leftovers: what was cooked, the day it was made, the last day to eat it, where it is kept, whether it counts as a pantry food, and how it ended. The meal plan says which leftover a night is for.'],
  ['prices.csv', 'Prices you paid.'],
  ['coupons.csv', 'Coupons.'],
  ['stores.csv', 'The stores you use, to choose from.'],
  ['allergies.csv', 'The allergens you watch and who each is for, the words you added, the swaps you changed, and the day each food was last label-checked with the watched words found.'],
  ['barcodes.csv', 'The barcodes you taught Life Is for groceries: which ingredient each is, its product name and its size.'],
  ['places.csv', 'Every place (a room, a shelf, a box) as its full path, such as Sewing room › Shelf 2, with the room map: the grid size of a room, and the boxes a spot takes on it.'],
  ['kinds.csv', 'The kinds of thing you have (Fabric, Seeds) and the fields each has, with which ready-made kind it came from and whether it asks what a thing is safe for.'],
  ['things.csv', 'Everything you keep: where it is, how many, what it cost and is worth, model and serial number, warranty, asset number, whether it is insured, whether it has gone (sold, given away, thrown out or stolen), who a private thing is shared with, and a column for each field of its kind.'],
  ['thing-own-fields.csv', 'The fields you added to one thing yourself: a name and a value for each.'],
  ['thing-manuals.csv', "The owner's manual you picked for a thing from the Internet Archive: its title and its link."],
  ['thing-safe-for.csv', 'What each kitchen thing is safe for (oven, microwave, stovetop, dishwasher, freezer, broiler). A use that is not here is not sure.'],
  ['thing-pieces.csv', 'The pieces some things list (a lid, a piercing pin): how many, where kept, whether each is here, missing or broken, how often it is replaced, and when the pieces were last checked.'],
  ['thing-links.csv', 'Which thing powers which (a charger and the phone it charges): both things by name and place, and the kind of link. Both things are in things.csv.'],
  ['thing-papers.csv', 'The receipts, manuals and warranty cards kept with things, and the file each is in.'],
  ['thing-history.csv', 'Where each thing has been and what it was used for.'],
  ['upkeep.csv', 'Jobs that come round again, bills, renewals and chores: how often, when last done and next due.'],
  ['upkeep-history.csv', 'Each time each job was done.'],
  ['lease.csv', 'Your lease: its days, the day rent is due, the deposit, the landlord and a notice deadline. landlord-notes.csv has each note written to ask the landlord for a repair; rental-rooms.csv and rental-photos.csv are the move-in and move-out record, room by room, with each photo in pictures/renting/.'],
  ['household.csv', 'People in the household, and the chore points each has earned.'],
  ['routines.csv', 'Routines: one row for each step, with its time of day, which days it falls on and the thing it uses. routine-history.csv has the days each time was finished, and routine-ticks.csv each step checked off, when, by whom and with what numbers. A workout is marked in the Kind column, and its steps carry their numbers.'],
  ['medicines.csv', 'Your own medicines: the name, the dose and when it is taken in your own words, how many are left, who prescribed it and which pharmacy, what it is for, notes, who it is for (a pet or a household member; blank is you), where it shows in a routine, and the sign-in names of the people it is shared with. They are private to you, so only your own download holds them. medicine-doses.csv has each dose taken, and the photos of labels are in pictures/medicines.'],
  ['caring.csv', 'The people you care for, and everything filed under their name: their visits (appointments and rides, with who is driving), contacts, papers by name and date only, and the care log, with the sign-in names of the people each is shared with. They are private to you, so only your own download holds them. Their medicines are in medicines.csv.'],
  ['measures.csv', 'Your own measures: one row for each entry, with its unit and target. They are private to you, so only your own download holds them.'],
  ['meters.csv', "The home's meters: one row for each reading, with the meter's kind and unit, and whether the dial started over or the meter was new."],
  ['checkups.csv', 'Your own checkups: how often, when each was last done and when it is next due, with a note and a cost in cents. They are private to you, so only your own download holds them.'],
  ['check-ins.csv', 'Your own daily check-ins: sleep, water, energy and a line, one row for each day. They are private to you, so only your own download holds them.'],
  ['incident-log.csv', 'Your own incident log: one row for each entry, and one more for each thing added to it later, with when each was written. It is private to you, so only your own download holds it. Keep it as carefully as the papers it describes.'],
  ['pets.csv', 'Your pets.'],
  ['pet-weights.csv', 'Your pets’ weights over time. Their care is in upkeep.csv, with the pet’s name.'],
  ['home-services.csv', 'Your Home lab: links to programs at home, with their addresses (no passwords), and who sees each. Only the links you may see are in it.'],
  ['house-manual.csv', 'The house manual. Entries marked private in the Private column are included: this is your own copy.'],
  ['garden.csv', 'Your plants: where each is, what kind, whether it lives outdoors, when it was planted and how it did. The plant is also a thing in things.csv, and its watering a chore in upkeep.csv. garden-harvests.csv is the harvest log, garden-photos.csv the photos and garden-frost.csv your frost dates.'],
  ['licenses.csv', 'Licenses and permits, with their numbers. The numbers are included because this file is yours alone; keep it as carefully as the license itself.'],
  ['collection.csv', 'The titles in your collection (films, shows, music, books, games).'],
  ['copies.csv', 'Each copy of a title: format, place, discs, who it is lent to, its link, and its order on the shelf.'],
  ['collection-log.csv', 'When you watched, read, listened to or played something.'],
  ['checkout-history.csv', 'Who had each copy, from which day to which. One with no last day is still out.'],
  ['lists.csv', 'Your lists of titles (To watch, read or hear, and the ones you made): each title on each list, in order, and whether the list is shared. Titles you do not own yet are in collection.csv, marked Not owned yet.'],
  ['events.csv', 'Calendar events you wrote, with the minutes it takes to get there when you gave them.'],
  ['day-counts.csv', 'Day counts: each name, its day, and whether it is just for you.'],
  ['jottings.csv', 'Your jottings, with the day of each, whether it is checked off and what it is tied to. They are private to you, so only your own download holds them.'],
  ['projects.csv', 'Projects, and project-lines.csv, project-steps.csv, project-time.csv and project-costs.csv for what they use, their steps, the time spent and what they cost.'],
  ['plans.csv', 'Plans (with when the food is served), and plan-items.csv and plan-photos.csv for what belongs to each. In plan-items.csv, rows of kind food are food that is bought or brought; a frozen weight makes a step to thaw it. plan-checks.csv has the thawing, cooking and recipe steps checked off on a plan.'],
  ['events.csv', 'Calendar events you wrote.'],
  ['projects.csv', 'Projects, and project-lines.csv, project-steps.csv, project-time.csv, project-costs.csv and project-pictures.csv for what they use, their steps, the time spent, what they cost and their pictures (ideas and your own work).'],
  ['plans.csv', 'Plans (with when the food is served), and plan-items.csv and plan-photos.csv for what belongs to each. In plan-items.csv, rows of kind food are food that is bought or brought; a frozen weight makes a step to thaw it.'],
  ['holidays.csv', 'Holidays: how each finds its day. holiday-years.csv has each year (its plan, days to put up and take down, notes for next year) and holiday-lists.csv has what each year keeps: guests, cards, gifts, decorations and countdown steps.'],
  ['outdoor-trips.csv', 'Outdoor trips: the parts each has on. outdoor-trip-years.csv has each year (its plan, the water, the site booking, notes for next year) and outdoor-trip-lists.csv has what each year kept: the bring list, seasons, the catch log and the harvest log.'],
  ['project-templates.csv', 'Projects saved as templates, to start a job again: each one\'s steps, with any spec such as a torque, and what it uses. They are not brought in again.'],
  ['wishlists.csv', 'Wishlists: each gift idea, who it is for, the price, the store, the day its sale ends, who added it, its link and note, and the day it was got. A wish for you is never here, so a gift stays a surprise. It is not brought in again.'],
  ['house-wishlist.csv', 'House wishlist: what the household wants for the house, with the price, store, link and note, who added it, and the day it was bought. It is not brought in again.'],
  ['nutrition-foods.csv', 'Nutrition: what each food is counted as when you picked it, the numbers you typed from its label, and the foods you left out of a recipe. It is not brought in again.'],
  ['money-categories.csv', 'Your spending categories and what each is for a month.'],
  ['money-entries.csv', 'What you wrote down as spent.'],
  ['money-income.csv', 'What comes in, and how often; money-goals.csv and money-goal-saved.csv for goals (and the plan or project each is for) and what was put toward each; money-goal-lines.csv for the costs typed on a goal, with who each is hidden from. Bills are in upkeep.csv.'],
  ['splits.csv', 'Bills and purchases split between people: a row for each person in each split, with the share, who paid and what was settled. People who sign in are by sign-in name; typed names are as typed.'],
  ['money-pots.csv', 'Savings pots you made, with each line put in or taken out, who it is shared with, and when it was closed.'],
  ['connections.csv', 'Servers and accounts you connected: names and addresses only, never a key or a password.'],
  ['sign-ins.csv', 'The kid and helper sign-ins in this household: the name, the kind, the child a kid sign-in is for, the last day it works, what a helper was shared and which chores and lists they were given, and what outside services a kid may use. Never a password. They are not brought in again: make them again on the new Life Is.'],
  ['settings.csv', 'Your plain preferences.'],
  ['pictures/ and papers/', 'Every photo, cover and paper, in a folder named for what it belongs to. The spreadsheets say which file is whose.'],
];

/**
 * The fixed words of the README, English. Spanish for each is in exportAllEs.ts, found by these very words; a test
 * fails when one has none. {name} holes are filled in. The line that starts "Made on" is read back by the import
 * (it takes the day from it), so the Spanish one starts "Creado el" and both are looked for there.
 */
const README_WORDS = {
  title: 'Everything you keep in Life Is',
  made: 'Made on {today} at {clock}, on your own Life Is. It was made on your own computer or phone and sent nowhere: no one else has it, and Life Is did not copy it anywhere.',
  whole: 'This is the whole of your own data, in files you can open in a spreadsheet or another app. Nothing in it belongs to anyone else in your household.',
  whatIsIn: 'WHAT IS IN IT',
  howMuch: 'HOW MUCH',
  nothingKept: '(nothing was kept yet)',
  openRecipes: '{recipes} recipes in the open recipe format, {pictures} pictures and papers.',
  aboutFiles: 'ABOUT THE FILES',
  csvPlain: 'The spreadsheets are plain CSV in UTF-8. Dates are year-month-day (2026-11-22). Money is in dollars with cents (12.50).',
  csvQuote: 'A cell that begins with a = + @ or - has a single quote put in front of it so a spreadsheet does not try to run it as a formula. Life Is takes the quote off when it reads the file back.',
  leftOutHead: 'WHAT IS LEFT OUT, AND WHY',
  alsoLeftOut: 'Also left out of settings.csv, because they are not plain preferences or are tied to this Life Is: {names}.',
  settingsOnly: 'settings.csv holds only plain preferences (which parts of Life Is you show, a money sign, and the like).',
  importHead: 'IMPORTING IT BACK',
  backupWay: 'To put everything back exactly as it was, into an empty Life Is, use the encrypted backup (Settings, Your data): it holds everything, including what is left out here, and only your passphrase opens it.',
  importWay: 'To import these open files into a Life Is that is already in use (a second copy, or after starting fresh), open Settings, Your data, "Import from a download", and choose this zip. You choose which kinds to import. The kinds that can be imported:',
  matched: 'matched {how}',
  neverOver: 'Nothing is ever overwritten or deleted. A record that matches one already kept (by what is in brackets above) is left as it is; a new one is added; importing the same file twice adds nothing the second time.',
  linksBuilt: 'Links are rebuilt by name: a thing’s place by its path (a missing place is made), a meal’s recipe by its title, a pet’s care by the pet’s name. Where a link cannot be rebuilt the record still comes in, without it, and the report says how many. A license’s reminder is not recreated, only the license.',
  notYet: 'Not yet able to be imported (they are here for you to read and keep):',
};

/** Every English sentence the README can say, so a test can hold the Spanish list to it. */
export function readmeSentences(): string[] {
  const all = [
    ...Object.values(README_WORDS),
    ...FILE_ABOUT.flatMap(([file, about]) => [file, about]),
    ...KINDS.flatMap((k) => [k.label, k.matched]),
    ...LEFT_OUT.flatMap((l) => [l.what, l.why]),
    ...Object.values(LEFT_SETTINGS),
  ];
  return [...new Set(all.filter((x) => x !== ''))];
}

/** One sentence in the language of the download: Spanish when there is a Spanish one, otherwise as written. */
function words(language: ExportLanguage, english: string, values?: Record<string, string | number>): string {
  const found = language === 'es' ? SPANISH[english] : undefined;
  const text = found ?? english;
  return values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text;
}

function readme(language: ExportLanguage, at: Date, today: string, counts: Record<string, number>, pictures: number, recipes: number, leftOut: string[]): string {
  const say = (english: string, values?: Record<string, string | number>) => words(language, english, values);
  const importable = KINDS.filter((k) => k.importable).map((k) => `  - ${say(k.label)} (${say(README_WORDS.matched, { how: say(k.matched) })})`).join('\n');
  const notYet = KINDS.filter((k) => !k.importable).map((k) => `  - ${say(k.label)}`).join('\n');
  const rows = Object.entries(counts).filter(([, n]) => n > 0).map(([file, n]) => `  ${file}: ${n}`).join('\n') || `  ${say(README_WORDS.nothingKept)}`;
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const ignored = [...new Set(leftOut)].map((one) => say(one));
  const title = say(README_WORDS.title);
  return [
    title,
    '='.repeat(title.length),
    '',
    say(README_WORDS.made, { today, clock }),
    say(README_WORDS.whole),
    '',
    say(README_WORDS.whatIsIn),
    ...FILE_ABOUT.map(([file, about]) => `  ${say(file)}\n      ${say(about)}`),
    '',
    say(README_WORDS.howMuch),
    rows,
    `  ${say(README_WORDS.openRecipes, { recipes, pictures })}`,
    '',
    say(README_WORDS.aboutFiles),
    `  ${say(README_WORDS.csvPlain)}`,
    `  ${say(README_WORDS.csvQuote)}`,
    '',
    say(README_WORDS.leftOutHead),
    ...LEFT_OUT.map((l) => `  - ${say(l.what)}: ${say(l.why)}`),
    ...(ignored.length ? ['', `  ${say(README_WORDS.alsoLeftOut, { names: ignored.join(', ') })}`] : []),
    `  ${say(README_WORDS.settingsOnly)}`,
    '',
    say(README_WORDS.importHead),
    `  ${say(README_WORDS.backupWay)}`,
    `  ${say(README_WORDS.importWay)}`,
    importable,
    `  ${say(README_WORDS.neverOver)}`,
    `  ${say(README_WORDS.linksBuilt)}`,
    `  ${say(README_WORDS.notYet)}`,
    notYet,
    '',
  ].join('\r\n');
}

// ==================== reading a download ====================

type Table = { headers: string[]; rows: Record<string, string>[] };
export type Files = Record<string, string>;

/** What the spreadsheet cell holds, with the quote that protected it from a spreadsheet taken off. */
/** The Letterboxd link kept with a title's catalog ids, if it has one. */
function letterboxdLinkOf(ids: unknown): string {
  try { const v: unknown = typeof ids === 'string' ? JSON.parse(ids) : null; const u = v && typeof v === 'object' ? (v as Record<string, unknown>).letterboxd : null; return typeof u === 'string' ? u : ''; } catch { return ''; }
}

const unguarded = (cell: string) => (/^'(?:[=+@\t\r]|-[^0-9.])/.test(cell) ? cell.slice(1) : cell);

function tableOf(files: Files, name: string): Table | null {
  const key = Object.keys(files).find((k) => k.toLowerCase() === name) ?? Object.keys(files).find((k) => k.toLowerCase().replace(/^[^/]*\//, '') === name && k.split('/').length === 2);
  if (key === undefined) return null;
  const rows = csvRows((files[key] ?? '').replace(/\r\n?/g, '\n'));
  const headers = (rows[0] ?? []).map((h) => unguarded(h).trim().toLowerCase());
  return { headers, rows: rows.slice(1).map((cells) => Object.fromEntries(headers.map((h, at) => [h, unguarded(cells[at] ?? '')]))) };
}

const cellOf = (row: Record<string, string>, heading: string): string => (row[heading.toLowerCase()] ?? '').trim();
const numberOf = (text: string): number | null => { const n = Number(text.replace(/[$,\s]/g, '')); return text.trim() !== '' && Number.isFinite(n) ? n : null; };
const wholeOf = (text: string): number | null => { const n = numberOf(text); return n !== null && Number.isInteger(n) ? n : null; };
const centsOf = (text: string): number | null => { const n = numberOf(text); return n !== null && n >= 0 && n < 1e10 ? Math.round(n * 100) : null; };
/** Dollars that may be below zero (money taken back out of a goal), as whole cents. */
const signedCentsOf = (text: string): number | null => { const n = numberOf(text); return n !== null && Math.abs(n) < 1e10 ? Math.round(n * 100) : null; };
/** A barcode as it is kept: letters and digits only, upper case; null when it is not one. */
const barcodeOf = (text: string): string | null => { const code = text.replace(/[^0-9A-Za-z]/g, '').toUpperCase(); return /^[0-9A-Z]{4,40}$/.test(code) ? code : null; };
const dayOf = (text: string): string | null => { if (!text.trim()) return null; try { dayNumber(text.trim()); return text.trim(); } catch { return null; } };
const yesOf = (text: string): boolean => /^(yes|y|true|1)$/i.test(text.trim());
/** A field's "shown when" as it was downloaded ({"field":"Material","is":["Cast iron"]}), or null if it is not one. */
function shownWhen(text: string): string | null {
  if (!text.trim()) return null;
  try {
    const found = JSON.parse(text) as { field?: unknown; is?: unknown };
    if (typeof found.field !== 'string' || !Array.isArray(found.is) || found.is.some((v) => typeof v !== 'string')) return null;
    return JSON.stringify({ field: found.field.slice(0, 60), is: (found.is as string[]).slice(0, 20).map((v) => v.slice(0, 60)) });
  } catch { return null; }
}
/** What comes after a sign-in's name where household members are named too ("Takes turns"). */
const SIGN_IN = ' (sign-in)';
const listOf = (text: string): string[] => text.split(/[;\n]/).map((s) => s.trim()).filter(Boolean);

// ---------- what a download holds ----------

export type KindReport = {
  key: string;
  label: string;
  /** Whether it can be brought in. */
  importable: boolean;
  /** Records in its spreadsheet. */
  found: number;
  /** New records (what choosing it would add). */
  fresh: number;
  /** Records that match what is already kept, which are left as they are. */
  already: number;
  /** Records brought in without a link that could not be rebuilt, or with a part that could not be kept. */
  unlinked: number;
  /** Records that could not be read, with why (the first few). */
  skipped: string[];
  /** Pictures and papers to follow. */
  pictures: number;
  /** In a real import: whether the kind came in, and if not why not. */
  ok?: boolean;
  problem?: string;
  /** Anything else worth saying in a sentence. */
  note?: string;
};
export type Pending = { file: string; as: 'thing-photo' | 'thing-paper' | 'pet-photo' | 'medicine-photo' | 'cover' | 'plan-photo' | 'project-picture' | 'rental-photo' | 'plant-photo'; id: number; kind?: string; name?: string; spot?: string };
export type Brought = { kinds: KindReport[]; pending: Pending[] };

type Ctx = { tx: Queries; owner: number; today: string; at: string; files: Files };
type Done = { found: number; fresh: number; already: number; unlinked: number; skipped: string[]; pending: Pending[]; note?: string };
const blank = (): Done => ({ found: 0, fresh: 0, already: 0, unlinked: 0, skipped: [], pending: [] });
const MAX_NOTED = 5;
const skip = (d: Done, row: number, why: string) => { if (d.skipped.length < MAX_NOTED) d.skipped.push(`Row ${row + 2}: ${why}`); };

/** Matching with room for twins: the nth identical record in a file is "already there" only if that many are already kept. */
class Seen {
  private kept = new Map<string, number>();
  private met = new Map<string, number>();
  constructor(keys: string[]) { for (const k of keys) this.kept.set(k, (this.kept.get(k) ?? 0) + 1); }
  /** True when this one is already kept. */
  take(key: string): boolean {
    const met = (this.met.get(key) ?? 0) + 1;
    this.met.set(key, met);
    return met <= (this.kept.get(key) ?? 0);
  }
}

/** The person's places, in memory, so a path can be found or made. */
class PlaceBook {
  private ids = new Map<string, number>();
  private rows: { id: number; parent_id: number | null; name: string }[] = [];
  made = 0;
  private tx: Queries;
  private owner: number;
  private at: string;
  constructor(tx: Queries, owner: number, at: string) { this.tx = tx; this.owner = owner; this.at = at; }
  static async load(tx: Queries, owner: number, at: string): Promise<PlaceBook> {
    const book = new PlaceBook(tx, owner, at);
    for (const p of await tx.all<{ id: number; parent_id: number | null; name: string }>('SELECT id, parent_id, name FROM places WHERE owner_id = ? ORDER BY id', [owner])) {
      book.rows.push(p);
      const key = `${p.parent_id ?? 0}|${labelKey(p.name)}`;
      if (!book.ids.has(key)) book.ids.set(key, p.id);
    }
    return book;
  }
  private names(path: string): string[] { return path.split(/\s*[›>]\s*/).map((n) => n.trim()).filter(Boolean).slice(0, 10); }
  /** A path written one way, whatever way it was typed ("Sewing room>Shelf 2" is "Sewing room › Shelf 2"). */
  normal(path: string): string { return this.names(path).join(' › '); }
  private cache: Map<number, string> | null = null;
  find(path: string): number | null {
    let parent = 0;
    for (const name of this.names(path)) {
      const id = this.ids.get(`${parent}|${labelKey(name)}`);
      if (id === undefined) return null;
      parent = id;
    }
    return parent || null;
  }
  async ensure(path: string): Promise<number | null> {
    let parent = 0;
    for (const name of this.names(path)) {
      const key = `${parent}|${labelKey(name)}`;
      let id = this.ids.get(key);
      if (id === undefined) {
        id = (await this.tx.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [this.owner, parent || null, cut(name, 80), this.at])).lastId;
        this.ids.set(key, id);
        this.rows.push({ id, parent_id: parent || null, name });
        this.cache = null;
        this.made += 1;
      }
      parent = id;
    }
    return parent || null;
  }
  pathOf(id: number | null): string { return id === null ? '' : this.all().get(id) ?? ''; }
  all(): Map<number, string> {
    this.cache ??= placePaths(this.rows.map((r) => ({ ...r, note: null })));
    return this.cache;
  }
}

/** Rows the person can see in the household, for an import to tell what is already there (`HOUSE(col)` and `SHOWN(col, just_me)` are spelled out in `household`). */
async function seenAll<T extends Row>(c: Ctx, sql: string): Promise<T[]> {
  return c.tx.all<T>(household(sql, await reachOf(c.tx, c.owner), c.owner, c.today), [c.owner]);
}

async function ingredientFor(tx: Queries, owner: number, name: string): Promise<number | null> {
  const key = units.nameKey(name);
  if (!key) return null;
  const found = await tx.get<{ id: number }>(`SELECT id FROM ingredients WHERE ${within('owner_id', await reachOf(tx, owner))} AND key = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [key, owner]);
  if (found) return found.id;
  const made = await tx.run('INSERT INTO ingredients (owner_id, name, key) VALUES (?, ?, ?)', [owner, cut(name.trim(), 120), key]);
  await tx.run('DELETE FROM food_suggestions WHERE owner_id = ? AND key = ?', [owner, key]); // a name only offered while typing is a food now
  return made.lastId;
}

type Importer = (c: Ctx) => Promise<Done>;

/** The guests, cards, gifts, decorations and countdown steps one plan keeps. A gift's spending entry is named after the holiday, or after the plan when it is not a holiday's year. */
async function putLists(c: Ctx, plan: number, labelName: string, rows: Record<string, string>[]): Promise<void> {
  const name = labelName;
  let order = 1;
  for (const l of rows) {
    const list = cellOf(l, 'List').toLowerCase();
    const label = clean(cellOf(l, 'Name'), 300);
    const also = cellOf(l, 'Also');
    if (!label) continue;
    if (list === 'guest' || list === 'card') {
      const member = also ? await c.tx.get<{ id: number }>('SELECT id FROM household_members WHERE (owner_id = ? OR shared = 1) AND name = ? COLLATE NOCASE LIMIT 1', [c.owner, also]) : undefined;
      await c.tx.run('INSERT INTO holiday_people (plan_id, role, name, user_id, member_id, done, note, sort_order) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)',
        [plan, list, label.slice(0, 100), member?.id ?? null, yesOf(cellOf(l, 'Done')) ? 1 : 0, clean(cellOf(l, 'Note'), 500), order]);
    } else if (list === 'gift') {
      const status = cellOf(l, 'Status').toLowerCase();
      const member = also ? await c.tx.get<{ id: number }>('SELECT id FROM household_members WHERE (owner_id = ? OR shared = 1) AND name = ? COLLATE NOCASE LIMIT 1', [c.owner, also]) : undefined;
      const kept = ['idea', 'bought', 'wrapped', 'given'].includes(status) ? status : 'idea';
      const cents = kept === 'idea' ? null : centsOf(cellOf(l, 'Amount'));
      // The spending entry a bought gift made comes in with the spending; it is found again here so editing the gift does not make a second.
      const entry = cents === null ? undefined : await c.tx.get<{ id: number }>(
        `SELECT e.id FROM money_entries e WHERE e.owner_id = ? AND e.cents = ? AND e.label IN (?, ?) AND NOT EXISTS (SELECT 1 FROM holiday_gifts g WHERE g.entry_id = e.id) ORDER BY e.id LIMIT 1`,
        [c.owner, cents, `${name} gift: ${label}`.slice(0, 200), `${name} gift`]);
      // A gift for someone with a sign-in stays words only: the person is not looked up, so nothing links to another account.
      await c.tx.run('INSERT INTO holiday_gifts (plan_id, who, for_user, for_member, idea, status, cents, entry_id, note, sort_order) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)',
        [plan, (clean(cellOf(l, 'Where, or who it is for'), 100) ?? 'Someone'), member?.id ?? null, label, kept, cents, entry?.id ?? null, clean(cellOf(l, 'Note'), 500), order]);
    } else if (list === 'decoration') {
      const spot = clean(cellOf(l, 'Where, or who it is for'), 100);
      if (!spot) continue;
      const status = cellOf(l, 'Status').toLowerCase();
      const thing = also ? await c.tx.get<{ id: number }>('SELECT id FROM items WHERE owner_id = ? AND name = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1', [c.owner, also]) : undefined;
      const fix = /found (broke|out)/.exec(status)?.[1] ?? null;
      const need = /need (broke|out)/.exec(status)?.[1] ?? null;
      await c.tx.run('INSERT INTO holiday_decor (plan_id, spot, label, thing_id, box_id, put_up, taken_down, boxed, fix, need, need_done, note, sort_order) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)',
        [plan, spot, label.slice(0, 200), thing?.id ?? null, status.includes('put up') ? 1 : 0, status.includes('taken down') ? 1 : 0, status.includes('boxed') ? 1 : 0, fix, need, status.includes('bought') ? 1 : 0, clean(cellOf(l, 'Note'), 500), order]);
    } else if (list === 'countdown step') {
      const rule = cellOf(l, 'Status');
      if (!['night_before', 'morning_of', 'hours_before'].includes(rule)) continue;
      const at = cellOf(l, 'Also');
      const hours = wholeOf(cellOf(l, 'Amount'));
      await c.tx.run('INSERT INTO holiday_steps (plan_id, words, rule, at_time, hours, done, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [plan, label, rule, /^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? at : null, hours !== null && hours >= 1 && hours <= 72 ? hours : null, yesOf(cellOf(l, 'Done')) ? 1 : 0, order]);
    } else continue;
    order += 1;
  }
}

/** The seasons and harvest log of a plan that is not a trip's year (a trip's year gets them when the trips come in). */
async function putSeasons(c: Ctx, plan: number, rows: Record<string, string>[]): Promise<void> {
  for (const l of rows) {
    const list = cellOf(l, 'List').toLowerCase();
    const label = clean(cellOf(l, 'Name'), 300);
    const day = dayOf(cellOf(l, 'Day'));
    const note = clean(cellOf(l, 'Note'), 500);
    if (!label || !day) continue;
    if (list === 'season') {
      const part = cellOf(l, 'Part').toLowerCase();
      if (part !== 'fishing' && part !== 'hunting') continue;
      const remind = wholeOf(cellOf(l, 'Amount'));
      await c.tx.run('INSERT INTO outdoor_seasons (plan_id, part, label, opens_on, closes_on, remind_days, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [plan, part, label.slice(0, 100), day, dayOf(cellOf(l, 'Place or water')), remind !== null && remind >= 0 && remind <= 120 ? remind : 7, note]);
    } else if (list === 'harvest') {
      const weight = numberOf(cellOf(l, 'Weight (pounds)'));
      await c.tx.run('INSERT INTO outdoor_harvest (plan_id, animal, day, place, tag_number, weight_lb, frozen, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [plan, label.slice(0, 100), day, clean(cellOf(l, 'Place or water'), 200), clean(cellOf(l, 'Tag number or caliber'), 60), weight !== null && weight >= 0 ? weight : null, cellOf(l, 'Status').toLowerCase().includes('frozen') ? 1 : 0, note]);
    }
  }
}

const importers: Record<string, Importer> = {
  async places(c) {
    const d = blank();
    const t = tableOf(c.files, 'places.csv');
    if (!t) return d;
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    for (const [at, row] of t.rows.entries()) {
      const path = cellOf(row, 'Place');
      if (!path) { skip(d, at, 'it has no place'); continue; }
      d.found += 1;
      if (book.find(path)) { d.already += 1; continue; }
      const id = await book.ensure(path);
      const state = cellOf(row, 'Box packed');
      await c.tx.run('UPDATE places SET note = ?, box_state = ?, box_destination = ? WHERE id = ?',
        [clean(row.note, 500), ['packing', 'packed', 'moved', 'unpacked'].includes(state) ? state : null, clean(cellOf(row, 'Box is going to'), 200), id]);
      // The room map: a room's grid, and a spot's boxes on its room's grid (counted from 1 in the file). Anything that does not fit is left off.
      const [cols, rows] = [wholeOf(cellOf(row, 'Map boxes across')), wholeOf(cellOf(row, 'Map boxes down'))];
      if (cols !== null && rows !== null && cols >= 1 && rows >= 1 && cols <= MAX_ACROSS && rows <= MAX_DOWN) {
        await c.tx.run('UPDATE places SET map_cols = ?, map_rows = ? WHERE id = ?', [cols, rows, id]);
      }
      const [mx, my, mw, mh] = ['Map column', 'Map row', 'Map width', 'Map height'].map((h) => wholeOf(cellOf(row, h)));
      const room = await c.tx.get<{ map_cols: number | null; map_rows: number | null }>('SELECT r.map_cols, r.map_rows FROM places p JOIN places r ON r.id = p.parent_id WHERE p.id = ?', [id]);
      if (room?.map_cols && room.map_rows && mx != null && my != null && mw != null && mh != null && fits({ x: mx - 1, y: my - 1, w: mw, h: mh }, room.map_cols, room.map_rows)) {
        await c.tx.run('UPDATE places SET map_x = ?, map_y = ?, map_w = ?, map_h = ? WHERE id = ?', [mx - 1, my - 1, mw, mh, id]);
      }
      d.fresh += 1;
    }
    return d;
  },

  async things(c) {
    const d = blank();
    const t = tableOf(c.files, 'things.csv');
    if (!t) return d;
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    // Kinds: the ones that are not kept are made, with the fields kinds.csv lists. One that is kept is left as it is.
    const kinds = new Map<string, { id: number; fields: Map<string, { id: number; type: string; choices: string[] }> }>();
    for (const k of await c.tx.all<{ id: number; key: string }>('SELECT id, key FROM kinds WHERE owner_id = ?', [c.owner])) kinds.set(k.key, { id: k.id, fields: new Map() });
    for (const f of await c.tx.all<{ kind_id: number; key: string; id: number; type: string; choices: string | null }>('SELECT f.kind_id, f.key, f.id, f.type, f.choices FROM kind_fields f JOIN kinds k ON k.id = f.kind_id WHERE k.owner_id = ?', [c.owner])) {
      for (const k of kinds.values()) if (k.id === f.kind_id) k.fields.set(f.key, { id: f.id, type: f.type, choices: f.choices ? (JSON.parse(f.choices) as string[]) : [] });
    }
    let madeKinds = 0;
    const madeNow = new Set<number>();
    for (const row of tableOf(c.files, 'kinds.csv')?.rows ?? []) {
      const name = clean(cellOf(row, 'Kind'), 80);
      if (!name) continue;
      let kind = kinds.get(labelKey(name));
      if (!kind) {
        // The ready-made key is kept only if it is one Life Is has. An older download has neither it nor "Safe for".
        const ready = readyByKey(cellOf(row, 'Ready-made key'));
        const id = (await c.tx.run('INSERT INTO kinds (owner_id, name, key, icon, unit, activity, guard, ready, safe_for, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [c.owner, name, labelKey(name), clean(cellOf(row, 'Icon'), 16), units.canonical(clean(cellOf(row, 'Usual unit'), 20)), clean(cellOf(row, 'For activity'), 60), guardOfKindName(name), ready?.key ?? null, yesOf(cellOf(row, 'Safe for')) ? 1 : 0, c.at])).lastId;
        kind = { id, fields: new Map() };
        kinds.set(labelKey(name), kind);
        madeNow.add(id);
        madeKinds += 1;
      }
      // Fields are added only to a kind made here; a kind that was already kept keeps the fields it has.
      const fieldName = clean(cellOf(row, 'Field'), 60);
      const type = cellOf(row, 'Field is');
      if (madeNow.has(kind.id) && fieldName && ['text', 'number', 'choice', 'yesno', 'date', 'link'].includes(type) && !kind.fields.has(labelKey(fieldName))) {
        const choices = type === 'choice' ? listOf(cellOf(row, 'Choices')) : [];
        if (type !== 'choice' || choices.length) {
          const shown = shownWhen(cellOf(row, 'Field shown when'));
          const id = (await c.tx.run('INSERT INTO kind_fields (kind_id, name, key, type, unit, choices, sort_order, shown_for) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [kind.id, fieldName, labelKey(fieldName), type, type === 'number' ? clean(cellOf(row, 'Field unit'), 20) : null, choices.length ? JSON.stringify(choices) : null, kind.fields.size, shown])).lastId;
          kind.fields.set(labelKey(fieldName), { id, type, choices });
        }
      }
    }

    // The columns that are one kind's own field ("Fabric: Width").
    const batteryCount = (size: string, n: string): number | null => { const k = Number(n); return clean(size, 20) && Number.isInteger(k) && k >= 1 && k <= 999 ? k : null; };
    const base = new Set(['name', 'kind', 'place', 'amount', 'unit', 'running low at', 'notes', 'for activities', 'barcode', 'make or model', 'serial number', 'bought on', 'bought at', 'cost', 'worth now', 'warranty until', 'photo file', 'battery size', 'battery count', 'asset number', 'insured', 'no longer have', 'gone on', 'gone to', 'gone price']);
    const own = t.headers.filter((h) => !base.has(h) && h.includes(': ')).map((h) => ({ heading: h, kind: labelKey(h.slice(0, h.indexOf(': '))), field: labelKey(h.slice(h.indexOf(': ') + 2)) }));

    const kept = await c.tx.all<{ name: string; place_id: number | null }>('SELECT name, place_id FROM items WHERE owner_id = ?', [c.owner]);
    // Asset numbers: one given in the file is kept when nothing has it; otherwise the next one in order.
    const taken = new Set((await c.tx.all<{ n: number }>('SELECT asset_no AS n FROM items WHERE owner_id = ?', [c.owner])).map((r) => r.n));
    let nextAsset = Math.max(0, ...taken);
    const seen = new Seen(kept.map((i) => `${labelKey(i.name)}\n${labelKey(i.place_id === null ? '' : book.pathOf(i.place_id))}`));
    const fresh = new Map<string, number>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Name'), 200);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const placeText = cellOf(row, 'Place');
      const key = `${labelKey(name)}\n${labelKey(book.normal(placeText))}`;
      if (seen.take(key)) { d.already += 1; continue; }
      const kindName = clean(cellOf(row, 'Kind'), 80) ?? 'Things';
      let kind = kinds.get(labelKey(kindName));
      if (!kind) {
        const id = (await c.tx.run('INSERT INTO kinds (owner_id, name, key, guard, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, kindName, labelKey(kindName), guardOfKindName(kindName), c.at])).lastId;
        kind = { id, fields: new Map() };
        kinds.set(labelKey(kindName), kind);
        madeKinds += 1;
      }
      const placeId = placeText ? await book.ensure(placeText) : null;
      const quantity = numberOf(cellOf(row, 'Amount'));
      const price = centsOf(cellOf(row, 'Cost'));
      const worth = centsOf(cellOf(row, 'Worth now'));
      let assetNo = assetNumber(cellOf(row, 'Asset number'));
      if (assetNo === null || assetNo < 1 || taken.has(assetNo)) { do nextAsset += 1; while (taken.has(nextAsset)); assetNo = nextAsset; }
      taken.add(assetNo);
      const goneOn = dayOf(cellOf(row, 'Gone on')) ? cellOf(row, 'Gone on') : '';
      const goneHow = (GONE_HOW as readonly string[]).includes(labelKey(cellOf(row, 'No longer have'))) ? labelKey(cellOf(row, 'No longer have')) : 'thrown';
      const made = await c.tx.run(
        `INSERT INTO items (owner_id, kind_id, name, quantity, unit, place_id, low_at, note, barcode, bought_on, bought_at, price_cents, value_cents, serial, model, warranty_until, battery_size, battery_count,
           asset_no, insured, gone_on, gone_how, gone_to, gone_cents, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.owner, kind.id, name, quantity !== null && quantity >= 0 ? quantity : null, units.canonical(clean(cellOf(row, 'Unit'), 20)), placeId,
          numberOf(cellOf(row, 'Running low at')), clean(row.notes, 5000), clean(cellOf(row, 'Barcode').replace(/[^0-9A-Za-z]/g, '').toUpperCase(), 40),
          dayOf(cellOf(row, 'Bought on')), clean(cellOf(row, 'Bought at'), 120), price, worth, clean(cellOf(row, 'Serial number'), 120), clean(cellOf(row, 'Make or model'), 120),
          dayOf(cellOf(row, 'Warranty until')), clean(cellOf(row, 'Battery size'), 20) || null, batteryCount(cellOf(row, 'Battery size'), cellOf(row, 'Battery count')), assetNo, yesOf(cellOf(row, 'Insured')) ? 1 : 0,
          goneOn ? dayOf(goneOn) : null, goneOn ? goneHow : null, goneOn ? clean(cellOf(row, 'Gone to'), 200) : null, goneOn ? centsOf(cellOf(row, 'Gone price')) : null, c.at, c.at]);
      const id = made.lastId;
      fresh.set(key, fresh.get(key) ?? id);
      // Who a private thing is shared with: the people here with those sign-in names. Only a private thing can be shared.
      if ((await c.tx.get<{ guard: string | null }>('SELECT guard FROM kinds WHERE id = ?', [kind.id]))?.guard) {
        for (const person of new Set(listOf(cellOf(row, 'Shared with')))) {
          const found = await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [person]);
          if (found && found.id !== c.owner) await c.tx.run('INSERT OR IGNORE INTO item_shares (item_id, user_id, created_at) VALUES (?, ?, ?)', [id, found.id, c.at]);
        }
      }
      d.fresh += 1;
      for (const [n, activity] of [...new Map(listOf(cellOf(row, 'For activities')).map((a) => [labelKey(a), a])).entries()].slice(0, 20).entries()) {
        void n;
        await c.tx.run('INSERT INTO item_activities (item_id, activity, key) VALUES (?, ?, ?)', [id, cut(activity[1], 60), activity[0]]);
      }
      let lost = false;
      for (const column of own) {
        if (column.kind !== labelKey(kindName)) continue;
        const text = (row[column.heading] ?? '').trim();
        if (!text) continue;
        const field = kind.fields.get(column.field);
        if (!field) { lost = true; continue; }
        let stored: string | null = null;
        if (field.type === 'number') stored = numberOf(text) === null ? null : String(numberOf(text));
        else if (field.type === 'yesno') stored = yesOf(text) ? '1' : /^(no|n|false|0)$/i.test(text) ? '0' : null;
        else if (field.type === 'date') stored = dayOf(text);
        else if (field.type === 'choice') stored = field.choices.find((choice) => labelKey(choice) === labelKey(text)) ?? null;
        else stored = clean(text, 2000);
        if (stored === null) lost = true;
        else await c.tx.run('INSERT INTO item_values (item_id, field_id, value) VALUES (?, ?, ?)', [id, field.id, stored]);
      }
      if (lost) d.unlinked += 1;
      await noteHistory(c.tx, c.owner, { item_id: id }, { what: 'added', to_place: placeId ? book.pathOf(placeId) : null, day: c.today, at: c.at });
      const photo = cellOf(row, 'Photo file');
      if (photo) d.pending.push({ file: photo, as: 'thing-photo', id });
    }
    // The fields of their own that people gave the things that came in now.
    const ownSeen = new Map<number, Set<string>>();
    for (const row of tableOf(c.files, 'thing-own-fields.csv')?.rows ?? []) {
      const id = fresh.get(`${labelKey(cellOf(row, 'Thing'))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`);
      const name = clean(cellOf(row, 'Field'), 60);
      const value = clean(cellOf(row, 'Value'), 2000);
      if (id === undefined || !name || !value) continue;
      const have = ownSeen.get(id) ?? new Set<string>();
      if (have.has(labelKey(name)) || have.size >= 30) continue;
      have.add(labelKey(name));
      ownSeen.set(id, have);
      await c.tx.run('INSERT INTO item_fields (item_id, name, value, sort_order) VALUES (?, ?, ?, ?)', [id, name, value, have.size]);
    }
    // The owner's manual picked for a thing that came in now. Only a link to the Internet Archive's own site is kept, and never for a gun or ammunition.
    for (const row of tableOf(c.files, 'thing-manuals.csv')?.rows ?? []) {
      const id = fresh.get(`${labelKey(cellOf(row, 'Thing'))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`);
      const title = clean(cellOf(row, 'Manual'), 300);
      const link = cellOf(row, 'Link');
      const manual = manualId(link.slice(manualLink('').length));
      if (id === undefined || !title || !manual || link !== manualLink(manual)) continue;
      await c.tx.run('INSERT OR IGNORE INTO item_manuals (item_id, archive_id, title, created_at) SELECT i.id, ?, ?, ? FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.id = ? AND k.guard IS NULL', [manual, title, c.at, id]);
    }
    // What the things that came in now are safe for. A missing, unknown or doubtful answer is "not sure": no row, never a yes.
    const answered = new Set<string>();
    for (const row of tableOf(c.files, 'thing-safe-for.csv')?.rows ?? []) {
      const id = fresh.get(`${labelKey(cellOf(row, 'Thing'))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`);
      if (id === undefined) continue;
      const use = labelKey(cellOf(row, 'Use'));
      const answer = labelKey(cellOf(row, 'Answer'));
      if (!(SAFE_USES as readonly string[]).includes(use) || (answer !== 'yes' && answer !== 'no') || answered.has(`${id}:${use}`)) continue;
      const temp = numberOf(cellOf(row, 'Highest temperature (F)'));
      const stoves = listOf(cellOf(row, 'Stoves')).map(labelKey).filter((x) => (STOVES as readonly string[]).includes(x));
      const note = clean(cellOf(row, 'Note'), MAX_SAFE_NOTE);
      const heat = answer === 'yes' && (use === 'oven' || use === 'broiler') && temp !== null && Number.isInteger(temp) && temp >= MIN_TEMP_F && temp <= MAX_TEMP_F ? temp : null;
      const on = answer === 'yes' && use === 'stovetop' ? STOVES.filter((x) => stoves.includes(x)) : [];
      answered.add(`${id}:${use}`);
      await c.tx.run('INSERT INTO item_safe_for (item_id, use, answer, max_temp_f, stoves, note) VALUES (?, ?, ?, ?, ?, ?)', [id, use, answer, heat, on.length ? on.join(',') : null, note]);
    }
    // The pieces of the things that came in now (a download from before pieces has no such file), and the Upkeep job a piece's
    // replacing made when that job is already kept under its usual name.
    const pieceCount = new Map<number, number>();
    for (const row of tableOf(c.files, 'thing-pieces.csv')?.rows ?? []) {
      const id = fresh.get(`${labelKey(cellOf(row, 'Thing'))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`);
      const name = clean(cellOf(row, 'Piece'), 120);
      if (id === undefined || !name) continue;
      const count = pieceCount.get(id) ?? 0;
      if (count >= 60) continue;
      pieceCount.set(id, count + 1);
      const quantity = numberOf(cellOf(row, 'How many'));
      const state = labelKey(cellOf(row, 'State'));
      const n = numberOf(cellOf(row, 'Replace every'));
      const unit = labelKey(cellOf(row, 'Replace every (unit)'));
      const repeats = n !== null && Number.isInteger(n) && n > 0 && n <= 1000 && ['day', 'week', 'month', 'year'].includes(unit);
      const thingName = clean(cellOf(row, 'Thing'), 200) ?? '';
      const job = repeats ? await c.tx.get<{ id: number }>('SELECT id FROM upkeep_jobs WHERE owner_id = ? AND name = ? ORDER BY id LIMIT 1', [c.owner, `${thingName}: new ${name}`.slice(0, 200)]) : undefined;
      await c.tx.run('INSERT INTO item_pieces (item_id, name, quantity, place, state, every_n, every_unit, job_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, name, quantity !== null && Number.isInteger(quantity) && quantity >= 1 && quantity <= 1000 ? quantity : 1, clean(cellOf(row, 'Where it is kept'), 120),
          ['here', 'missing', 'broken'].includes(state) ? state : 'here', repeats ? n : null, repeats ? unit : null, job?.id ?? null, count + 1, c.at]);
      const on = dayOf(cellOf(row, 'Last checked'));
      if (on) await c.tx.run('UPDATE items SET pieces_checked_on = ?, pieces_checked_missing = ? WHERE id = ?', [on, Math.max(0, Math.floor(numberOf(cellOf(row, 'Missing at last check')) ?? 0)), id]);
    }
    // Links between things (a charger and what it powers): both ends are found among everything kept, by name and place. Gone or
    // private things are skipped, as is a link already there.
    const ends = new Map<string, number>();
    for (const i of await c.tx.all<{ id: number; name: string; place_id: number | null; guard: string | null }>('SELECT i.id, i.name, i.place_id, k.guard FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? ORDER BY i.id DESC', [c.owner])) {
      if (!i.guard) ends.set(`${labelKey(i.name)}
${labelKey(i.place_id === null ? '' : book.pathOf(i.place_id))}`, i.id);
    }
    for (const row of tableOf(c.files, 'thing-links.csv')?.rows ?? []) {
      const from = ends.get(`${labelKey(cellOf(row, 'From'))}
${labelKey(book.normal(cellOf(row, 'From place')))}`);
      const to = ends.get(`${labelKey(cellOf(row, 'To'))}
${labelKey(book.normal(cellOf(row, 'To place')))}`);
      if (from === undefined || to === undefined || from === to) continue;
      await c.tx.run('INSERT OR IGNORE INTO thing_links (owner_id, from_thing_id, to_thing_id, kind, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, from, to, 'powers', c.at]);
    }
    // The papers of the things that came in now.
    for (const row of tableOf(c.files, 'thing-papers.csv')?.rows ?? []) {
      const key = `${labelKey(cellOf(row, 'Thing'))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`;
      const id = fresh.get(key);
      const file = cellOf(row, 'File');
      if (id !== undefined && file) d.pending.push({ file, as: 'thing-paper', id, kind: cellOf(row, 'Kind of paper'), name: cellOf(row, 'Name') });
    }
    const extra = [madeKinds ? `${madeKinds} kind${madeKinds === 1 ? '' : 's'} of thing made` : '', book.made ? `${book.made} place${book.made === 1 ? '' : 's'} made` : ''].filter(Boolean).join(', ');
    if (extra) d.note = extra;
    return d;
  },

  async recipes(c) {
    const d = blank();
    const t = tableOf(c.files, 'recipes.csv');
    if (!t) return d;
    const kept = await seenAll<{ title: string; first: string | null }>(c,
      `SELECT r.title, (SELECT l.text FROM recipe_lines l WHERE l.recipe_id = r.id AND l.part = 'ingredients' AND l.is_heading = 0 ORDER BY l.sort_order LIMIT 1) AS first FROM recipes r WHERE HOUSE(r.owner_id)`);
    const seen = new Seen(kept.map((r) => recipeKey(r.title, r.first)));
    for (const [at, row] of t.rows.entries()) {
      const title = clean(cellOf(row, 'Title'), 200);
      if (!title) { skip(d, at, 'it has no title'); continue; }
      d.found += 1;
      const ingredients = (row.ingredients ?? '').replace(/\r/g, '');
      const steps = (row.steps ?? '').replace(/\r/g, '');
      if (seen.take(recipeKey(title, ingredients))) { d.already += 1; continue; }
      const servings = numberOf(cellOf(row, 'Servings'));
      const minutes = (text: string) => { const n = wholeOf(text); return n !== null && n >= 0 && n <= 100_000 ? n : null; };
      const tags = [...new Set(cellOf(row, 'Tags').split(/[,;]/).map((s) => s.trim()).filter(Boolean))].sort();
      // An older download has no stars, nutrition or day added: the recipe then has none, and is added today.
      const stars = numberOf(cellOf(row, 'Rating'));
      const added = dayOf(cellOf(row, 'Added on'));
      const made = await c.tx.run(
        `INSERT INTO recipes (title, description, servings, prep_minutes, cook_minutes, source_url, original_text, notes, owner_id, created_at, updated_at, rating, nutrition)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
        [title, clean(row.description, 5000), servings !== null && servings > 0 && servings <= 1000 ? servings : null, minutes(cellOf(row, 'Prep minutes')), minutes(cellOf(row, 'Cook minutes')),
          clean(cellOf(row, 'Source address'), 1000), row.notes?.trim() || null, c.owner, added ? `${added}T12:00:00+00:00` : c.at, c.at,
          stars !== null && stars >= 0.5 && stars <= 5 && stars * 2 === Math.round(stars * 2) ? stars : null, clean(row.nutrition, 5000)]);
      await setByPaths(c.tx, c.owner, 'recipe', made.lastId, tags, c.at);
      const parts: ['ingredients' | 'steps', ReturnType<typeof splitLines>][] = [['ingredients', splitLines(ingredients, 'ingredients')], ['steps', splitLines(steps, 'steps')]];
      for (const [part, lines] of parts) {
        for (const [i, line] of lines.entries()) {
          let quantity: number | null = null;
          let unit: string | null = null;
          let ingredient: number | null = null;
          if (part === 'ingredients' && !line.is_heading) {
            // A line with choices ("1 lb ground meat: turkey or beef") is read by its amount and its first choice.
            const choices = readChoices(line.text);
            const parsed = units.parseLine(choices ? choices.head : line.text);
            quantity = parsed.quantity;
            unit = parsed.unit;
            ingredient = await ingredientFor(c.tx, c.owner, choices ? choices.choices[0]! : parsed.name);
          }
          await c.tx.run('INSERT INTO recipe_lines (recipe_id, part, is_heading, text, quantity, unit, ingredient_id, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [made.lastId, part, line.is_heading ? 1 : 0, cut(line.text, 5000), quantity, unit, ingredient, i]);
        }
      }
      for (const [i, one] of listOf(cellOf(row, 'Cooked in')).slice(0, 40).entries()) {
        const m = /^(.*?)\s+x(\d+(?:\.\d+)?)$/.exec(one);
        const count = m ? Number(m[2]) : 1;
        await c.tx.run('INSERT INTO recipe_equipment (recipe_id, item_id, label, quantity, note, sort_order) VALUES (?, NULL, ?, ?, NULL, ?)', [made.lastId, cut(m ? m[1]! : one, 200), count > 0 && count <= 1000 ? count : 1, i]);
      }
      for (const [i, step] of prepFromText(cellOf(row, 'Prep reminders')).entries()) {
        await c.tx.run('INSERT INTO prep_steps (owner_id, recipe_id, words, rule, at_time, hours, remind, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [c.owner, made.lastId, step.words, step.rule, step.at ?? null, step.hours ?? null, step.remind === false ? 0 : 1, i]);
      }
      d.fresh += 1;
    }
    return d;
  },

  async meals(c) {
    const d = blank();
    const t = tableOf(c.files, 'meal-plan.csv');
    if (!t) return d;
    const recipes = new Map<string, number>();
    for (const r of await seenAll<{ id: number; title: string }>(c, 'SELECT id, title FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC')) recipes.set(labelKey(r.title), r.id);
    // The person's own meal names come first (a download from before them has none), so a meal can sit under one.
    const names = new Map((await c.tx.all<{ id: number; key: string }>('SELECT id, key FROM meal_names WHERE owner_id = ?', [c.owner])).map((n) => [n.key, n.id]));
    let order = (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM meal_names WHERE owner_id = ?', [c.owner]))?.n ?? 3;
    for (const row of tableOf(c.files, 'meal-names.csv')?.rows ?? []) {
      const name = clean(cellOf(row, 'Meal name'), 40);
      const key = name ? labelKey(name) : '';
      const time = cellOf(row, 'Eat at');
      if (!name || names.has(key) || ['breakfast', 'lunch', 'dinner', 'snack', 'snacks'].includes(key) || names.size >= 50) continue;
      order += 1;
      names.set(key, (await c.tx.run('INSERT INTO meal_names (owner_id, name, key, eat_time, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [c.owner, name, key, /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null, order, c.at])).lastId);
    }
    const kept = await seenAll<{ day: string; meal: string; recipe: string | null; title: string | null; any_time: number; meal_name_id: number | null }>(c,
      'SELECT m.day, m.meal, r.title AS recipe, m.title, m.any_time, m.meal_name_id FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id WHERE HOUSE(m.owner_id)');
    const slotOf = (m: { meal: string; any_time: number | boolean; meal_name_id: number | null }) => (m.any_time ? 'any' : m.meal_name_id !== null ? `n${m.meal_name_id}` : m.meal);
    const seen = new Seen(kept.map((m) => `${m.day}\n${slotOf(m)}\n${labelKey(m.recipe ?? m.title ?? '')}`));
    for (const [at, row] of t.rows.entries()) {
      const day = dayOf(cellOf(row, 'Day'));
      const meal = cellOf(row, 'Meal').toLowerCase();
      const recipe = cellOf(row, 'Recipe');
      const other = clean(cellOf(row, 'Or something else'), 200);
      if (!day) { skip(d, at, 'its day is not a day'); continue; }
      if (!['breakfast', 'lunch', 'dinner', 'snack'].includes(meal)) { skip(d, at, 'it is not breakfast, lunch, dinner or a snack'); continue; }
      if (!recipe && !other) { skip(d, at, 'it says no recipe and no meal'); continue; }
      d.found += 1;
      const anyTime = yesOf(cellOf(row, 'Any time'));
      const nameId = anyTime ? null : names.get(labelKey(cellOf(row, 'Meal name'))) ?? null;
      if (seen.take(`${day}\n${slotOf({ meal, any_time: anyTime, meal_name_id: nameId })}\n${labelKey(recipe || other || '')}`)) { d.already += 1; continue; }
      const id = recipe ? recipes.get(labelKey(recipe)) ?? null : null;
      if (recipe && id === null) d.unlinked += 1;
      const servings = numberOf(cellOf(row, 'Servings'));
      const eatAt = cellOf(row, 'Eat at');
      const made = await c.tx.run('INSERT INTO meal_plan (owner_id, day, meal, recipe_id, title, servings, cooked_on, eat_time, meal_name_id, any_time, leftover, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, day, meal, id, id === null ? clean(recipe || other, 200) : clean(other, 200), servings !== null && servings > 0 && servings <= 1000 ? servings : null, dayOf(cellOf(row, 'Cooked on')),
          /^([01]\d|2[0-3]):[0-5]\d$/.test(eatAt) ? eatAt : null, nameId, anyTime ? 1 : 0, yesOf(cellOf(row, 'Leftover')) ? 1 : 0, clean(row.note, 500), c.at]);
      for (const [i, step] of prepFromText(cellOf(row, 'Prep reminders')).entries()) {
        await c.tx.run('INSERT INTO prep_steps (owner_id, meal_plan_id, words, rule, at_time, hours, remind, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [c.owner, made.lastId, step.words, step.rule, step.at ?? null, step.hours ?? null, step.remind === false ? 0 : 1, i]);
      }
      d.fresh += 1;
    }
    // The weeks the person saved (a download from before them has none). A week by a name that is kept already is left as it is.
    const weeks = new Map<string, { name: string; meals: Record<string, unknown>[] }>();
    for (const row of tableOf(c.files, 'week-templates.csv')?.rows ?? []) {
      const name = clean(cellOf(row, 'Week'), 60);
      const weekday = wholeOf(cellOf(row, 'Day of the week'));
      const meal = cellOf(row, 'Meal').toLowerCase();
      if (!name || weekday === null || weekday < 1 || weekday > 7 || !['breakfast', 'lunch', 'dinner', 'snack'].includes(meal)) continue;
      const recipe = cellOf(row, 'Recipe');
      const other = clean(cellOf(row, 'Or something else'), 200);
      if (!recipe && !other) continue;
      const servings = numberOf(cellOf(row, 'Servings'));
      const one = weeks.get(name.toLowerCase()) ?? { name, meals: [] };
      const id = recipe ? recipes.get(labelKey(recipe)) ?? null : null;
      one.meals.push({
        weekday: weekday - 1, meal, recipe_id: id, recipe_title: id !== null ? recipe : null, title: id === null ? clean(recipe || other, 200) : null,
        servings: servings !== null && servings > 0 && servings <= 1000 ? servings : null,
        meal_name: clean(cellOf(row, 'Meal name'), 40), any_time: yesOf(cellOf(row, 'Any time')), leftover: yesOf(cellOf(row, 'Leftover')), note: clean(row.note, 500),
      });
      weeks.set(name.toLowerCase(), one);
    }
    if (weeks.size > 0) {
      const have = await c.tx.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'week_templates'", [c.owner]);
      let list: { id: number; name: string; meals: unknown[] }[] = [];
      try { const given = JSON.parse(have?.value ?? '[]') as unknown; list = Array.isArray(given) ? given : []; } catch { list = []; }
      let made = 0;
      for (const week of weeks.values()) {
        if (list.some((t) => String(t.name).toLowerCase() === week.name.toLowerCase()) || list.length >= 50) continue;
        list.push({ id: Math.max(0, ...list.map((t) => Number(t.id) || 0)) + 1, name: week.name, meals: week.meals });
        made += 1;
      }
      if (made > 0) {
        await c.tx.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [c.owner, 'week_templates', JSON.stringify(list)]);
        d.note = `${made} saved week${made === 1 ? '' : 's'} brought in`;
      }
    }
    return d;
  },

  /** The days recipes were cooked. A day with the same words on the same recipe is left as it is. */
  async cooked(c) {
    const d = blank();
    const t = tableOf(c.files, 'recipe-cooked.csv');
    if (!t) return d;
    const recipes = new Map<string, number>();
    for (const r of await seenAll<{ id: number; title: string }>(c, 'SELECT id, title FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC')) recipes.set(labelKey(r.title), r.id);
    const seen = new Seen((await c.tx.all<{ recipe_id: number; day: string; note: string | null }>('SELECT recipe_id, day, note FROM recipe_cooked WHERE owner_id = ?', [c.owner]))
      .map((x) => `${x.recipe_id}|${x.day}|${labelKey(x.note ?? '')}`));
    for (const [at, row] of t.rows.entries()) {
      const recipe = recipes.get(labelKey(cellOf(row, 'Recipe')));
      const day = dayOf(cellOf(row, 'Day'));
      if (!day) { skip(d, at, 'its day is not a day'); continue; }
      if (recipe === undefined) { skip(d, at, 'that recipe is not kept'); continue; }
      d.found += 1;
      const note = clean(cellOf(row, 'Note'), 300);
      if (seen.take(`${recipe}|${day}|${labelKey(note ?? '')}`)) { d.already += 1; continue; }
      await c.tx.run('INSERT INTO recipe_cooked (owner_id, recipe_id, day, note, auto, created_at) VALUES (?, ?, ?, ?, 0, ?)', [c.owner, recipe, day, note, c.at]);
      d.fresh += 1;
    }
    return d;
  },

  /** A fix for a recipe step. A recipe not kept, or a step it no longer has, is skipped. A step that already has a fix is left as it is. */
  async stepfixes(c) {
    const d = blank();
    const t = tableOf(c.files, 'cooking-step-fixes.csv');
    if (!t) return d;
    const recipes = new Map<string, number>();
    for (const r of await seenAll<{ id: number; title: string }>(c, 'SELECT id, title FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC')) recipes.set(labelKey(r.title), r.id);
    const steps = new Map<number, Set<string>>();
    const groups = new Map<string, { at: number; recipe: number; step: string; uses: { name: string; amount: string | null }[] }>();
    for (const [at, row] of t.rows.entries()) {
      const title = cellOf(row, 'Recipe');
      const step = stepKey(cellOf(row, 'Step'));
      if (!title || !step) { skip(d, at, 'it has no recipe or no step'); continue; }
      const recipe = recipes.get(labelKey(title));
      if (recipe === undefined) { skip(d, at, 'that recipe is not kept'); continue; }
      if (!steps.has(recipe)) {
        steps.set(recipe, new Set((await c.tx.all<{ text: string }>("SELECT text FROM recipe_lines WHERE recipe_id = ? AND part = 'steps' AND is_heading = 0", [recipe])).map((l) => stepKey(l.text))));
      }
      if (!steps.get(recipe)!.has(step)) { skip(d, at, 'that step is not in the recipe'); continue; }
      const key = `${recipe}\n${step}`;
      const group = groups.get(key) ?? { at, recipe, step, uses: [] };
      const name = clean(cellOf(row, 'Ingredient'), 80);
      if (name && group.uses.length < 20 && !group.uses.some((u) => u.name.toLowerCase() === name.toLowerCase())) group.uses.push({ name, amount: clean(cellOf(row, 'Amount'), 80) });
      groups.set(key, group);
    }
    for (const g of groups.values()) {
      d.found += 1;
      const made = await c.tx.run('INSERT OR IGNORE INTO cooking_step_fixes (recipe_id, step_key, uses, made_by, updated_at) VALUES (?, ?, ?, ?, ?)', [g.recipe, g.step, JSON.stringify(g.uses), c.owner, c.at]);
      if (made.changes > 0) d.fresh += 1;
      else d.already += 1;
    }
    return d;
  },

  /** The person's own places in dishes. Brought into the person doing the bringing-in. A dish that already has a place is left as it is. */
  async cookingplaces(c) {
    const d = blank();
    const t = tableOf(c.files, 'cooking-places.csv');
    if (!t) return d;
    const recipes = new Map<string, number>();
    for (const r of await seenAll<{ id: number; title: string }>(c, 'SELECT id, title FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC')) recipes.set(labelKey(r.title), r.id);
    const reach = await reachOf(c.tx, c.owner);
    const list = (text: string) => JSON.stringify([...new Set(text.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 10_000))].sort((a, b) => a - b).slice(0, 1000));
    for (const [at, row] of t.rows.entries()) {
      const title = cellOf(row, 'Recipe');
      const recipe = recipes.get(labelKey(title));
      if (!title) { skip(d, at, 'it has no recipe'); continue; }
      d.found += 1;
      if (recipe === undefined) { skip(d, at, 'that recipe is not kept'); continue; }
      const step = wholeOf(cellOf(row, 'Step'));
      const servings = numberOf(cellOf(row, 'Servings'));
      const day = dayOf(cellOf(row, 'Meal day'));
      const meals = day ? await c.tx.all<{ id: number }>(`SELECT id FROM meal_plan WHERE ${within('owner_id', reach)} AND day = ? AND meal = ? AND recipe_id = ? LIMIT 1`, [day, cellOf(row, 'Meal').toLowerCase(), recipe]) : [];
      const saved = Date.parse(cellOf(row, 'Saved at'));
      const made = await c.tx.run(
        'INSERT OR IGNORE INTO cooking_places (owner_id, recipe_id, step, servings, checked_ingredients, checked_steps, meal_plan_id, client_at, saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, recipe, step !== null && step >= 0 && step <= 10_000 ? step : 0, servings !== null && servings > 0 && servings <= 1000 ? servings : null,
          list(cellOf(row, 'Checked ingredients')), list(cellOf(row, 'Checked steps')), meals[0]?.id ?? null, Number.isFinite(saved) ? saved : Date.parse(c.at), c.at]);
      if (made.changes > 0) d.fresh += 1;
      else d.already += 1;
    }
    return d;
  },

  async grocery(c) {
    const d = blank();
    const t = tableOf(c.files, 'grocery-list.csv');
    if (!t) return d;
    const kept = await seenAll<{ label: string; done: number }>(c, 'SELECT label, done FROM grocery WHERE HOUSE(owner_id)');
    const seen = new Seen(kept.map((g) => `${labelKey(g.label)}\n${g.done}`));
    for (const [at, row] of t.rows.entries()) {
      const label = clean(cellOf(row, 'What'), 200);
      if (!label) { skip(d, at, 'it says nothing'); continue; }
      d.found += 1;
      const done = yesOf(cellOf(row, 'Got it')) ? 1 : 0;
      if (seen.take(`${labelKey(label)}\n${done}`)) { d.already += 1; continue; }
      const quantity = numberOf(cellOf(row, 'Amount'));
      // A line kept out of the budget by its own mark is not a food: it has no ingredient (a food's mark is in food-marks.csv).
      const off = yesOf(cellOf(row, 'Off budget')) ? 1 : 0;
      await c.tx.run('INSERT INTO grocery (owner_id, ingredient_id, label, quantity, unit, note, from_plan, done, off_budget, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, off ? null : await ingredientFor(c.tx, c.owner, label), label, quantity, units.canonical(clean(cellOf(row, 'Unit'), 20)), clean(row.notes, 500), yesOf(cellOf(row, 'From the week’s meals')) ? 1 : 0, done, off, c.at]);
      d.fresh += 1;
    }
    // What was kept for the next trip (a food already kept is left alone).
    const keptNext = new Seen((await seenAll<{ label: string }>(c, 'SELECT label FROM next_trip_items WHERE HOUSE(owner_id)')).map((n) => labelKey(n.label)));
    for (const [at, row] of (tableOf(c.files, 'next-trip.csv')?.rows ?? []).entries()) {
      const label = clean(cellOf(row, 'What'), 200);
      if (!label) { skip(d, at, 'it says nothing'); continue; }
      d.found += 1;
      if (keptNext.take(labelKey(label))) { d.already += 1; continue; }
      const sale = clean(cellOf(row, 'Sale ends'), 10);
      await c.tx.run('INSERT INTO next_trip_items (owner_id, ingredient_id, label, quantity, unit, note, sale_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, await ingredientFor(c.tx, c.owner, label), label, numberOf(cellOf(row, 'Amount')), units.canonical(clean(cellOf(row, 'Unit'), 20)), clean(row.notes, 500), sale && /^\d{4}-\d{2}-\d{2}$/.test(sale) ? sale : null, c.at]);
      d.fresh += 1;
    }
    // The person's own aisle order (kept only when none is kept already), and the names offered while typing (a food or a suggestion that has the name is left alone).
    const aisles = [...new Map((tableOf(c.files, 'aisle-order.csv')?.rows ?? []).map((row) => clean(cellOf(row, 'Aisle'), 60)).filter((a): a is string => a !== null).map((a) => [labelKey(a), a])).values()].slice(0, 100);
    if (aisles.length > 0 && (await ownAisleOrderOf(c.tx, c.owner)).length === 0) {
      await c.tx.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'own_aisle_order', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value", [c.owner, JSON.stringify(aisles)]);
    }
    // Foods marked taxable or a treat: marked here, never unmarked by a file.
    let marked = 0;
    for (const row of tableOf(c.files, 'food-marks.csv')?.rows ?? []) {
      const name = clean(cellOf(row, 'Food'), 120);
      const taxable = yesOf(cellOf(row, 'Taxable')) ? 1 : 0;
      const treat = yesOf(cellOf(row, 'Treat')) ? 1 : 0;
      const off = yesOf(cellOf(row, 'Off budget')) ? 1 : 0;
      const id = name && (taxable || treat || off) ? await ingredientFor(c.tx, c.owner, name) : null;
      if (id === null) continue;
      await c.tx.run('UPDATE ingredients SET taxable = MAX(taxable, ?), treat = MAX(treat, ?), off_budget = MAX(off_budget, ?) WHERE id = ?', [taxable, treat, off, id]);
      marked += 1;
    }
    const taken = new Set([
      ...(await seenAll<{ key: string }>(c, 'SELECT key FROM ingredients WHERE HOUSE(owner_id)')).map((r) => r.key),
      ...(await c.tx.all<{ key: string }>('SELECT key FROM food_suggestions WHERE owner_id = ?', [c.owner])).map((r) => r.key),
    ]);
    let suggested = 0;
    for (const row of tableOf(c.files, 'food-suggestions.csv')?.rows ?? []) {
      const name = clean(cellOf(row, 'Name'), 120);
      const key = name ? units.nameKey(name) : '';
      if (!name || !key || taken.has(key)) continue;
      taken.add(key);
      await c.tx.run('INSERT INTO food_suggestions (owner_id, name, key, created_at) VALUES (?, ?, ?, ?)', [c.owner, name, key, c.at]);
      suggested += 1;
    }
    if (marked > 0) d.note = `${marked} food${marked === 1 ? '' : 's'} marked taxable, a treat or off budget brought in`;
    if (suggested > 0) d.note = [d.note, `${suggested} name${suggested === 1 ? '' : 's'} offered while typing brought in`].filter(Boolean).join('; ');
    return d;
  },

  async pantry(c) {
    const d = blank();
    const t = tableOf(c.files, 'pantry.csv');
    if (!t) return d;
    const kept = await seenAll<{ key: string }>(c, 'SELECT i.key FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE HOUSE(p.owner_id)');
    const seen = new Seen(kept.map((p) => p.key));
    const here = ['fridge', 'freezer', 'pantry', 'spices', 'other'];
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    // More rows with the same name are more batches of the food just made.
    const made = new Map<string, { id: number; parts: { quantity: number; place_id: number | null; opened_on: string | null; expires_on: string | null; frozen_on: string | null; thawed_on: string | null }[] }>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'What'), 120);
      const key = name ? units.nameKey(name) : '';
      if (!key) { skip(d, at, 'it says nothing'); continue; }
      d.found += 1;
      const again = made.get(key);
      const amount = numberOf(cellOf(row, 'Amount'));
      if (again && amount !== null && amount > 0) {
        const word = cellOf(row, 'Where').toLowerCase();
        const way = word === 'fridge' ? 'Kitchen › Fridge' : word === 'freezer' ? 'Kitchen › Freezer' : here.includes(word) ? '' : cellOf(row, 'Where');
        again.parts.push({ quantity: amount, place_id: way ? await book.ensure(way) : null, opened_on: dayOf(cellOf(row, 'Opened on')), expires_on: dayOf(cellOf(row, 'Use by')), frozen_on: dayOf(cellOf(row, 'Frozen on')), thawed_on: dayOf(cellOf(row, 'Thawed on')) });
        continue;
      }
      if (seen.take(key)) { d.already += 1; continue; }
      const quantity = amount;
      const said = cellOf(row, 'Where');
      const older = cellOf(row, 'Older spot').toLowerCase();
      // An older download says only fridge, freezer, cabinet (pantry), spices or other. Fridge and freezer go to those places in Kitchen; the rest have no place.
      const word = said.toLowerCase();
      const path = word === 'fridge' ? 'Kitchen › Fridge' : word === 'freezer' ? 'Kitchen › Freezer' : here.includes(word) ? '' : said;
      const placeId = path ? await book.ensure(path) : null;
      const place = here.includes(older) ? older : here.includes(word) ? word : '';
      const first = { quantity: quantity !== null && quantity >= 0 ? quantity : 0, place_id: placeId, opened_on: dayOf(cellOf(row, 'Opened on')), expires_on: dayOf(cellOf(row, 'Use by')), frozen_on: dayOf(cellOf(row, 'Frozen on')), thawed_on: dayOf(cellOf(row, 'Thawed on')) };
      const added = await c.tx.run('INSERT INTO pantry (owner_id, ingredient_id, quantity, unit, location, place_id, expires_on, low_at, frozen_on, opened_on, thawed_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, await ingredientFor(c.tx, c.owner, name!), quantity !== null && quantity >= 0 ? quantity : null, units.canonical(clean(cellOf(row, 'Unit'), 20)), place || null, placeId,
          first.expires_on, numberOf(cellOf(row, 'Running low at')), first.frozen_on, first.opened_on, first.thawed_on, c.at]);
      made.set(key, { id: added.lastId, parts: [first] });
      d.fresh += 1;
    }
    // A food with more than one row is split: the pantry row holds the total and the first batch's place and days.
    for (const one of made.values()) {
      // A first row with no amount (or 0) is not a batch: the rows after it are the food.
      one.parts = one.parts.filter((p) => p.quantity > 0);
      if (one.parts.length === 0) continue;
      const total = one.parts.reduce((sum, p) => sum + p.quantity, 0);
      if (one.parts.length === 1) {
        const only = one.parts[0]!;
        await c.tx.run('UPDATE pantry SET quantity = ?, place_id = ?, expires_on = ?, frozen_on = ?, opened_on = ?, thawed_on = ? WHERE id = ?',
          [total, only.place_id, only.expires_on, only.frozen_on, only.opened_on, only.thawed_on, one.id]);
        continue;
      }
      const days = (pick: 'expires_on' | 'frozen_on' | 'thawed_on') => one.parts.map((p) => p[pick]).filter((x): x is string => Boolean(x)).sort()[0] ?? null;
      for (const p of one.parts) {
        await c.tx.run('INSERT INTO pantry_batches (pantry_id, quantity, place_id, opened_on, expires_on, frozen_on, thawed_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [one.id, p.quantity, p.place_id, p.opened_on, p.expires_on, p.frozen_on, p.thawed_on, c.at]);
      }
      await c.tx.run('UPDATE pantry SET quantity = ?, place_id = ?, expires_on = ?, frozen_on = ?, opened_on = ?, thawed_on = ? WHERE id = ?',
        [total, one.parts[0]!.place_id, days('expires_on'), days('frozen_on'), one.parts.every((p) => p.opened_on) ? one.parts[0]!.opened_on : null, days('thawed_on'), one.id]);
    }
    return d;
  },

  // The batches put up. Each is linked to the pantry food of that name when there is one (the pantry comes in on its own); no pantry rows are made here.
  async preserving(c) {
    const d = blank();
    const t = tableOf(c.files, 'preserving.csv');
    if (!t) return d;
    const foods = new Map<string, number>();
    for (const p of await seenAll<{ id: number; key: string }>(c, 'SELECT p.id, i.key FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE HOUSE(p.owner_id) ORDER BY p.id DESC')) foods.set(p.key, p.id);
    const keyOf = (what: string, method: string, made: string) => `${labelKey(what)}
${method}
${made}`;
    const things = new Map<string, number>();
    for (const i of await seenAll<{ id: number; name: string }>(c, 'SELECT i.id, i.name FROM items i JOIN kinds k ON k.id = i.kind_id WHERE HOUSE(i.owner_id) AND i.gone_on IS NULL AND k.guard IS NULL ORDER BY i.id DESC')) things.set(labelKey(i.name), i.id);
    const thing = (name: string) => (name ? things.get(labelKey(name)) ?? null : null);
    const whole = (cell: string) => Math.min(1000, Math.max(0, Math.floor(numberOf(cell) ?? 0)));
    const kept = await seenAll<{ what: string; method: string; made_on: string }>(c, 'SELECT what, method, made_on FROM preserve_batches WHERE HOUSE(owner_id)');
    const seen = new Seen(kept.map((k) => keyOf(k.what, k.method, k.made_on)));
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    for (const [at, row] of t.rows.entries()) {
      const what = clean(cellOf(row, 'What'), 120);
      const method = METHODS.find((m) => m.toLowerCase() === cellOf(row, 'Method').toLowerCase());
      const made = dayOf(cellOf(row, 'Put up on'));
      const count = numberOf(cellOf(row, 'How many'));
      if (!what) { skip(d, at, 'it says nothing'); continue; }
      if (!method || !made || count === null || !Number.isInteger(count) || count < 1 || count > 500) { skip(d, at, 'its method, day or number is not one Life Is knows'); continue; }
      d.found += 1;
      if (seen.take(keyOf(what, method, made))) { d.already += 1; continue; }
      const source = SOURCES.find((s) => s.toLowerCase() === cellOf(row, 'Recipe from').toLowerCase()) ?? null;
      const unit = UNITS.find((u) => u === cellOf(row, 'Container').toLowerCase()) ?? 'jar';
      const path = cellOf(row, 'Where');
      const placeId = path ? await book.ensure(path) : null;
      const said = cellOf(row, 'Seal check').toLowerCase();
      const sealed = !CANNING.includes(method) ? null : said === 'waiting' ? 'pending' : 'done';
      const unsealed = Math.min(count, Math.max(0, Math.floor(numberOf(cellOf(row, 'Did not seal')) ?? 0)));
      const pantryId = foods.get(units.nameKey(what)) ?? null;
      if (pantryId === null) d.unlinked += 1;
      // Jars and rings taken from things (found by name; an older download has none of these columns).
      const jarThing = thing(cellOf(row, 'Jar thing'));
      const ringThing = thing(cellOf(row, 'Ring thing'));
      const jarsTaken = whole(cellOf(row, 'Jars used'));
      const ringsTaken = whole(cellOf(row, 'Rings used'));
      await c.tx.run(
        `INSERT INTO preserve_batches (owner_id, what, method, source, made_on, count, unit, size, note, use_by, place_id, pantry_id, pantry_batch_id, seal_state, unsealed, ended_on, next_year, created_at,
           supply_size, jar_item_id, ring_item_id, jars_taken, lids_taken, rings_taken, jars_back, rings_back, gear_item_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.owner, what, method, CANNING.includes(method) ? source : null, made, count, unit, clean(cellOf(row, 'Size'), 40), clean(cellOf(row, 'Note'), 500), dayOf(cellOf(row, 'Use by')), placeId, pantryId,
          sealed, unsealed, dayOf(cellOf(row, 'Ran out on')), clean(cellOf(row, 'Put up more next year'), 500), c.at,
          clean(cellOf(row, 'Jar size used'), 40), jarThing, ringThing, jarThing === null ? 0 : jarsTaken, whole(cellOf(row, 'Lids used')), ringThing === null ? 0 : ringsTaken,
          jarThing === null ? 0 : Math.min(jarsTaken, whole(cellOf(row, 'Jars back'))), ringThing === null ? 0 : Math.min(ringsTaken, whole(cellOf(row, 'Rings back'))), thing(cellOf(row, 'Made in'))]);
      d.fresh += 1;
    }
    return d;
  },

  // The jar sizes you count. Each thing is found by its name among your things (which come in first); a size none of whose things is found is skipped.
  async preservingsupplies(c) {
    const d = blank();
    const t = tableOf(c.files, 'preserving-supplies.csv');
    if (!t) return d;
    const things = new Map<string, number>();
    for (const i of await seenAll<{ id: number; name: string }>(c, 'SELECT i.id, i.name FROM items i JOIN kinds k ON k.id = i.kind_id WHERE HOUSE(i.owner_id) AND i.gone_on IS NULL AND k.guard IS NULL ORDER BY i.id DESC')) things.set(labelKey(i.name), i.id);
    const thing = (name: string) => (name ? things.get(labelKey(name)) ?? null : null);
    const kept = new Set((await seenAll<{ size: string }>(c, 'SELECT size FROM preserve_supplies WHERE HOUSE(owner_id)')).map((s) => labelKey(s.size)));
    for (const [at, row] of t.rows.entries()) {
      const size = clean(cellOf(row, 'Size'), 40);
      if (!size) { skip(d, at, 'it says nothing'); continue; }
      d.found += 1;
      if (kept.has(labelKey(size))) { d.already += 1; continue; }
      const [jar, lid, ring] = [thing(cellOf(row, 'Empty jars')), thing(cellOf(row, 'Lids')), thing(cellOf(row, 'Rings'))];
      if (jar === null && lid === null && ring === null) { skip(d, at, 'none of its things are in your things'); continue; }
      await c.tx.run('INSERT INTO preserve_supplies (owner_id, size, jar_item_id, lid_item_id, ring_item_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [c.owner, size, jar, lid, ring, c.at]);
      kept.add(labelKey(size));
      d.fresh += 1;
    }
    return d;
  },

  // A leftover that counts as a food is linked to the pantry row of that name when there is one (the pantry is brought in on its own); no pantry rows are made here.
  async leftovers(c) {
    const d = blank();
    const t = tableOf(c.files, 'leftovers.csv');
    if (!t) return d;
    const recipes = new Map<string, number>();
    for (const r of await seenAll<{ id: number; title: string }>(c, 'SELECT id, title FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC')) recipes.set(labelKey(r.title), r.id);
    const foods = new Map<string, number>();
    for (const p of await seenAll<{ id: number; key: string }>(c, 'SELECT p.id, i.key FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE HOUSE(p.owner_id) ORDER BY p.id DESC')) foods.set(p.key, p.id);
    const kept = await seenAll<{ id: number; label: string; made_on: string }>(c, 'SELECT id, label, made_on FROM leftovers WHERE HOUSE(owner_id) ORDER BY id DESC');
    const ids = new Map<string, number>();
    for (const k of kept) ids.set(`${labelKey(k.label)}\n${k.made_on}`, k.id);
    const seen = new Seen(kept.map((k) => `${labelKey(k.label)}\n${k.made_on}`));
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    for (const [at, row] of t.rows.entries()) {
      const label = clean(cellOf(row, 'What'), 120);
      const made = dayOf(cellOf(row, 'Made on'));
      const eat = dayOf(cellOf(row, 'Eat by'));
      if (!label) { skip(d, at, 'it says nothing'); continue; }
      if (!made || !eat || dayNumber(eat) < dayNumber(made)) { skip(d, at, 'its days are not days, or the last day to eat it comes before the day it was made'); continue; }
      d.found += 1;
      const key = `${labelKey(label)}\n${made}`;
      if (seen.take(key)) { d.already += 1; continue; }
      const recipe = cellOf(row, 'Recipe');
      const recipeId = recipe ? recipes.get(labelKey(recipe)) ?? null : null;
      if (recipe && recipeId === null) d.unlinked += 1;
      const portions = numberOf(cellOf(row, 'Portions'));
      const path = cellOf(row, 'Where');
      const placeId = path ? await book.ensure(path) : null;
      const food = clean(cellOf(row, 'Food'), 120);
      const pantryId = yesOf(cellOf(row, 'Counts as food')) && food ? foods.get(units.nameKey(food)) ?? null : null;
      const amount = numberOf(cellOf(row, 'Food amount'));
      const closed = dayOf(cellOf(row, 'Closed on'));
      const said = cellOf(row, 'Outcome').toLowerCase();
      const outcome = closed ? (['eaten', 'used', 'tossed'].includes(said) ? said : 'eaten') : null;
      const added = await c.tx.run('INSERT INTO leftovers (owner_id, label, recipe_id, portions, made_on, eat_by, place_id, pantry_id, as_food, food_quantity, food_unit, closed_on, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, label, recipeId, portions !== null && portions > 0 && portions <= 1000 ? portions : null, made, eat, placeId, pantryId, pantryId === null ? 0 : 1,
          pantryId !== null && amount !== null && amount > 0 && amount < 1e7 ? amount : null, pantryId !== null && amount !== null && amount > 0 ? units.canonical(clean(cellOf(row, 'Food unit'), 20)) || null : null,
          closed, outcome, c.at]);
      if (!ids.has(key)) ids.set(key, added.lastId);
      d.fresh += 1;
    }
    // A planned meal that was for a leftover is put back on it (the meals come in before the leftovers). A meal that already has one is left alone.
    const planned = (tableOf(c.files, 'meal-plan.csv')?.rows ?? []).filter((r) => cellOf(r, 'For leftover'));
    if (planned.length > 0) {
      const meals = await c.tx.all<{ id: number; day: string; meal: string; recipe: string | null; title: string | null }>(
        'SELECT m.id, m.day, m.meal, r.title AS recipe, m.title FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id WHERE m.owner_id = ? AND m.leftover_id IS NULL ORDER BY m.id', [c.owner]);
      const taken = new Set<number>();
      for (const row of planned) {
        const id = ids.get(`${labelKey(cellOf(row, 'For leftover'))}\n${cellOf(row, 'For leftover made on')}`);
        const day = dayOf(cellOf(row, 'Day'));
        if (id === undefined || !day) continue;
        const want = labelKey(cellOf(row, 'Recipe') || clean(cellOf(row, 'Or something else'), 200) || '');
        const meal = meals.find((m) => !taken.has(m.id) && m.day === day && m.meal === cellOf(row, 'Meal').toLowerCase() && labelKey(m.recipe ?? m.title ?? '') === want);
        if (!meal) continue;
        taken.add(meal.id);
        await c.tx.run('UPDATE meal_plan SET leftover_id = ? WHERE id = ? AND leftover_id IS NULL', [id, meal.id]);
      }
    }
    return d;
  },

  async household(c) {
    const d = blank();
    const t = tableOf(c.files, 'household.csv');
    if (!t) return d;
    const seen = new Seen((await c.tx.all<{ name: string }>('SELECT name FROM household_members WHERE (owner_id = ? OR shared = 1)', [c.owner])).map((m) => labelKey(m.name)));
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Name'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      if (seen.take(labelKey(name))) { d.already += 1; continue; }
      await c.tx.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, ?)', [c.owner, name, c.at, cellOf(row, 'Shared by the whole household').trim().toLowerCase() === 'no' ? 0 : 1]);
      d.fresh += 1;
    }
    return d;
  },

  async pets(c) {
    const d = blank();
    const t = tableOf(c.files, 'pets.csv');
    if (!t) return d;
    const seen = new Seen((await c.tx.all<{ name: string }>('SELECT name FROM pets WHERE (owner_id = ? OR shared = 1)', [c.owner])).map((p) => labelKey(p.name)));
    const weights = tableOf(c.files, 'pet-weights.csv')?.rows ?? [];
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Name'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      if (seen.take(labelKey(name))) { d.already += 1; continue; }
      const made = await c.tx.run(
        'INSERT INTO pets (owner_id, name, species, breed, born_on, microchip, vet_name, vet_phone, food, note, created_at, updated_at, shared) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, name, clean(cellOf(row, 'Kind of animal'), 40), clean(cellOf(row, 'Breed'), 80), dayOf(cellOf(row, 'Born on')), clean(cellOf(row, 'Microchip number'), 40),
          clean(cellOf(row, 'Vet'), 100), clean(cellOf(row, 'Vet phone'), 40), clean(row.food, 300), clean(row.notes, 2000), c.at, c.at, cellOf(row, 'Shared by the whole household').toLowerCase() === 'no' ? 0 : 1]);
      for (const w of weights) {
        const value = numberOf(cellOf(w, 'Weight'));
        const day = dayOf(cellOf(w, 'Day'));
        const unit = clean(cellOf(w, 'Unit'), 10);
        if (labelKey(cellOf(w, 'Pet')) === labelKey(name) && value !== null && value > 0 && day && unit) {
          await c.tx.run('INSERT INTO pet_weights (pet_id, day, value, unit) VALUES (?, ?, ?, ?)', [made.lastId, day, value, unit]);
        }
      }
      d.fresh += 1;
      const photo = cellOf(row, 'Photo file');
      if (photo) d.pending.push({ file: photo, as: 'pet-photo', id: made.lastId });
    }
    return d;
  },

  /** The people you care for, and what is filed under each name. Brought into the person doing the bringing-in, and no one else. */
  async care(c) {
    const d = blank();
    const t = tableOf(c.files, 'caring.csv');
    if (!t) return d;
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    const ids = new Map<string, number>();
    const done = new Set<string>();
    let unknown = 0;
    let kept = ((await c.tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM care_people WHERE owner_id = ?', [c.owner]))?.n) ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Person'), 60);
      const part = cellOf(row, 'Part').toLowerCase();
      if (!name || part !== 'person') continue;
      d.found += 1;
      const names = cellOf(row, 'Shared with (sign-in)').split(';').map((n) => n.trim().toLowerCase()).filter(Boolean);
      const shared = names.map((n) => people.get(n)).filter((id): id is number => id !== undefined && id !== c.owner);
      unknown += names.length - shared.length;
      const known = await c.tx.get<{ id: number }>('SELECT cp.id FROM care_people cp JOIN household_members hm ON hm.id = cp.member_id WHERE cp.owner_id = ? AND hm.name = ? COLLATE NOCASE', [c.owner, name]);
      if (!known && kept >= 10) { skip(d, at, 'Life Is keeps 10 people in Caring for at most'); d.found -= 1; continue; }
      const made = await restoreCare(c.tx, c.owner, { name, relation: clean(cellOf(row, 'Title'), 60), emergency: clean(cellOf(row, 'Words'), 3000), note: clean(cellOf(row, 'Note'), 3000), people: shared }, c.at);
      ids.set(labelKey(name), made.id);
      if (made.fresh) { d.fresh += 1; kept += 1; } else d.already += 1;
      for (const person of shared) await c.tx.run('INSERT OR IGNORE INTO medicine_shares (medicine_id, user_id, created_at) SELECT m.id, ?, ? FROM medicines m WHERE m.for_member = ? AND m.owner_id = ?', [person, c.at, made.member, c.owner]);
    }
    const count = async (table: string, id: number) => ((await c.tx.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE care_id = ?`, [id]))?.n) ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const part = cellOf(row, 'Part').toLowerCase();
      if (part === 'person') continue;
      const id = ids.get(labelKey(cellOf(row, 'Person')));
      if (id === undefined) { skip(d, at, 'it is for a person who is not here'); continue; }
      const title = clean(cellOf(row, 'Title'), 120);
      const day = dayOf(cellOf(row, 'Day'));
      const twice = (key: string) => { const k = `${id}|${key}`; if (done.has(k)) return true; done.add(k); return false; };
      if (part === 'visit') {
        const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(cellOf(row, 'Time')) ? cellOf(row, 'Time') : null;
        const kind = cellOf(row, 'Kind').toLowerCase() === 'ride' ? 'ride' : 'appointment';
        if (!title || !day) { skip(d, at, 'a visit needs a title and a day'); continue; }
        if (twice(`visit|${day}|${time ?? ''}|${labelKey(title)}`)) continue;
        if (await c.tx.get("SELECT 1 AS one FROM care_visits WHERE care_id = ? AND day = ? AND COALESCE(time, '') = ? AND title = ? COLLATE NOCASE", [id, day, time ?? '', title])) continue;
        if ((await count('care_visits', id)) >= 500) { skip(d, at, 'Life Is keeps 500 visits for one person at most'); continue; }
        await c.tx.run('INSERT INTO care_visits (care_id, kind, title, day, time, place, driver, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, kind, title, day, time, clean(cellOf(row, 'Place'), 200), clean(cellOf(row, 'Who'), 80), clean(cellOf(row, 'Note'), 1000), c.at]);
      } else if (part === 'contact') {
        const name = clean(cellOf(row, 'Title'), 100);
        if (!name) { skip(d, at, 'a contact needs a name'); continue; }
        if (twice(`contact|${labelKey(name)}`)) continue;
        if (await c.tx.get('SELECT 1 AS one FROM care_contacts WHERE care_id = ? AND name = ? COLLATE NOCASE', [id, name])) continue;
        if ((await count('care_contacts', id)) >= 100) { skip(d, at, 'Life Is keeps 100 contacts for one person at most'); continue; }
        const phone = clean(cellOf(row, 'Phone'), 40);
        await c.tx.run('INSERT INTO care_contacts (care_id, name, role, phone, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [id, name, clean(cellOf(row, 'Who'), 100), phone && /^[0-9 ()+\-.,x#]{3,40}$/i.test(phone) ? phone : null, clean(cellOf(row, 'Note'), 1000), c.at]);
      } else if (part === 'paper') {
        const name = clean(cellOf(row, 'Title'), 120);
        const where = clean(cellOf(row, 'Place'), 200);
        const note = clean(cellOf(row, 'Note'), 500);
        if (!name) { skip(d, at, 'a paper needs a name'); continue; }
        // A paper is kept by name and date only: a file that carries a number on one is not brought in.
        if (hasPaperNumber(name) || hasPaperNumber(where) || hasPaperNumber(note)) { skip(d, at, 'papers are kept by name and date only, without their numbers'); continue; }
        if (twice(`paper|${labelKey(name)}`)) continue;
        if (await c.tx.get('SELECT 1 AS one FROM care_papers WHERE care_id = ? AND name = ? COLLATE NOCASE', [id, name])) continue;
        if ((await count('care_papers', id)) >= 100) { skip(d, at, 'Life Is keeps 100 papers for one person at most'); continue; }
        await c.tx.run('INSERT INTO care_papers (care_id, name, held_on, where_kept, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, name, day, where, note, c.at]);
      } else if (part === 'note') {
        const words = clean(cellOf(row, 'Words'), 600);
        if (!words || !day) { skip(d, at, 'a note needs words and a day'); continue; }
        const written = !Number.isNaN(Date.parse(cellOf(row, 'Written at'))) && cellOf(row, 'Written at') ? cellOf(row, 'Written at') : c.at;
        if (twice(`note|${written}|${labelKey(words)}`)) continue;
        if (await c.tx.get('SELECT 1 AS one FROM care_log WHERE care_id = ? AND written_at = ? AND words = ?', [id, written, words])) continue;
        if ((await count('care_log', id)) >= 2000) { skip(d, at, 'The care log holds 2000 notes at most'); continue; }
        const by = cellOf(row, 'Who');
        await c.tx.run('INSERT INTO care_log (care_id, author_id, day, words, written_at) VALUES (?, ?, ?, ?, ?)', [id, (by ? people.get(by.toLowerCase()) : undefined) ?? c.owner, day, words, written]);
      }
    }
    d.unlinked += unknown;
    if (unknown) d.note = `${unknown} sign-in name${unknown === 1 ? '' : 's'} a person was shared with ${unknown === 1 ? 'is' : 'are'} not here, so ${unknown === 1 ? 'it was' : 'they were'} left out`;
    return d;
  },

  async medicines(c) {
    const d = blank();
    const t = tableOf(c.files, 'medicines.csv');
    if (!t) return d;
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    const members = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1)', [c.owner])).map((m) => [labelKey(m.name), m.id]));
    const pets = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM pets WHERE (owner_id = ? OR shared = 1) ORDER BY id DESC', [c.owner])).map((p) => [labelKey(p.name), p.id]));
    const keyOf = (name: string, pet: string, member: string) => `${labelKey(name)}|${labelKey(pet)}|${labelKey(member)}`;
    const seen = new Seen((await c.tx.all<{ name: string; pet: string | null; member: string | null }>(
      'SELECT m.name, pt.name AS pet, hm.name AS member FROM medicines m LEFT JOIN pets pt ON pt.id = m.for_pet LEFT JOIN household_members hm ON hm.id = m.for_member WHERE m.owner_id = ?', [c.owner]))
      .map((m) => keyOf(m.name, m.pet ?? '', m.member ?? '')));
    const doses = tableOf(c.files, 'medicine-doses.csv')?.rows ?? [];
    let unknown = 0;
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Medicine'), 120);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const petName = clean(cellOf(row, 'For (pet)'), 80) ?? '';
      const memberName = clean(cellOf(row, 'For (household)'), 80) ?? '';
      if (seen.take(keyOf(name, petName, memberName))) { d.already += 1; continue; }
      // A medicine is never moved to someone else: for a pet that isn't here it is left out, and said.
      const forPet = petName ? pets.get(labelKey(petName)) ?? null : null;
      if (petName && forPet === null) { skip(d, at, `the pet ${petName} is not here`); d.found -= 1; continue; }
      let forMember: number | null = null;
      if (memberName && !petName) {
        forMember = members.get(labelKey(memberName)) ?? null;
        if (forMember === null) {
          forMember = (await c.tx.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, 0)', [c.owner, memberName, c.at])).lastId;
          members.set(labelKey(memberName), forMember);
        }
      }
      const whole = (text: string, least: number, most: number) => { const n = numberOf(text); return n !== null && Number.isInteger(n) && n >= least && n <= most ? n : null; };
      const names = cellOf(row, 'Shared with (sign-in)').split(';').map((n) => n.trim().toLowerCase()).filter(Boolean);
      const shared = names.map((n) => people.get(n)).filter((id): id is number => id !== undefined && id !== c.owner);
      unknown += names.length - shared.length;
      const places = cellOf(row, 'Shown in (routine > time)').split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
        const cut = p.lastIndexOf(' > ');
        return cut > 0 ? { routine: clean(p.slice(0, cut), 80) ?? '', time: clean(p.slice(cut + 3), 40) ?? '' } : { routine: '', time: '' };
      }).filter((p) => p.routine && p.time);
      const kept = await restoreMedicine(c.tx, c.owner, {
        name, dose: clean(cellOf(row, 'Dose'), 200), when_taken: clean(cellOf(row, 'When taken'), 200), left: whole(cellOf(row, 'Left'), 0, 99999), per_dose: whole(cellOf(row, 'Used each dose'), 1, 99) ?? 1,
        fill_size: whole(cellOf(row, 'A refill adds'), 1, 99999), prescriber_name: clean(cellOf(row, 'Prescriber'), 120), prescriber_phone: clean(cellOf(row, 'Prescriber phone'), 40),
        pharmacy_name: clean(cellOf(row, 'Pharmacy'), 120), pharmacy_phone: clean(cellOf(row, 'Pharmacy phone'), 40), reason: clean(cellOf(row, 'What it is for'), 300), note: clean(cellOf(row, 'Notes'), 3000),
        for_pet: forPet, for_member: forMember, places, people: shared,
      }, c.at);
      // The doses taken, put back as they were (the number left already counts them).
      for (const k of doses) {
        if (keyOf(cellOf(k, 'Medicine'), cellOf(k, 'For (pet)'), cellOf(k, 'For (household)')) !== keyOf(name, petName, memberName)) continue;
        const step = kept.steps.get(`${labelKey(cellOf(k, 'Routine'))}|${labelKey(cellOf(k, 'Time'))}`);
        const day = dayOf(cellOf(k, 'Day'));
        if (step === undefined || !day) continue;
        const by = cellOf(k, 'By (sign-in)');
        await c.tx.run('INSERT OR IGNORE INTO routine_ticks (step_id, day, by_user, ticked_at) VALUES (?, ?, ?, ?)', [step, day, by ? people.get(by.toLowerCase()) ?? null : null, clean(cellOf(k, 'Taken at'), 40)]);
      }
      d.fresh += 1;
      const photo = cellOf(row, 'Photo file');
      if (photo) d.pending.push({ file: photo, as: 'medicine-photo', id: kept.id });
    }
    d.unlinked += unknown;
    if (unknown) d.note = `${unknown} sign-in name${unknown === 1 ? '' : 's'} a medicine was shared with ${unknown === 1 ? 'is' : 'are'} not here, so ${unknown === 1 ? 'it was' : 'they were'} left out`;
    return d;
  },

  async upkeep(c) {
    const d = blank();
    const t = tableOf(c.files, 'upkeep.csv');
    if (!t) return d;
    const things = new Map<string, number>();
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    for (const i of await c.tx.all<{ id: number; name: string; place_id: number | null }>('SELECT id, name, place_id FROM items WHERE owner_id = ? ORDER BY id DESC', [c.owner])) {
      things.set(`${labelKey(i.name)}\n${labelKey(i.place_id === null ? '' : book.pathOf(i.place_id))}`, i.id);
      things.set(labelKey(i.name), i.id);
    }
    const pets = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM pets WHERE (owner_id = ? OR shared = 1) ORDER BY id DESC', [c.owner])).map((p) => [labelKey(p.name), p.id]));
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    const members = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1)', [c.owner])).map((m) => [labelKey(m.name), m.id]));
    const kept = await c.tx.all<{ name: string; pet: string | null }>('SELECT j.name, p.name AS pet FROM upkeep_jobs j LEFT JOIN pets p ON p.id = j.pet_id WHERE j.owner_id = ?', [c.owner]);
    const seen = new Seen(kept.map((j) => `${labelKey(j.name)}\n${labelKey(j.pet ?? '')}`));
    const history = tableOf(c.files, 'upkeep-history.csv')?.rows ?? [];
    let membersMade = 0;
    const memberFor = async (name: string): Promise<number> => {
      let id = members.get(labelKey(name));
      if (id === undefined) { id = (await c.tx.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, 1)', [c.owner, name, c.at])).lastId; members.set(labelKey(name), id); membersMade += 1; }
      return id;
    };
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Job'), 200);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const petName = cellOf(row, 'For this pet');
      const key = `${labelKey(name)}\n${labelKey(petName)}`;
      if (seen.take(key)) { d.already += 1; continue; }
      let lost = false;
      const thing = cellOf(row, 'For this thing');
      const itemId = thing ? things.get(`${labelKey(thing)}\n${labelKey(book.normal(cellOf(row, 'Its place')))}`) ?? things.get(labelKey(thing)) ?? null : null;
      if (thing && itemId === null) lost = true;
      const petId = petName ? pets.get(labelKey(petName)) ?? null : null;
      // A care job is about its pet: without the pet it is not brought in as a job of its own.
      if (petName && petId === null) { d.found -= 1; skip(d, at, `its pet ${petName} is not kept here, so its care was left out`); continue; }
      const kind = ['job', 'bill', 'renewal', 'chore'].includes(cellOf(row, 'Kind')) ? cellOf(row, 'Kind') : 'job';
      const everyN = wholeOf(cellOf(row, 'Repeats every'));
      const everyUnit = cellOf(row, 'Repeats every (unit)');
      const reading = numberOf(cellOf(row, 'Or every (miles, hours)'));
      const repeats = everyN !== null && everyN > 0 && ['day', 'week', 'month', 'year'].includes(everyUnit);
      const signin = cellOf(row, 'Assigned to (sign-in)');
      const assignedTo = signin ? people.get(signin.toLowerCase()) ?? null : null;
      if (signin && assignedTo === null) lost = true;
      const member = cellOf(row, 'Assigned to (household)');
      const points = wholeOf(cellOf(row, 'Points'));
      const made = await c.tx.run(
        `INSERT INTO upkeep_jobs (owner_id, name, activity, item_id, every_n, every_unit, every_reading, reading_unit, first_due, assigned_to, steps, note, created_at, updated_at, kind, amount_cents, points, autopay, pet_id, assigned_member, made_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.owner, name, clean(cellOf(row, 'Activity'), 80), itemId, repeats ? everyN : null, repeats ? everyUnit : null, reading !== null && reading > 0 ? reading : null, clean(cellOf(row, 'Counted in'), 20),
          dayOf(cellOf(row, 'First due')), assignedTo, clean(row.steps, 5000), clean(row.notes, 2000), c.at, c.at, kind, centsOf(cellOf(row, 'Amount')),
          points !== null && points >= 0 ? points : null, yesOf(cellOf(row, 'Pays by itself')) ? 1 : 0, petId, member ? await memberFor(member) : null,
          // created_at above is the moment of this restore, so a download without a day, or with a broken one, gets the day of the restore.
          dayOf(cellOf(row, 'Made on')) ?? c.today]);
      const id = made.lastId;
      // A bill due on the 29th to 31st remembers that day, so a short month does not move it for good.
      await c.tx.run('UPDATE upkeep_jobs SET due_day = CAST(SUBSTR(first_due, 9, 2) AS INTEGER) WHERE id = ? AND CAST(SUBSTR(first_due, 9, 2) AS INTEGER) BETWEEN 29 AND 31', [id]);
      if (yesOf(cellOf(row, 'The landlord’s job'))) {
        await c.tx.run('UPDATE upkeep_jobs SET landlord = 1, asked_on = ?, fixed_on = ? WHERE id = ?', [dayOf(cellOf(row, 'Asked the landlord on')), dayOf(cellOf(row, 'Fixed on')), id]);
      }
      // The people it takes turns between, in order. When the sign-in whose turn it was is not here, it is whoever came after them.
      const turnKey = async (named: string) => {
        if (!named.endsWith(SIGN_IN)) return `m${await memberFor(named)}`;
        const user = people.get(named.slice(0, -SIGN_IN.length).toLowerCase());
        return user === undefined ? null : `u${user}`;
      };
      const turnList = kind === 'chore' ? listOf(cellOf(row, 'Takes turns')) : [];
      if (turnList.length >= 2) {
        const keys: (string | null)[] = [];
        for (const one of turnList) keys.push(await turnKey(one));
        const turns = [...new Set(keys.filter((k): k is string => k !== null))];
        if (turns.length < turnList.length) lost = true;
        if (turns.length >= 2) await c.tx.run('UPDATE upkeep_jobs SET turns = ?, turn_from = ? WHERE id = ?', [JSON.stringify(turns), dayOf(cellOf(row, 'Turn given by hand on')), id]);
        if (assignedTo === null && !member) {
          const at = turnList.findIndex((one) => one.toLowerCase() === `${signin}${SIGN_IN}`.toLowerCase());
          const next = [...keys.slice(at + 1), ...keys.slice(0, at + 1)].find((k) => k !== null);
          if (next) await giveTurn(c.tx, id, next);
        }
      }
      for (const [i, tool] of listOf(cellOf(row, 'Tools')).entries()) {
        const toolId = things.get(labelKey(tool));
        if (toolId === undefined) { lost = true; continue; }
        await c.tx.run('INSERT OR IGNORE INTO upkeep_tools (job_id, item_id, sort_order) VALUES (?, ?, ?)', [id, toolId, i]);
      }
      for (const [i, line] of (row.supplies ?? '').split('\n').map((s) => s.trim()).filter(Boolean).entries()) {
        const [supply, quantity, unit] = line.split('|').map((s) => s.trim());
        const supplyId = things.get(labelKey(supply ?? ''));
        if (supplyId === undefined) { lost = true; continue; }
        const q = numberOf(quantity ?? '');
        await c.tx.run('INSERT INTO upkeep_supplies (job_id, item_id, quantity, unit, sort_order) VALUES (?, ?, ?, ?, ?)', [id, supplyId, q !== null && q > 0 ? q : null, units.canonical(clean(unit, 20)), i]);
      }
      // When it was done: with the job that is new, never added to one already kept.
      for (const h of history) {
        if (labelKey(cellOf(h, 'Job')) !== labelKey(name) || labelKey(cellOf(h, 'For this pet')) !== labelKey(petName)) continue;
        const day = dayOf(cellOf(h, 'Done on'));
        if (!day) continue;
        const who = clean(cellOf(h, 'Done by'), 80);
        const minutes = wholeOf(cellOf(h, 'Minutes'));
        const hp = wholeOf(cellOf(h, 'Points'));
        await c.tx.run('INSERT INTO upkeep_done (job_id, day, done_member, done_name, reading, minutes, cost_cents, points, note, created_at, turn_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, day, who ? members.get(labelKey(who)) ?? null : null, who, numberOf(cellOf(h, 'Reading')), minutes !== null && minutes >= 0 ? minutes : null, centsOf(cellOf(h, 'Cost')), hp, clean(h.notes, 1000), c.at, turnList.length >= 2 && cellOf(h, 'Whose turn it was') ? await turnKey(cellOf(h, 'Whose turn it was')) ?? '' : '']);
      }
      if (lost) d.unlinked += 1;
      d.fresh += 1;
    }
    if (membersMade) d.note = `${membersMade} household member${membersMade === 1 ? '' : 's'} added for the chores`;
    return d;
  },

  async routines(c) {
    const d = blank();
    const t = tableOf(c.files, 'routines.csv');
    if (!t) return d;
    const things = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM items WHERE owner_id = ? ORDER BY id DESC', [c.owner])).map((i) => [labelKey(i.name), i.id]));
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    const members = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1)', [c.owner])).map((m) => [labelKey(m.name), m.id]));
    const pets = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM pets WHERE (owner_id = ? OR shared = 1) ORDER BY id DESC', [c.owner])).map((p) => [labelKey(p.name), p.id]));
    const kept = new Set((await c.tx.all<{ name: string }>('SELECT name FROM routines WHERE owner_id = ?', [c.owner])).map((r) => labelKey(r.name)));
    const history = tableOf(c.files, 'routine-history.csv')?.rows ?? [];
    const tickRows = tableOf(c.files, 'routine-ticks.csv')?.rows ?? [];
    // One row for each step: the steps of a routine are the rows that share its name, in the order they come.
    const groups = new Map<string, { name: string; at: number; rows: Record<string, string>[] }>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Routine'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      const g = groups.get(labelKey(name)) ?? { name, at, rows: [] };
      g.rows.push(row);
      groups.set(labelKey(name), g);
    }
    let membersMade = 0;
    let next = (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM routines WHERE owner_id = ?', [c.owner]))?.n ?? -1;
    for (const [key, g] of groups) {
      d.found += 1;
      if (kept.has(key)) { d.already += 1; continue; }
      const first = g.rows[0]!;
      let lost = false;
      const signin = cellOf(first, 'For (sign-in)');
      let forUser = signin ? people.get(signin.toLowerCase()) ?? null : null;
      // A routine for someone who isn't here stays the importer's own, rather than becoming everyone's.
      if (signin && forUser === null) { forUser = c.owner; lost = true; }
      // A pet's routine is linked to the pet of that name (the pets come in first); a pet that isn't here makes it everyone's, which is said.
      const petName = clean(cellOf(first, 'For (pet)'), 60);
      let forPet: number | null = null;
      if (petName && forUser === null) {
        forPet = pets.get(labelKey(petName)) ?? null;
        if (forPet === null) lost = true;
      }
      const memberName = clean(cellOf(first, 'For (household)'), 60);
      let forMember: number | null = null;
      if (memberName && forUser === null && forPet === null) {
        forMember = members.get(labelKey(memberName)) ?? null;
        if (forMember === null) {
          forMember = (await c.tx.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, 1)', [c.owner, memberName, c.at])).lastId;
          members.set(labelKey(memberName), forMember);
          membersMade += 1;
        }
      }
      const cycleSaid = wholeOf(cellOf(first, 'Cycle nights'));
      const cycle = cycleSaid !== null && cycleSaid >= 2 && cycleSaid <= 14 ? cycleSaid : null;
      const pointsSaid = wholeOf(cellOf(first, 'Points'));
      const workout = cellOf(first, 'Kind').toLowerCase() === 'workout';
      next += 1;
      const made = await c.tx.run('INSERT INTO routines (owner_id, name, kind, for_user, for_member, for_pet, cycle_length, points, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, g.name, workout ? 'workout' : 'plain', forUser, forMember, forPet, cycle, forMember !== null && pointsSaid !== null && pointsSaid >= 0 && pointsSaid <= 1000 ? pointsSaid : null, clean(cellOf(first, 'Notes'), 1000), next, c.at, c.at]);
      const timeIds = new Map<string, number>();
      const stepIds = new Map<string, number>();
      const perTime = new Map<number, number>();
      for (const row of g.rows) {
        const timeName = clean(cellOf(row, 'Time'), 40);
        const words = clean(cellOf(row, 'Step'), 200);
        if (!timeName || !words) { lost = true; continue; }
        let timeId = timeIds.get(labelKey(timeName));
        if (timeId === undefined) {
          if (timeIds.size >= MAX_TIMES) { lost = true; continue; }
          const at = cellOf(row, 'At');
          timeId = (await c.tx.run('INSERT INTO routine_times (routine_id, name, at_time, sort_order) VALUES (?, ?, ?, ?)',
            [made.lastId, timeName, /^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? at : null, timeIds.size])).lastId;
          timeIds.set(labelKey(timeName), timeId);
        }
        const count = perTime.get(timeId) ?? 0;
        if (count >= MAX_STEPS) { lost = true; continue; }
        perTime.set(timeId, count + 1);
        let days = daysFromText(cellOf(row, 'Days'));
        if (days.rule === 'cycle' && (!cycle || (days.night ?? 0) > cycle)) { days = { rule: 'daily' }; lost = true; }
        const thing = cellOf(row, 'Thing');
        const itemId = thing ? things.get(labelKey(thing)) ?? null : null;
        if (thing && itemId === null) lost = true;
        const wait = wholeOf(cellOf(row, 'Wait (seconds)'));
        let nums = NO_NUMBERS;
        const stepAt = stepIds.get(labelKey(timeName) + '|' + labelKey(words));
        if (workout) {
          try {
            nums = tidyNumbers({ sets: wholeOf(cellOf(row, 'Sets')), reps: wholeOf(cellOf(row, 'Reps')), weight: numberOf(cellOf(row, 'Weight')), weight_unit: cellOf(row, 'Weight unit') || null,
              minutes: numberOf(cellOf(row, 'Minutes')), distance: numberOf(cellOf(row, 'Distance')), distance_unit: cellOf(row, 'Distance unit') || null }, words);
          } catch { lost = true; }
        }
        const made_step = await c.tx.run('INSERT INTO routine_steps (time_id, words, rule, weekdays, night, every_days, every_from, item_id, wait_seconds, sort_order, sets, reps, weight, weight_unit, minutes, distance, distance_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [timeId, words, days.rule === 'every' ? 'daily' : days.rule ?? 'daily', days.rule === 'weekdays' ? days.weekdays!.join(',') : null, days.rule === 'cycle' ? days.night! : null, days.rule === 'every' ? days.every! : null, days.rule === 'every' ? days.start! : null, itemId, wait !== null && wait >= 1 && wait <= 3600 ? wait : null, count,
            nums.sets, nums.reps, nums.weight, nums.weight_unit, nums.minutes, nums.distance, nums.distance_unit]);
        if (stepAt === undefined) stepIds.set(labelKey(timeName) + '|' + labelKey(words), made_step.lastId);
      }
      // The days each time was finished come with a routine that is new, never added to one already kept.
      for (const h of history) {
        if (labelKey(cellOf(h, 'Routine')) !== key) continue;
        const timeId = timeIds.get(labelKey(cellOf(h, 'Time')));
        const day = dayOf(cellOf(h, 'Day finished'));
        if (timeId === undefined || !day) continue;
        const night = wholeOf(cellOf(h, 'Night of the cycle'));
        const hp = wholeOf(cellOf(h, 'Points'));
        await c.tx.run('INSERT OR IGNORE INTO routine_finished (time_id, day, night, points) VALUES (?, ?, ?, ?)',
          [timeId, day, night !== null && night >= 1 && night <= 14 ? night : null, hp !== null && hp >= 0 && forMember !== null ? hp : null]);
      }
      // Each step's ticks come with a routine that is new: the day, when and by whom, and the numbers it was done with.
      for (const k of tickRows) {
        if (labelKey(cellOf(k, 'Routine')) !== key) continue;
        const stepId = stepIds.get(labelKey(cellOf(k, 'Time')) + '|' + labelKey(cellOf(k, 'Step')));
        const day = dayOf(cellOf(k, 'Day'));
        if (stepId === undefined || !day) continue;
        const by = cellOf(k, 'By (sign-in)');
        const at = cellOf(k, 'Ticked at');
        let n = NO_NUMBERS;
        if (workout) {
          try {
            n = tidyNumbers({ sets: wholeOf(cellOf(k, 'Sets')), reps: wholeOf(cellOf(k, 'Reps')), weight: numberOf(cellOf(k, 'Weight')), weight_unit: cellOf(k, 'Weight unit') || null,
              minutes: numberOf(cellOf(k, 'Minutes')), distance: numberOf(cellOf(k, 'Distance')), distance_unit: cellOf(k, 'Distance unit') || null }, 'a step');
          } catch { n = NO_NUMBERS; }
        }
        await c.tx.run('INSERT OR IGNORE INTO routine_ticks (step_id, day, by_user, ticked_at, sets, reps, weight, weight_unit, minutes, distance, distance_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [stepId, day, (by ? people.get(by.toLowerCase()) : undefined) ?? c.owner, at || null, n.sets, n.reps, n.weight, n.weight_unit, n.minutes, n.distance, n.distance_unit]);
      }
      if (timeIds.size === 0) { skip(d, g.at, `"${g.name}" has no steps`); d.found -= 1; await c.tx.run('DELETE FROM routines WHERE id = ?', [made.lastId]); continue; }
      if (lost) d.unlinked += 1;
      d.fresh += 1;
    }
    if (membersMade) d.note = `${membersMade} household member${membersMade === 1 ? '' : 's'} added for the routines`;
    return d;
  },

  /** The person's own measures. Brought into the person doing the bringing-in, and no one else. */
  async measures(c) {
    const d = blank();
    const t = tableOf(c.files, 'measures.csv');
    if (!t) return d;
    const have = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM measures WHERE owner_id = ?', [c.owner])).map((m) => [labelKey(m.name), m.id]));
    let next = (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM measures WHERE owner_id = ?', [c.owner]))?.n ?? -1;
    const counted = new Set<string>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Measure'), 60);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      const key = labelKey(name);
      let id = have.get(key);
      if (!counted.has(key)) { counted.add(key); d.found += 1; if (id === undefined) d.fresh += 1; else d.already += 1; }
      if (id === undefined) {
        if (have.size >= 30) { skip(d, at, 'Life Is keeps 30 measures at most'); continue; }
        next += 1;
        const target = numberOf(cellOf(row, 'Target'));
        id = (await c.tx.run('INSERT INTO measures (owner_id, name, unit, target, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)', [c.owner, name, clean(cellOf(row, 'Unit'), 20) ?? '', target, next, c.at])).lastId;
        have.set(key, id);
      }
      const day = dayOf(cellOf(row, 'Day'));
      const value = numberOf(cellOf(row, 'Value'));
      if (!day || value === null) continue;
      if (await c.tx.get('SELECT 1 AS one FROM measure_entries WHERE measure_id = ? AND day = ? AND value = ?', [id, day, value])) continue;
      await c.tx.run('INSERT INTO measure_entries (measure_id, day, value, created_at) VALUES (?, ?, ?, ?)', [id, day, value, c.at]);
    }
    return d;
  },

  async daycounts(c) {
    const d = blank();
    const t = tableOf(c.files, 'day-counts.csv');
    if (!t) return d;
    const seen = new Seen((await seenAll<{ name: string }>(c, 'SELECT name FROM day_counters WHERE SHOWN(owner_id, just_me)')).map((r) => labelKey(r.name)));
    let have = (await c.tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM day_counters WHERE owner_id = ?', [c.owner]))?.n ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Name'), 100);
      const day = dayOf(cellOf(row, 'Day'));
      if (!name || !day) { skip(d, at, name ? 'its day is not a day' : 'it has no name'); continue; }
      d.found += 1;
      if (seen.take(labelKey(name))) { d.already += 1; continue; }
      if (have >= MAX_DAY_COUNTERS) { skip(d, at, `Life Is keeps ${MAX_DAY_COUNTERS} day counts at most`); continue; }
      have += 1;
      // Shared only when the file says so: a file with no such column brings them in just for the person.
      await c.tx.run('INSERT INTO day_counters (owner_id, name, day, just_me, created_at) VALUES (?, ?, ?, ?, ?)',
        [c.owner, name, day, cellOf(row, 'Just me').trim().toLowerCase() === 'no' ? 0 : 1, c.at]);
      d.fresh += 1;
    }
    return d;
  },

  /** The household's meters and their readings. */
  async meters(c) {
    const d = blank();
    const t = tableOf(c.files, 'meters.csv');
    if (!t) return d;
    const keyOf = (kind: string, name: string) => `${kind}|${labelKey(name)}`;
    const have = new Map((await seenAll<{ id: number; kind: string; name: string }>(c, 'SELECT id, kind, name FROM meters WHERE HOUSE(owner_id) ORDER BY id DESC')).map((m) => [keyOf(m.kind, m.name), m.id]));
    const counted = new Set<string>();
    const kept = new Map<number, Set<string>>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Meter'), 60);
      const kind = cellOf(row, 'Kind').toLowerCase();
      const unit = cellOf(row, 'Unit').toLowerCase();
      if (!name) { skip(d, at, 'it has no name'); continue; }
      if (!Object.hasOwn(METER_UNITS, kind) || !METER_UNITS[kind as MeterKind].includes(unit)) { skip(d, at, 'its kind or unit is not one a meter has'); continue; }
      const key = keyOf(kind, name);
      let id = have.get(key);
      if (!counted.has(key)) { counted.add(key); d.found += 1; if (id === undefined) d.fresh += 1; else d.already += 1; }
      if (id === undefined) {
        if (have.size >= MAX_METERS) { skip(d, at, `Life Is keeps ${MAX_METERS} meters at most`); continue; }
        id = (await c.tx.run('INSERT INTO meters (owner_id, kind, name, unit, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, kind, name, unit, c.at])).lastId;
        have.set(key, id);
      }
      const day = dayOf(cellOf(row, 'Day'));
      const value = numberOf(cellOf(row, 'Reading'));
      if (!day || value === null || value < 0) continue;
      let there = kept.get(id);
      if (!there) { there = new Set((await c.tx.all<{ day: string; value: number }>('SELECT day, value FROM meter_readings WHERE meter_id = ?', [id])).map((r) => `${r.day}|${r.value}`)); kept.set(id, there); }
      if (there.has(`${day}|${value}`)) continue;
      there.add(`${day}|${value}`);
      const said = cellOf(row, 'What happened').toLowerCase();
      const restart = said === RESTART_WORDS.rolled ? 'rolled' : said === RESTART_WORDS.replaced ? 'replaced' : null;
      const highest = numberOf(cellOf(row, 'Highest number on the dial'));
      await c.tx.run('INSERT INTO meter_readings (meter_id, day, value, restart, top, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [id, day, value, restart, restart === 'rolled' && highest !== null ? highest + 1 : null, c.at]);
    }
    return d;
  },

  /** The person's own jottings. Brought into the person doing the bringing-in, and no one else. */
  async jottings(c) {
    const d = blank();
    const t = tableOf(c.files, 'jottings.csv');
    if (!t) return d;
    const seen = new Seen((await c.tx.all<{ text: string; created_at: string }>('SELECT text, created_at FROM jottings WHERE owner_id = ?', [c.owner])).map((j) => `${labelKey(j.text)}
${j.created_at.slice(0, 10)}`));
    let have = (await c.tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM jottings WHERE owner_id = ?', [c.owner]))?.n ?? 0;
    // What a jotting was tied to, found again by its name. This runs after things, recipes, pets, projects and plans.
    const targets = new Map((await tieTargets(c.tx, c.owner)).reverse().map((x) => [labelKey(`${TIE_WORDS[x.kind]}: ${x.title}`), x]));
    const tieAgain = async (text: string, day: string, ties: TieRef[]) => {
      if (ties.length === 0) return;
      const j = await c.tx.get<{ id: number }>('SELECT id FROM jottings WHERE owner_id = ? AND text = ? AND substr(created_at, 1, 10) = ? ORDER BY id LIMIT 1', [c.owner, text, day]);
      for (const x of j ? ties : []) await c.tx.run('INSERT OR IGNORE INTO jotting_ties (jotting_id, kind, target_id, tied, created_at) VALUES (?, ?, ?, 1, ?)', [j!.id, x.kind, x.id, c.at]);
    };
    for (const [at, row] of t.rows.entries()) {
      const text = clean(cellOf(row, 'Jotting'), 500);
      if (!text) { skip(d, at, 'it has nothing written'); continue; }
      const day = dayOf(cellOf(row, 'Day')) ?? c.at.slice(0, 10);
      d.found += 1;
      const ties = cellOf(row, 'Tied to').split(';').map((one) => targets.get(labelKey(one))).filter((x) => x !== undefined);
      if (seen.take(`${labelKey(text)}
${day}`)) { d.already += 1; await tieAgain(text, day, ties); continue; }
      if (have >= 1000) { skip(d, at, 'Life Is keeps 1000 jottings at most'); continue; }
      have += 1;
      await c.tx.run('INSERT INTO jottings (owner_id, text, done, created_at) VALUES (?, ?, ?, ?)', [c.owner, text, yesOf(cellOf(row, 'Checked off')) ? 1 : 0, `${day}${c.at.slice(10)}`]);
      d.fresh += 1;
      await tieAgain(text, day, ties);
    }
    return d;
  },

  /** The person's own checkups. Brought into the person doing the bringing-in, and no one else. */
  async checkups(c) {
    const d = blank();
    const t = tableOf(c.files, 'checkups.csv');
    if (!t) return d;
    const have = new Set((await c.tx.all<{ name: string }>('SELECT name FROM checkups WHERE owner_id = ?', [c.owner])).map((m) => labelKey(m.name)));
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Checkup'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      if (have.has(labelKey(name))) { d.already += 1; continue; }
      const n = wholeOf(cellOf(row, 'Every'));
      const unit = cellOf(row, 'Unit').toLowerCase().replace(/s$/, '');
      if (n === null || n < 1 || n > 999 || !['week', 'month', 'year'].includes(unit)) { skip(d, at, 'it has no how often'); continue; }
      if (have.size >= 100) { skip(d, at, 'Life Is keeps 100 checkups at most'); continue; }
      const cost = wholeOf(cellOf(row, 'Cost (cents)'));
      await c.tx.run('INSERT INTO checkups (owner_id, name, every_n, every_unit, last_on, note, cost_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, name, n, unit, dayOf(cellOf(row, 'Last done')), clean(cellOf(row, 'Note'), 1000), cost !== null && cost >= 0 ? cost : null, c.at]);
      have.add(labelKey(name));
      d.fresh += 1;
    }
    return d;
  },

  /** The person's own daily check-ins: one for each day, so a day already kept is left as it is. */
  async checkins(c) {
    const d = blank();
    const t = tableOf(c.files, 'check-ins.csv');
    if (!t) return d;
    for (const [at, row] of t.rows.entries()) {
      const day = dayOf(cellOf(row, 'Day'));
      if (!day) { skip(d, at, 'it has no day'); continue; }
      const sleep = numberOf(cellOf(row, 'Sleep (hours)'));
      const water = wholeOf(cellOf(row, 'Water (glasses)'));
      const energy = wholeOf(cellOf(row, 'Energy (1 to 5)'));
      const line = clean(cellOf(row, 'Line'), 300);
      const mine = { sleep: sleep !== null && sleep >= 0 && sleep <= 24 ? sleep : null, water: water !== null && water >= 0 && water <= 99 ? water : null, energy: energy !== null && energy >= 1 && energy <= 5 ? energy : null };
      if (mine.sleep === null && mine.water === null && mine.energy === null && !line) { skip(d, at, 'it holds nothing'); continue; }
      d.found += 1;
      if ((await c.tx.run('INSERT OR IGNORE INTO checkins (owner_id, day, sleep_hours, water, energy, line, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [c.owner, day, mine.sleep, mine.water, mine.energy, line, c.at])).changes > 0) d.fresh += 1;
      else d.already += 1;
    }
    return d;
  },

  /** The person's own incident log. An entry keeps when it was first written, so it stays as sound as it was. */
  async incidents(c) {
    const d = blank();
    const t = tableOf(c.files, 'incident-log.csv');
    if (!t) return d;
    const key = (written: string, what: string) => `${written}\n${labelKey(what)}`;
    const have = new Map((await c.tx.all<{ id: number; written_at: string; what: string }>('SELECT id, written_at, what FROM incidents WHERE owner_id = ?', [c.owner])).map((i) => [key(i.written_at, i.what), i.id]));
    const counted = new Set<string>();
    for (const [at, row] of t.rows.entries()) {
      const what = clean(cellOf(row, 'What happened'), 8000);
      const day = dayOf(cellOf(row, 'Day'));
      if (!what || !day) { skip(d, at, 'it has no day or no words about what happened'); continue; }
      const written = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(cellOf(row, 'Written at')) && !Number.isNaN(Date.parse(cellOf(row, 'Written at'))) ? cellOf(row, 'Written at') : c.at;
      const k = key(written, what);
      let id = have.get(k);
      if (!counted.has(k)) { counted.add(k); d.found += 1; if (id === undefined) d.fresh += 1; else d.already += 1; }
      if (id === undefined) {
        if (have.size >= 500) { skip(d, at, 'Life Is keeps 500 entries at most'); continue; }
        id = (await c.tx.run('INSERT INTO incidents (owner_id, happened_on, happened_time, what, who, kept, written_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [c.owner, day, clean(cellOf(row, 'Time'), 40), what, clean(cellOf(row, 'Who was there'), 1000), clean(cellOf(row, 'What was kept'), 2000), written])).lastId;
        have.set(k, id);
      }
      const words = clean(cellOf(row, 'Added words'), 8000);
      if (!words) continue;
      const addedAt = !Number.isNaN(Date.parse(cellOf(row, 'Added at'))) && cellOf(row, 'Added at') ? cellOf(row, 'Added at') : c.at;
      if (await c.tx.get('SELECT 1 AS one FROM incident_additions WHERE incident_id = ? AND written_at = ? AND words = ?', [id, addedAt, words])) continue;
      await c.tx.run('INSERT INTO incident_additions (incident_id, words, written_at) VALUES (?, ?, ?)', [id, words, addedAt]);
    }
    return d;
  },

  async manual(c) {
    const d = blank();
    const t = tableOf(c.files, 'house-manual.csv');
    if (!t) return d;
    const parts: Record<string, string> = { emergency: 'emergency', contacts: 'contacts', house: 'house', routines: 'routines', 'in an emergency': 'emergency', 'who to call': 'contacts', 'how the house works': 'house', 'day to day': 'routines' };
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    const seen = new Seen((await c.tx.all<{ section: string; title: string }>('SELECT section, title FROM manual_entries WHERE owner_id = ?', [c.owner])).map((m) => `${m.section}\n${labelKey(m.title)}`));
    let next = (await c.tx.get<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM manual_entries WHERE owner_id = ?', [c.owner]))?.next ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const section = parts[cellOf(row, 'Part').toLowerCase()];
      const title = clean(cellOf(row, 'Title'), 120);
      if (!title) { skip(d, at, 'it has no title'); continue; }
      if (!section) { skip(d, at, `"${cellOf(row, 'Part')}" is not a part of the manual`); continue; }
      d.found += 1;
      if (seen.take(`${section}\n${labelKey(title)}`)) { d.already += 1; continue; }
      const placeText = cellOf(row, 'Place');
      const placeId = placeText ? book.find(placeText) : null;
      if (placeText && placeId === null) d.unlinked += 1;
      await c.tx.run('INSERT INTO manual_entries (owner_id, section, title, body, phone, place_id, private, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, section, title, clean(row.details, 3000), clean(cellOf(row, 'Phone'), 40), placeId, yesOf(cellOf(row, 'Private')) ? 1 : 0, next, c.at, c.at]);
      next += 1;
      d.fresh += 1;
    }
    return d;
  },

  async services(c) {
    const d = blank();
    const t = tableOf(c.files, 'home-services.csv');
    if (!t) return d;
    // Only the person in charge adds links, so for anyone else they are left alone.
    const inCharge = Boolean(await c.tx.get('SELECT 1 AS yes FROM users WHERE id = ? AND is_admin = 1', [c.owner]));
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    const seen = new Seen((await c.tx.all<{ name: string; url: string }>('SELECT name, url FROM home_services')).map((s) => `${labelKey(s.name)}
${s.url.toLowerCase()}`));
    let next = (await c.tx.get<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM home_services'))?.next ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Name'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      if (!inCharge) { skip(d, at, 'only the person in charge can bring in these links'); continue; }
      let url: string;
      let url2: string | null = null;
      try {
        url = addressFrom(cellOf(row, 'Address'));
        if (cellOf(row, 'Second address')) url2 = addressFrom(cellOf(row, 'Second address'), 'The second address');
      } catch (problem) { skip(d, at, problem instanceof Problem ? problem.message : 'its address is not one'); continue; }
      d.found += 1;
      if (seen.take(`${labelKey(name)}
${url.toLowerCase()}`)) { d.already += 1; continue; }
      let first = ['any', 'home', 'away'].includes(cellOf(row, 'Address works').toLowerCase()) ? cellOf(row, 'Address works').toLowerCase() : 'any';
      let second: string | null = url2 ? (cellOf(row, 'Second works').toLowerCase() === 'home' ? 'home' : 'away') : null;
      if (second && first === 'any') first = second === 'home' ? 'away' : 'home';
      if (second && first === second) second = first === 'home' ? 'away' : 'home';
      const who = cellOf(row, 'Who sees it').toLowerCase().startsWith('chosen') ? 'chosen' : cellOf(row, 'Who sees it').toLowerCase().startsWith('only') ? 'me' : 'everyone';
      const order = wholeOf(cellOf(row, 'Order'));
      const made = await c.tx.run('INSERT INTO home_services (name, url, url_at, url2, url2_at, icon, color, grp, sort_order, note, who, guests, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [name, url, first, url2, second, (SERVICE_ICONS as readonly string[]).includes(cellOf(row, 'Icon')) ? cellOf(row, 'Icon') : 'link',
          (SERVICE_COLORS as readonly string[]).includes(cellOf(row, 'Color')) ? cellOf(row, 'Color') : 'brown', clean(cellOf(row, 'Group'), 40),
          order !== null && order >= 0 && order <= 9999 ? order : next, clean(row.notes, 1000), who, yesOf(cellOf(row, 'Shown to guests')) ? 1 : 0, c.owner, c.at, c.at]);
      next += 1;
      if (who === 'chosen') {
        for (const username of listOf(cellOf(row, 'Chosen people'))) {
          const id = people.get(username.toLowerCase());
          if (id !== undefined) await c.tx.run('INSERT OR IGNORE INTO home_service_people (service_id, user_id) VALUES (?, ?)', [made.lastId, id]);
        }
      }
      if (yesOf(cellOf(row, 'On my Home page'))) await c.tx.run('INSERT OR IGNORE INTO home_service_pins (user_id, service_id, created_at) VALUES (?, ?, ?)', [c.owner, made.lastId, c.at]);
      d.fresh += 1;
    }
    return d;
  },

  async renting(c) {
    const d = blank();
    const lease = tableOf(c.files, 'lease.csv')?.rows[0];
    const roomsIn = tableOf(c.files, 'rental-rooms.csv')?.rows ?? [];
    const notes = tableOf(c.files, 'landlord-notes.csv')?.rows ?? [];
    const photos = tableOf(c.files, 'rental-photos.csv')?.rows ?? [];
    // The lease: only when none is kept. One person has one.
    if (lease) {
      d.found += 1;
      if (await c.tx.get('SELECT 1 AS one FROM leases WHERE owner_id = ?', [c.owner])) d.already += 1;
      else {
        const rent = wholeOf(cellOf(lease, 'Rent due on day'));
        await c.tx.run('INSERT INTO leases (owner_id, start_day, end_day, rent_day, deposit_cents, landlord_name, landlord_contact, notice_day, notice_label, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [c.owner, dayOf(cellOf(lease, 'Lease starts')), dayOf(cellOf(lease, 'Lease ends')), rent !== null && rent >= 1 && rent <= 31 ? rent : null, centsOf(cellOf(lease, 'Deposit')),
            clean(cellOf(lease, 'Landlord'), 120), clean(cellOf(lease, 'Landlord contact'), 300), dayOf(cellOf(lease, 'Notice due on')), clean(cellOf(lease, 'What the notice is for'), 120), c.at]);
        d.fresh += 1;
      }
    }
    // Rooms, by name: a room already kept keeps its notes, and only its missing photos could be added (never twice the same picture).
    const kept = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM rental_rooms WHERE owner_id = ? ORDER BY id DESC', [c.owner])).map((r) => [labelKey(r.name), r.id]));
    let last = (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM rental_rooms WHERE owner_id = ?', [c.owner]))?.n ?? 0;
    let count = kept.size;
    const fresh = new Set<string>();
    for (const [at, row] of roomsIn.entries()) {
      const name = clean(cellOf(row, 'Room'), 80);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const key = labelKey(name);
      if (kept.has(key)) { d.already += 1; continue; }
      if (count >= 40) { skip(d, at, 'a record holds 40 rooms at most'); continue; }
      last += 1; count += 1;
      const made = await c.tx.run('INSERT INTO rental_rooms (owner_id, name, in_note, out_note, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [c.owner, name, clean(cellOf(row, 'Condition at move-in'), 3000), clean(cellOf(row, 'Condition at move-out'), 3000), last, c.at]);
      kept.set(key, made.lastId);
      fresh.add(key);
      d.fresh += 1;
    }
    // Photos come in only for a room that is new here; the page sends the pictures next (as 'rental-photo').
    for (const p of photos) {
      const key = labelKey(cellOf(p, 'Room'));
      const file = cellOf(p, 'File');
      if (file && fresh.has(key)) d.pending.push({ file, as: 'rental-photo', id: kept.get(key)!, kind: /^move-out$/i.test(cellOf(p, 'When')) ? 'out' : 'in', spot: dayOf(cellOf(p, 'Taken on')) ?? undefined });
    }
    // The notes to the landlord, for a job of the same name that is marked the landlord's; the same note on the same day is never added twice.
    for (const n of notes) {
      const body = clean(cellOf(n, 'Note'), 5000);
      const day = dayOf(cellOf(n, 'Written on'));
      const job = await c.tx.get<{ id: number }>('SELECT id FROM upkeep_jobs WHERE owner_id = ? AND landlord = 1 AND name = ? ORDER BY id LIMIT 1', [c.owner, cellOf(n, 'Job')]);
      if (!body || !day) continue;
      if (!job) { d.unlinked += 1; continue; }
      if (await c.tx.get('SELECT 1 AS one FROM landlord_notes WHERE job_id = ? AND day = ? AND body = ?', [job.id, day, body])) continue;
      await c.tx.run('INSERT INTO landlord_notes (job_id, day, body, created_at) VALUES (?, ?, ?, ?)', [job.id, day, body, c.at]);
    }
    return d;
  },

  async licenses(c) {
    const d = blank();
    const t = tableOf(c.files, 'licenses.csv');
    if (!t) return d;
    const seen = new Seen((await c.tx.all<{ name: string; holder: string | null }>('SELECT name, holder FROM licenses WHERE owner_id = ?', [c.owner])).map((l) => `${labelKey(l.name)}\n${labelKey(l.holder ?? '')}`));
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'License'), 120);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      if (seen.take(`${labelKey(name)}\n${labelKey(cellOf(row, 'Whose it is'))}`)) { d.already += 1; continue; }
      await c.tx.run('INSERT INTO licenses (owner_id, name, category, holder, number, issuer, issued_on, expires_on, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, name, clean(cellOf(row, 'Kind'), 40), clean(cellOf(row, 'Whose it is'), 80), clean(cellOf(row, 'Number'), 80), clean(cellOf(row, 'Issued by'), 120),
          dayOf(cellOf(row, 'Issued on')), dayOf(cellOf(row, 'Runs out on')), clean(row.notes, 2000), c.at, c.at]);
      d.fresh += 1;
    }
    return d;
  },

  async collection(c) {
    const d = blank();
    const t = tableOf(c.files, 'collection.csv');
    if (!t) return d;
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    const types = ['film', 'show', 'music', 'book', 'game', 'other'];
    const seen = new Seen((await c.tx.all<{ title: string; type: string }>('SELECT title, type FROM media WHERE owner_id = ?', [c.owner])).map((m) => `${labelKey(m.title)}\n${m.type}`));
    const copies = tableOf(c.files, 'copies.csv')?.rows ?? [];
    const log = tableOf(c.files, 'collection-log.csv')?.rows ?? [];
    const turns = tableOf(c.files, 'checkout-history.csv')?.rows ?? [];
    let serverCopies = 0;
    // A copy lent to a household member's name is linked to that member again (a name two members share is left as typed).
    const kidsNamed = await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people)', [c.owner]);
    for (const [at, row] of t.rows.entries()) {
      const title = clean(cellOf(row, 'Title'), 300);
      if (!title) { skip(d, at, 'it has no title'); continue; }
      d.found += 1;
      const type = types.includes(cellOf(row, 'Type').toLowerCase()) ? cellOf(row, 'Type').toLowerCase() : 'other';
      if (seen.take(`${labelKey(title)}\n${type}`)) { d.already += 1; continue; }
      const year = wholeOf(cellOf(row, 'Year'));
      const minutes = wholeOf(cellOf(row, 'Minutes'));
      const genres = [...new Set(cellOf(row, 'Genres').split(/[,;]/).map((g) => cut(g.trim(), 40)).filter(Boolean))].slice(0, 20);
      const made = await c.tx.run(
        `INSERT INTO media (owner_id, type, title, creator, year, summary, genres, minutes, cover, wanted, ids, stars, note, grown_ups, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [c.owner, type, title, clean(cellOf(row, 'By'), 300), year !== null && year >= 0 && year <= 9999 ? year : null, clean(cellOf(row, 'About it'), 5000), genres.join(',') || null,
          minutes !== null && minutes >= 0 && minutes <= 100_000 ? minutes : null, yesOf(cellOf(row, 'On the wish list')) ? 1 : 0,
          /^https?:\/\/\S+$/i.test(cellOf(row, 'Letterboxd link')) ? JSON.stringify({ letterboxd: cut(cellOf(row, 'Letterboxd link'), 300) }) : null,
          halvesOf(cellOf(row, 'Stars')), clean(row.notes, 5000), yesOf(cellOf(row, 'Grown-ups only')) ? 1 : 0, c.at, c.at]);
      const same = (r: Record<string, string>) => labelKey(cellOf(r, 'Title')) === labelKey(title) && (types.includes(cellOf(r, 'Type').toLowerCase()) ? cellOf(r, 'Type').toLowerCase() : 'other') === type;
      let kept = 0;
      const brought: { id: number; format: string; lentTo: string | null; due: string | null }[] = [];
      for (const copy of copies.filter(same)) {
        if (cellOf(copy, 'Kept in step with this server')) { serverCopies += 1; continue; }
        const format = clean(cellOf(copy, 'Format'), 40);
        if (!format) continue;
        const placeText = cellOf(copy, 'Place');
        const placeId = placeText ? await book.ensure(placeText) : null;
        const pieces = wholeOf(cellOf(copy, 'Discs or tapes'));
        const lentTo = clean(cellOf(copy, 'Lent to'), 100);
        const link = cellOf(copy, 'Link');
        const onShelf = wholeOf(cellOf(copy, 'Order on the shelf'));
        const lentMember = lentTo ? kidsNamed.filter((k) => labelKey(k.name) === labelKey(lentTo)) : [];
        const m = await c.tx.run('INSERT INTO media_copies (media_id, format, place_id, barcode, lent_to, lent_member, lent_on, note, pieces, link, shelf_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [made.lastId, format, placeId, clean(cellOf(copy, 'Barcode'), 40), lentTo, lentMember.length === 1 ? lentMember[0]!.id : null, lentTo ? dayOf(cellOf(copy, 'Lent on')) ?? c.today : null, clean(copy.notes, 1000),
            pieces !== null && pieces >= 1 && pieces <= 999 ? pieces : null, /^https?:\/\//i.test(link) || /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? cut(link, 1000) : null,
            placeId && onShelf !== null && onShelf >= 1 && onShelf <= 100_000 ? onShelf : null, c.at]);
        await noteHistory(c.tx, c.owner, { copy_id: m.lastId }, { what: 'added', to_place: placeId ? book.pathOf(placeId) : null, day: c.today, at: c.at });
        const due = lentTo ? dayOf(cellOf(copy, 'Due back')) : null;
        if (due) await c.tx.run('UPDATE media_copies SET due_on = ? WHERE id = ?', [due, m.lastId]);
        brought.push({ id: m.lastId, format: labelKey(format), lentTo: lentTo ? labelKey(lentTo) : null, due });
        kept += 1;
      }
      // Who had it. A turn still open needs the copy that is out to that person; a finished one is kept either way.
      for (const turn of turns.filter(same)) {
        const person = clean(cellOf(turn, 'Who had it'), 100);
        const format = clean(cellOf(turn, 'Format'), 40);
        if (!person || !format) continue;
        const to = dayOf(cellOf(turn, 'To'));
        const copy = brought.find((b) => b.format === labelKey(format) && (to !== null || b.lentTo === labelKey(person)));
        if (to === null && !copy) continue;
        const member = kidsNamed.filter((k) => labelKey(k.name) === labelKey(person));
        await c.tx.run('INSERT INTO media_turns (media_id, copy_id, format, person, member_id, from_day, to_day, due_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [made.lastId, copy?.id ?? null, format, person, member.length === 1 ? member[0]!.id : null, dayOf(cellOf(turn, 'From')), to, to === null ? copy!.due : null, c.at]);
      }
      // Not owned yet (on a list, or wanted, with no copy): out of the collection until a copy is added.
      if (kept === 0 && (yesOf(cellOf(row, 'Not owned yet')) || yesOf(cellOf(row, 'On the wish list')))) await c.tx.run('UPDATE media SET listed_only = 1 WHERE id = ?', [made.lastId]);
      for (const entry of log.filter(same)) {
        const day = dayOf(cellOf(entry, 'Day'));
        if (day) await c.tx.run('INSERT INTO media_log (media_id, day, note, created_at) VALUES (?, ?, ?, ?)', [made.lastId, day, clean(entry.notes, 50_000), c.at]);
      }
      d.fresh += 1;
      const cover = cellOf(row, 'Cover file');
      if (cover) d.pending.push({ file: cover, as: 'cover', id: made.lastId });
    }
    const notes = [book.made ? `${book.made} place${book.made === 1 ? '' : 's'} made` : '', serverCopies ? `${serverCopies} cop${serverCopies === 1 ? 'y' : 'ies'} that a media or book server keeps in step were left for that server to bring in again` : ''].filter(Boolean);
    if (notes.length) d.note = notes.join('; ');
    return d;
  },

  async lists(c) {
    const d = blank();
    const t = tableOf(c.files, 'lists.csv');
    if (!t) return d;
    const types: readonly string[] = LIST_TYPES;
    const people = new Map((await c.tx.all<{ id: number; username: string }>('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));
    // The lists already here: To watch by what it is, the others by name.
    const listIds = new Map<string, number>();
    for (const l of await c.tx.all<{ id: number; name: string; builtin: string | null }>('SELECT id, name, builtin FROM media_lists WHERE owner_id = ? ORDER BY id DESC', [c.owner])) listIds.set(l.builtin ? `#${l.builtin}` : labelKey(l.name), l.id);
    const titles = new Map<string, number>();
    for (const m of await c.tx.all<{ id: number; title: string; type: string }>('SELECT id, title, type FROM media WHERE owner_id = ? ORDER BY id DESC', [c.owner])) titles.set(`${labelKey(m.title)}
${m.type}`, m.id);
    const on = new Set((await c.tx.all<{ list_id: number; media_id: number }>('SELECT i.list_id, i.media_id FROM media_list_items i JOIN media_lists l ON l.id = i.list_id WHERE l.owner_id = ?', [c.owner])).map((i) => `${i.list_id}
${i.media_id}`));
    const last = new Map<number, number>();
    const lastOf = async (listId: number) => {
      if (!last.has(listId)) last.set(listId, (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM media_list_items WHERE list_id = ?', [listId]))!.n ?? 0);
      return last.get(listId)!;
    };
    for (const [at, row] of t.rows.entries()) {
      const builtIn = yesOf(cellOf(row, 'Built in'));
      const name = builtIn ? BUILT_IN_NAMES[TO_WATCH]! : clean(cellOf(row, 'List'), 80);
      if (!name) { skip(d, at, 'it has no list name'); continue; }
      d.found += 1;
      const key = builtIn ? `#${TO_WATCH}` : labelKey(name);
      let fresh = false;
      let listId = listIds.get(key);
      if (listId === undefined) {
        const order = builtIn ? -1 : (await c.tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM media_lists WHERE owner_id = ?', [c.owner]))!.n ?? 0;
        listId = (await c.tx.run('INSERT INTO media_lists (owner_id, name, builtin, shared, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [c.owner, name, builtIn ? TO_WATCH : null, !builtIn && yesOf(cellOf(row, 'Shared with everyone')) ? 1 : 0, builtIn ? -1 : Math.max(order, 0) + 1, c.at])).lastId;
        listIds.set(key, listId);
        fresh = true;
      }
      const title = clean(cellOf(row, 'Title'), 300);
      if (title) {
        const type = types.includes(cellOf(row, 'Type').toLowerCase()) ? cellOf(row, 'Type').toLowerCase() : 'other';
        let mediaId = titles.get(`${labelKey(title)}
${type}`);
        if (mediaId === undefined) {
          mediaId = (await c.tx.run('INSERT INTO media (owner_id, type, title, wanted, listed_only, created_at, updated_at) VALUES (?, ?, ?, 0, 1, ?, ?)', [c.owner, type, title, c.at, c.at])).lastId;
          titles.set(`${labelKey(title)}
${type}`, mediaId);
        }
        if (!on.has(`${listId}
${mediaId}`)) {
          const n = (await lastOf(listId)) + 1;
          last.set(listId, n);
          await c.tx.run('INSERT INTO media_list_items (list_id, media_id, sort_order, note, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [listId, mediaId, n, clean(cellOf(row, 'Notes'), 1000), people.get(cellOf(row, 'Added by').toLowerCase()) ?? null, c.at]);
          on.add(`${listId}
${mediaId}`);
          fresh = true;
        }
      }
      if (fresh) d.fresh += 1;
      else d.already += 1;
    }
    return d;
  },

  async events(c) {
    const d = blank();
    const t = tableOf(c.files, 'events.csv');
    if (!t) return d;
    const seen = new Seen((await seenAll<{ title: string; day: string }>(c, 'SELECT title, day FROM events WHERE SHOWN(owner_id, just_me)')).map((e) => `${labelKey(e.title)}\n${e.day}`));
    for (const [at, row] of t.rows.entries()) {
      const title = clean(cellOf(row, 'Title'), 200);
      const day = dayOf(cellOf(row, 'Day'));
      if (!title || !day) { skip(d, at, title ? 'its day is not a day' : 'it has no title'); continue; }
      d.found += 1;
      if (seen.take(`${labelKey(title)}\n${day}`)) { d.already += 1; continue; }
      const end = dayOf(cellOf(row, 'Ends on'));
      const time = /^\d{1,2}:\d{2}$/.test(cellOf(row, 'Time')) ? cellOf(row, 'Time') : null;
      const away = Number(cellOf(row, 'Minutes to get there'));
      const yearly = yesOf(cellOf(row, 'Every year'));
      // How it comes round, by the calendar's words. One that comes every year, or runs over several days, does not repeat another way.
      const repeats = yearly || (end && end > day) ? null : REPEATS.find((r) => labelKey(REPEAT_WORDS[r]) === labelKey(cellOf(row, 'Repeats'))) ?? null;
      const until = repeats ? dayOf(cellOf(row, 'Repeats until')) : null;
      await c.tx.run('INSERT INTO events (owner_id, title, day, end_day, time, note, yearly, travel_minutes, just_me, repeats, repeat_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, title, day, end && end >= day ? end : null, time, clean(row.notes, 2000), yearly ? 1 : 0,
          time && Number.isInteger(away) && away >= 1 && away <= 720 ? away : null, yesOf(cellOf(row, 'Just me')) ? 1 : 0, repeats, until && until >= day ? until : null, c.at, c.at]);
      d.fresh += 1;
    }
    return d;
  },

  async money(c) {
    const d = blank();
    const cats = tableOf(c.files, 'money-categories.csv');
    const entries = tableOf(c.files, 'money-entries.csv');
    if (!cats && !entries) return d;
    const mine = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM money_categories WHERE owner_id = ? ORDER BY id DESC', [c.owner])).map((m) => [labelKey(m.name), m.id]));
    let next = (await c.tx.get<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM money_categories WHERE owner_id = ?', [c.owner]))?.next ?? 0;
    let madeCategories = 0;
    for (const row of cats?.rows ?? []) {
      const name = clean(cellOf(row, 'Category'), 80);
      if (!name || mine.has(labelKey(name))) continue;
      const id = (await c.tx.run('INSERT INTO money_categories (owner_id, name, monthly_cents, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, name, centsOf(cellOf(row, 'Each month')) ?? 0, next, c.at])).lastId;
      // Who it is shared with: the people here with those sign-in names.
      for (const person of new Set(listOf(cellOf(row, 'Shared with')))) {
        const found = await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [person]);
        if (found && found.id !== c.owner) await c.tx.run('INSERT OR IGNORE INTO money_shares (category_id, user_id) VALUES (?, ?)', [id, found.id]);
      }
      next += 1;
      madeCategories += 1;
      mine.set(labelKey(name), id);
    }
    const kept = await c.tx.all<{ label: string; cents: number; day: string; category: string | null }>(
      'SELECT e.label, CASE WHEN e.refund = 1 THEN -e.cents ELSE e.cents END AS cents, e.day, k.name AS category FROM money_entries e LEFT JOIN money_categories k ON k.id = e.category_id WHERE e.owner_id = ?', [c.owner]);
    const seen = new Seen(kept.map((e) => `${e.day}\n${e.cents}\n${labelKey(e.label)}\n${labelKey(e.category ?? '')}`));
    for (const [at, row] of (entries?.rows ?? []).entries()) {
      const label = clean(cellOf(row, 'What'), 200);
      const cents = signedCentsOf(cellOf(row, 'Amount'));
      const day = dayOf(cellOf(row, 'Day'));
      if (!label || cents === null || !day) { skip(d, at, !label ? 'it says nothing' : cents === null ? 'its amount is not an amount of money' : 'its day is not a day'); continue; }
      d.found += 1;
      const category = cellOf(row, 'Category');
      if (seen.take(`${day}\n${cents}\n${labelKey(label)}\n${labelKey(category)}`)) { d.already += 1; continue; }
      // Only a category of your own is linked; one that was shared with the person who made the download is not yours.
      const id = category && !cellOf(row, 'Category shared with you by') ? mine.get(labelKey(category)) ?? null : null;
      if (category && id === null) d.unlinked += 1;
      await c.tx.run('INSERT INTO money_entries (owner_id, category_id, label, cents, refund, day, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [c.owner, id, label, Math.abs(cents), cents < 0 ? 1 : 0, day, clean(row.notes, 1000), c.at]);
      d.fresh += 1;
    }
    if (madeCategories) d.note = `${madeCategories} categor${madeCategories === 1 ? 'y' : 'ies'} made`;
    return d;
  },

  // The allergens watched, the household's own words and swaps, and the last label check of each food (a food comes in with the pantry and grocery list; no food is made here).
  async allergies(c) {
    const d = blank();
    const t = tableOf(c.files, 'allergies.csv');
    if (!t) return d;
    const known = (name: string) => ALLERGENS.find((a) => a.key === name.toLowerCase() || a.label.toLowerCase() === name.toLowerCase())?.key ?? null;
    const watching = new Set((await seenAll<{ allergen: string }>(c, 'SELECT allergen FROM allergen_watch WHERE HOUSE(owner_id)')).map((r) => r.allergen));
    const words = new Set((await seenAll<{ allergen: string; word: string }>(c, 'SELECT allergen, word FROM allergen_words WHERE HOUSE(owner_id)')).map((r) => `${r.allergen}|${r.word.toLowerCase()}`));
    const swaps = new Set((await seenAll<{ allergen: string; word: string }>(c, 'SELECT allergen, word FROM allergen_swaps WHERE HOUSE(owner_id)')).map((r) => `${r.allergen}|${r.word.toLowerCase()}`));
    let foods: { id: number; key: string; allergen_checked_on: string | null }[] | undefined;
    for (const [at, row] of t.rows.entries()) {
      const kind = cellOf(row, 'Kind').toLowerCase();
      const allergen = known(cellOf(row, 'Allergen'));
      const word = clean(cellOf(row, 'Word or food'), 120);
      if (kind === 'checked') {
        const day = dayOf(cellOf(row, 'Day'));
        const key = word ? units.nameKey(word) : '';
        if (!word || !day) { skip(d, at, 'its food or day is missing'); continue; }
        d.found += 1;
        const hit = (foods ??= await seenAll<{ id: number; key: string; allergen_checked_on: string | null }>(c, 'SELECT id, key, allergen_checked_on FROM ingredients WHERE HOUSE(owner_id) ORDER BY id')).find((f) => f.key === key);
        if (!hit) { d.unlinked += 1; continue; }
        if (hit.allergen_checked_on) { d.already += 1; continue; }
        const found = cellOf(row, 'Detail');
        let list = '[]';
        try { const parsed = JSON.parse(found || '[]'); if (Array.isArray(parsed)) list = JSON.stringify(parsed.filter((h) => h && typeof h.allergen === 'string' && typeof h.word === 'string').map((h) => ({ allergen: h.allergen, word: h.word }))); } catch { list = '[]'; }
        await c.tx.run('UPDATE ingredients SET allergen_checked_on = ?, allergen_found = ?, allergen_text = ? WHERE id = ?', [day, list, clean(cellOf(row, 'Text read'), 6000), hit.id]);
        d.fresh += 1;
        continue;
      }
      if (!allergen) { skip(d, at, 'it names an allergen Life Is does not know'); continue; }
      if (kind === 'watching') {
        d.found += 1;
        if (watching.has(allergen)) { d.already += 1; continue; }
        await c.tx.run('INSERT INTO allergen_watch (owner_id, allergen, person, created_at) VALUES (?, ?, ?, ?)', [c.owner, allergen, clean(cellOf(row, 'Detail'), 60), c.at]);
        watching.add(allergen);
        d.fresh += 1;
      } else if (kind === 'word') {
        const w = word?.toLowerCase();
        if (!w) { skip(d, at, 'it has no word'); continue; }
        d.found += 1;
        if (words.has(`${allergen}|${w}`)) { d.already += 1; continue; }
        await c.tx.run('INSERT INTO allergen_words (owner_id, allergen, word, created_at) VALUES (?, ?, ?, ?)', [c.owner, allergen, w, c.at]);
        words.add(`${allergen}|${w}`);
        d.fresh += 1;
      } else if (kind === 'swap') {
        const w = word?.toLowerCase();
        if (!w) { skip(d, at, 'it has no word'); continue; }
        d.found += 1;
        if (swaps.has(`${allergen}|${w}`)) { d.already += 1; continue; }
        await c.tx.run('INSERT INTO allergen_swaps (owner_id, allergen, word, swap, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, allergen, w, clean(cellOf(row, 'Detail'), 300) ?? '', c.at]);
        swaps.add(`${allergen}|${w}`);
        d.fresh += 1;
      } else skip(d, at, 'it is not one Life Is knows');
    }
    return d;
  },

  async stores(c) {
    const d = blank();
    const t = tableOf(c.files, 'stores.csv');
    if (!t) return d;
    const have = new Set((await seenAll<{ name: string }>(c, 'SELECT name FROM stores WHERE HOUSE(owner_id)')).map((s) => labelKey(s.name)));
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Store'), 100);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      if (have.has(labelKey(name))) { d.already += 1; continue; }
      const days = numberOf(cellOf(row, 'Price adjustment days'));
      await c.tx.run('INSERT OR IGNORE INTO stores (owner_id, name, note, adjust_days, created_at) VALUES (?, ?, ?, ?, ?)', [c.owner, name, clean(row.notes, 300), days !== null && Number.isInteger(days) && days > 0 && days <= 365 ? days : null, c.at]);
      have.add(labelKey(name));
      d.fresh += 1;
    }
    return d;
  },

  async barcodes(c) {
    const d = blank();
    const t = tableOf(c.files, 'barcodes.csv');
    if (!t) return d;
    const have = new Set((await seenAll<{ barcode: string }>(c, 'SELECT barcode FROM ingredient_barcodes WHERE HOUSE(owner_id)')).map((b) => b.barcode));
    for (const [at, row] of t.rows.entries()) {
      const code = barcodeOf(cellOf(row, 'Barcode'));
      const what = clean(cellOf(row, 'What it is'), 120);
      if (!code) { skip(d, at, 'it is not a barcode'); continue; }
      if (!what) { skip(d, at, 'it does not say what it is'); continue; }
      d.found += 1;
      if (have.has(code)) { d.already += 1; continue; }
      const ingredient = await ingredientFor(c.tx, c.owner, what);
      if (ingredient === null) { d.found -= 1; skip(d, at, 'it does not say what it is'); continue; }
      const size = numberOf(cellOf(row, 'Size amount'));
      const sized = size !== null && size > 0;
      await c.tx.run('INSERT INTO ingredient_barcodes (owner_id, barcode, ingredient_id, label, size_quantity, size_unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [c.owner, code, ingredient, clean(cellOf(row, 'Product name'), 200), sized ? size : null, sized ? units.canonical(clean(cellOf(row, 'Size unit'), 20)) : null, c.at]);
      have.add(code);
      d.fresh += 1;
    }
    return d;
  },

  async prices(c) {
    const d = blank();
    const t = tableOf(c.files, 'prices.csv');
    if (!t) return d;
    const kept = await seenAll<{ label: string; cents: number; store: string | null; day: string }>(c, 'SELECT label, cents, store, day FROM prices WHERE HOUSE(owner_id)');
    const seen = new Seen(kept.map((p) => `${p.day}\n${p.cents}\n${labelKey(p.label)}\n${labelKey(p.store ?? '')}`));
    let storesMade = 0;
    for (const [at, row] of t.rows.entries()) {
      const label = clean(cellOf(row, 'What'), 200);
      const cents = centsOf(cellOf(row, 'Price'));
      const day = dayOf(cellOf(row, 'Day'));
      if (!label || cents === null || !day) { skip(d, at, !label ? 'it says nothing' : cents === null ? 'its price is not an amount of money' : 'its day is not a day'); continue; }
      d.found += 1;
      const store = clean(cellOf(row, 'Shop'), 100);
      if (seen.take(`${day}\n${cents}\n${labelKey(label)}\n${labelKey(store ?? '')}`)) { d.already += 1; continue; }
      if (store) storesMade += (await c.tx.run('INSERT OR IGNORE INTO stores (owner_id, name, created_at) VALUES (?, ?, ?)', [c.owner, store, c.at])).changes;
      const quantity = numberOf(cellOf(row, 'Amount'));
      const saved = centsOf(cellOf(row, 'Saved'));
      await c.tx.run('INSERT INTO prices (owner_id, ingredient_id, grocery_id, label, cents, saved_cents, quantity, unit, store, day, assumed, barcode, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, await ingredientFor(c.tx, c.owner, label), label, cents, saved !== null && saved > 0 ? saved : 0, quantity !== null && quantity > 0 ? quantity : null, units.canonical(clean(cellOf(row, 'Unit'), 20)), store, day,
          yesOf(cellOf(row, 'A guess, not a receipt')) ? 1 : 0, barcodeOf(cellOf(row, 'Barcode')), c.at]);
      d.fresh += 1;
    }
    if (storesMade) d.note = `${storesMade} store${storesMade === 1 ? '' : 's'} added to your list from the prices`;
    return d;
  },

  async coupons(c) {
    const d = blank();
    const t = tableOf(c.files, 'coupons.csv');
    if (!t) return d;
    const kept = await seenAll<{ label: string; store: string | null; code: string | null }>(c, 'SELECT label, store, code FROM coupons WHERE HOUSE(owner_id)');
    const seen = new Seen(kept.map((k) => `${labelKey(k.label)}\n${labelKey(k.store ?? '')}\n${labelKey(k.code ?? '')}`));
    let storesMade = 0;
    for (const [at, row] of t.rows.entries()) {
      const label = clean(cellOf(row, 'Coupon'), 200);
      if (!label) { skip(d, at, 'it has no name'); continue; }
      const off = centsOf(cellOf(row, 'Dollars off'));
      const percent = numberOf(cellOf(row, 'Percent off'));
      const money = off !== null && off > 0 ? off : null;
      // A coupon is money off or a percentage off, never both.
      const part = money === null && percent !== null && percent > 0 && percent <= 100 ? percent : null;
      if (money === null && part === null) { skip(d, at, 'it takes nothing off'); continue; }
      d.found += 1;
      const store = clean(cellOf(row, 'Shop'), 100);
      const code = clean(cellOf(row, 'Code'), 100);
      if (seen.take(`${labelKey(label)}\n${labelKey(store ?? '')}\n${labelKey(code ?? '')}`)) { d.already += 1; continue; }
      if (store) storesMade += (await c.tx.run('INSERT OR IGNORE INTO stores (owner_id, name, created_at) VALUES (?, ?, ?)', [c.owner, store, c.at])).changes;
      const what = clean(cellOf(row, 'What it is for'), 120);
      const fromBook = yesOf(cellOf(row, 'From the shop’s savings book'));
      await c.tx.run('INSERT INTO coupons (owner_id, label, ingredient_id, cents_off, percent_off, store, code, expires_on, used_on, note, created_at, book, item, starts_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, label, what ? await ingredientFor(c.tx, c.owner, what) : null, money, part, store, code, dayOf(cellOf(row, 'Runs out on')), dayOf(cellOf(row, 'Used on')), clean(row.notes, 500), c.at,
          fromBook ? 1 : 0, fromBook ? label : null, fromBook ? dayOf(cellOf(row, 'Starts on')) : null]);
      d.fresh += 1;
    }
    if (storesMade) d.note = `${storesMade} store${storesMade === 1 ? '' : 's'} added to your list from the coupons`;
    return d;
  },

  async projects(c) {
    const d = blank();
    const t = tableOf(c.files, 'projects.csv');
    if (!t) return d;
    const things = new Map<string, number>();
    for (const i of await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM items WHERE owner_id = ? ORDER BY id DESC', [c.owner])) things.set(labelKey(i.name), i.id);
    const seen = new Seen((await c.tx.all<{ name: string }>('SELECT name FROM projects WHERE owner_id = ?', [c.owner])).map((p) => labelKey(p.name)));
    const lines = tableOf(c.files, 'project-lines.csv')?.rows ?? [];
    const time = tableOf(c.files, 'project-time.csv')?.rows ?? [];
    const costs = tableOf(c.files, 'project-costs.csv')?.rows ?? [];
    const steps = tableOf(c.files, 'project-steps.csv')?.rows ?? []; // an older download has none
    const pictures = tableOf(c.files, 'project-pictures.csv')?.rows ?? [];
    // A project's lines, time and costs are told apart by its name: of two with one name, only the first is given them.
    const filled = new Set<string>();
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Project'), 200);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const key = labelKey(name);
      if (seen.take(key)) { d.already += 1; continue; }
      const status = cellOf(row, 'Status').toLowerCase();
      const made = await c.tx.run('INSERT INTO projects (owner_id, name, activity, status, notes, due_on, started_on, finished_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, name, clean(cellOf(row, 'Activity'), 80), ['idea', 'planned', 'active', 'paused', 'done', 'dropped'].includes(status) ? status : 'idea', clean(row.notes, 5000),
          dayOf(cellOf(row, 'Due on')), dayOf(cellOf(row, 'Started on')), dayOf(cellOf(row, 'Finished on')), c.at, c.at]);
      d.fresh += 1;
      if (filled.has(key)) continue;
      filled.add(key);
      const mine = (r: Record<string, string>) => labelKey(cellOf(r, 'Project')) === key;
      let order = 0;
      for (const l of lines.filter(mine)) {
        const label = clean(cellOf(l, 'What it uses'), 200);
        if (!label) continue;
        const quantity = numberOf(cellOf(l, 'Amount'));
        const sized = quantity !== null && quantity > 0;
        await c.tx.run('INSERT INTO project_items (project_id, item_id, label, quantity, unit, used_on, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [made.lastId, things.get(labelKey(label)) ?? null, label, sized ? quantity : null, sized ? units.canonical(clean(cellOf(l, 'Unit'), 20)) : null, dayOf(cellOf(l, 'Used on')), clean(l.notes, 1000), order]);
        order += 1;
      }
      for (const s of time.filter(mine)) {
        const day = dayOf(cellOf(s, 'Day'));
        if (!day) continue;
        const minutes = wholeOf(cellOf(s, 'Minutes'));
        await c.tx.run('INSERT INTO project_sessions (project_id, day, minutes, note, created_at) VALUES (?, ?, ?, ?, ?)', [made.lastId, day, minutes !== null && minutes >= 0 ? minutes : null, clean(s.notes, 1000), c.at]);
      }
      order = 0;
      for (const x of steps.filter(mine)) {
        const text = clean(cellOf(x, 'Step'), 300);
        if (!text || order >= 200) continue;
        await c.tx.run('INSERT INTO project_steps (project_id, position, text, spec, done_on, created_at) VALUES (?, ?, ?, ?, ?, ?)', [made.lastId, order, text, clean(cellOf(x, 'Spec'), 120), dayOf(cellOf(x, 'Done on')), c.at]);
        order += 1;
      }
      order = 0;
      for (const m of costs.filter(mine)) {
        const label = clean(cellOf(m, 'What'), 200);
        if (!label) continue;
        const spent = centsOf(cellOf(m, 'Spent'));
        const paidOn = dayOf(cellOf(m, 'Paid on'));
        const cost = await c.tx.run('INSERT INTO project_costs (project_id, label, planned_cents, actual_cents, paid_on, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [made.lastId, label, centsOf(cellOf(m, 'Planned')), spent, paidOn, clean(m.notes, 1000), order]);
        // A paid cost is a spending entry too, tagged with the project, as when it was paid here.
        if (paidOn && spent !== null) {
          await c.tx.run('INSERT INTO money_entries (owner_id, category_id, label, cents, day, note, created_at, project_id, project_cost_id) VALUES (?, NULL, ?, ?, ?, NULL, ?, ?, ?)',
            [c.owner, label, spent, paidOn, c.at, made.lastId, cost.lastId]);
        }
        order += 1;
      }
      // Pictures kept here come back with their files (see `Pending`); one linked from a photo library comes back as the link.
      order = 0;
      for (const x of pictures.filter(mine)) {
        const kind = cellOf(x, 'Idea or mine').toLowerCase() === 'mine' ? 'mine' : 'idea';
        const file = cellOf(x, 'File');
        const asset = cellOf(x, 'Photo library id');
        if (file) d.pending.push({ file, as: 'project-picture', id: made.lastId, kind, name: cellOf(x, 'Caption') });
        else if (/^[0-9a-fA-F-]{8,64}$/.test(asset) && order < 80) {
          await c.tx.run("INSERT INTO project_pictures (project_id, source, kind, asset_id, caption, sort_order, created_at) VALUES (?, 'immich', ?, ?, ?, ?, ?)", [made.lastId, kind, asset, clean(cellOf(x, 'Caption'), 300), order, c.at]);
          order += 1;
        }
      }
    }
    return d;
  },

  async plans(c) {
    const d = blank();
    const t = tableOf(c.files, 'plans.csv');
    if (!t) return d;
    // What a plan's thing to do points at, found again by its name.
    const byName = async (sql: string) => { const m = new Map<string, number>(); for (const r of await seenAll<{ id: number; name: string }>(c, sql)) m.set(labelKey(r.name), r.id); return m; };
    const pointed: Record<string, Map<string, number>> = {
      recipe: await byName('SELECT id, title AS name FROM recipes WHERE HOUSE(owner_id) ORDER BY id DESC'),
      thing: await byName('SELECT id, name FROM items WHERE owner_id = ? ORDER BY id DESC'),
      media: await byName('SELECT id, title AS name FROM media WHERE owner_id = ? ORDER BY id DESC'),
      project: await byName('SELECT id, name FROM projects WHERE owner_id = ? ORDER BY id DESC'),
    };
    const seen = new Seen((await seenAll<{ name: string; start_day: string }>(c, 'SELECT name, start_day FROM plans WHERE SHOWN(owner_id, just_me)')).map((p) => `${labelKey(p.name)}\n${p.start_day}`));
    const items = tableOf(c.files, 'plan-items.csv')?.rows ?? [];
    const photos = tableOf(c.files, 'plan-photos.csv')?.rows ?? [];
    const jobIds = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM upkeep_jobs WHERE owner_id = ?', [c.owner])).map((j) => [labelKey(j.name), j.id]));
    const lists = tableOf(c.files, 'holiday-lists.csv')?.rows ?? [];
    const trips = tableOf(c.files, 'outdoor-trip-lists.csv')?.rows ?? [];
    const keysOf = (file: string) => new Set((tableOf(c.files, file)?.rows ?? []).map((y) => `${labelKey(cellOf(y, 'Plan'))}\n${dayOf(cellOf(y, 'Starts'))}`));
    const yearKeys = keysOf('holiday-years.csv');
    const tripYearKeys = keysOf('outdoor-trip-years.csv');
    const filled = new Set<string>();
    let library = 0;
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Plan'), 200);
      const start = dayOf(cellOf(row, 'Starts'));
      if (!name || !start) { skip(d, at, name ? 'its first day is not a day' : 'it has no name'); continue; }
      d.found += 1;
      const key = labelKey(name);
      if (seen.take(`${key}\n${start}`)) { d.already += 1; continue; }
      const end = dayOf(cellOf(row, 'Ends'));
      // Parts in words ("Food; Bring list"); words not known are left out, and none at all means the plan shows what it has.
      const partWords = cellOf(row, 'Parts').split(';').map((w) => w.trim().toLowerCase()).filter(Boolean);
      const parts = partWords.length ? PLAN_PARTS.filter((p) => partWords.includes(p.label.toLowerCase())).map((p) => p.key).join(',') || null : null;
      const served = cellOf(row, 'Served at');
      const foodKind = cellOf(row, 'Food is').toLowerCase();
      const timeOf = (words: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(words) ? words : null);
      const startsAt = timeOf(cellOf(row, 'Starts at'));
      const endsAt = startsAt ? timeOf(cellOf(row, 'Ends at')) : null;
      const made = await c.tx.run('INSERT INTO plans (owner_id, name, start_day, end_day, note, story, parts, served_at, food_kind, start_time, end_time, place, just_me, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, name, start, end && end >= start ? end : start, clean(row.notes, 5000),clean(cellOf(row, 'The story'), 20000), parts,
          /^([01]\d|2[0-3]):[0-5]\d$/.test(served) ? served : null, ['meal', 'refreshments'].includes(foodKind) ? foodKind : null, startsAt, endsAt, clean(cellOf(row, 'Place'), 200), yesOf(cellOf(row, 'Just me')) ? 1 : 0, c.at, c.at]);
      d.fresh += 1;
      if (filled.has(key)) continue;
      filled.add(key);
      const mine = (r: Record<string, string>) => labelKey(cellOf(r, 'Plan')) === key;
      let lost = false;
      let order = 1;
      let foods = 0;
      let traditions = 0;
      for (const i of items.filter(mine)) {
        const kind = cellOf(i, 'Kind').toLowerCase();
        const label = clean(cellOf(i, 'What'), 200);
        // Frozen weight: 1 to 60 pounds, as a plan allows; anything else is left out.
        const frozen = numberOf(cellOf(i, 'Frozen (pounds)'));
        const thaw = frozen !== null && frozen >= 1 && frozen <= 60 ? frozen : null;
        if (label && kind === 'food') {
          if (foods < 100) {
            await c.tx.run('INSERT INTO plan_food (plan_id, label, brought_by, thaw_pounds, done, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
              [made.lastId, label, clean(cellOf(i, 'Brought by'), 100), thaw, yesOf(cellOf(i, 'Done')) ? 1 : 0, foods + 1]);
            foods += 1;
          }
          continue;
        }
        if (label && kind === 'tradition') {
          if (traditions < 100) {
            await c.tx.run('INSERT INTO plan_traditions (plan_id, words, done, sort_order) VALUES (?, ?, ?, ?)', [made.lastId, clean(label, 200), yesOf(cellOf(i, 'Done')) ? 1 : 0, traditions + 1]);
            traditions += 1;
          }
          continue;
        }
        if (!label || !['task', 'recipe', 'thing', 'media', 'project'].includes(kind)) continue;
        const ref = kind === 'task' ? null : pointed[kind]!.get(labelKey(label)) ?? null;
        const job = kind === 'task' && cellOf(i, 'Upkeep job') ? jobIds.get(labelKey(cellOf(i, 'Upkeep job'))) ?? null : null;
        const jobSeen = job !== null ? (await c.tx.get<{ last: number | null }>('SELECT MAX(id) AS last FROM upkeep_done WHERE job_id = ?', [job]))!.last ?? 0 : 0;
        if (kind !== 'task' && ref === null) lost = true;
        const quantity = numberOf(cellOf(i, 'Amount'));
        const after = cellOf(i, 'After the trip').toLowerCase();
        const kept = kind === 'thing' && ['dry', 'clean', 'repair', 'replace'].includes(after) ? after : null;
        await c.tx.run('INSERT INTO plan_items (plan_id, kind, ref_id, label, quantity, note, done, sort_order, meal_plan_id, returned, after_trip, after_done, thaw_pounds, job_id, job_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)',
          [made.lastId, kind, ref, label, quantity !== null && quantity > 0 ? quantity : null, clean(i.notes, 1000), yesOf(cellOf(i, 'Done')) ? 1 : 0, order,
            kind === 'thing' && yesOf(cellOf(i, 'Back home')) ? 1 : 0, kept, kept && yesOf(cellOf(i, 'After the trip done')) ? 1 : 0, kind === 'recipe' ? thaw : null, job, jobSeen]);
        order += 1;
      }
      // The check marks on its countdown, found again by the names of what they were for.
      const planChecks = (tableOf(c.files, 'plan-checks.csv')?.rows ?? []).filter((r) => labelKey(cellOf(r, 'Plan')) === key && dayOf(cellOf(r, 'Starts')) === start);
      if (planChecks.length > 0) {
        const foodIds = new Map((await c.tx.all<{ id: number; label: string }>('SELECT id, label FROM plan_food WHERE plan_id = ? ORDER BY id DESC', [made.lastId])).map((f) => [labelKey(f.label), f.id]));
        const recipeItemIds = new Map((await c.tx.all<{ id: number; label: string }>("SELECT id, label FROM plan_items WHERE plan_id = ? AND kind = 'recipe' ORDER BY id DESC", [made.lastId])).map((f) => [labelKey(f.label), f.id]));
        for (const k of planChecks) {
          const what = labelKey(cellOf(k, 'What'));
          const kindOf = cellOf(k, 'Checked off').toLowerCase();
          const recipe = pointed.recipe!.get(what);
          let tick: string | null = null;
          if (kindOf === 'thaw food' && foodIds.has(what)) tick = `f${foodIds.get(what)}`;
          else if (kindOf === 'thaw recipe' && recipeItemIds.has(what)) tick = `t${recipeItemIds.get(what)}`;
          else if (kindOf === 'cook' && recipe !== undefined) tick = `c${recipe}`;
          else if (kindOf === 'recipe step' && recipe !== undefined) {
            const found = await c.tx.get<{ id: number }>('SELECT id FROM prep_steps WHERE owner_id = ? AND recipe_id = ? AND words = ? ORDER BY id LIMIT 1', [c.owner, recipe, cellOf(k, 'Step')]);
            if (found) tick = `r${recipe}:${found.id}`;
          }
          if (tick) await c.tx.run('INSERT OR IGNORE INTO holiday_ticks (plan_id, key) VALUES (?, ?)', [made.lastId, tick]);
        }
      }
      for (const p of photos.filter(mine)) {
        const file = cellOf(p, 'File');
        if (file) d.pending.push({ file, as: 'plan-photo', id: made.lastId, name: cellOf(p, 'Caption'), spot: cellOf(p, 'Decoration spot') });
        else library += 1;
      }
      if (lost) d.unlinked += 1;
      // A holiday's year gets its lists when the holidays come in; any other plan gets them here, with its gifts named after the plan.
      // A trip's year gets its seasons and harvest log when the trips come in; its guests and gifts still come in here.
      const here = (r: Record<string, string>) => labelKey(cellOf(r, 'Plan')) === key && dayOf(cellOf(r, 'Starts')) === start;
      if (!yearKeys.has(`${key}\n${start}`)) await putLists(c, made.lastId, name, lists.filter(here));
      if (!tripYearKeys.has(`${key}\n${start}`)) await putSeasons(c, made.lastId, trips.filter(here));
    }
    if (library) d.note = `${library} photo${library === 1 ? ' that is' : 's that are'} in your photo library, not in the download, ${library === 1 ? 'was' : 'were'} left out`;
    return d;
  },

  async holidays(c) {
    const d = blank();
    const t = tableOf(c.files, 'holidays.csv');
    if (!t) return d;
    const years = tableOf(c.files, 'holiday-years.csv')?.rows ?? [];
    const lists = tableOf(c.files, 'holiday-lists.csv')?.rows ?? [];
    const seen = new Map((await seenAll<{ id: number; name: string }>(c, 'SELECT id, name FROM holidays WHERE HOUSE(owner_id) ORDER BY id')).map((h) => [labelKey(h.name), h.id]));
    const planAt = async (name: string, day: string) => (await c.tx.get<{ id: number }>(household('SELECT id FROM plans WHERE SHOWN(owner_id, just_me) AND start_day = ? AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1', await reachOf(c.tx, c.owner), c.owner, c.today), [c.owner, day, name]))?.id ?? null;
    const tagFor = async (name: string) => {
      const key = labelKey(name);
      const have = await c.tx.get<{ id: number }>('SELECT id FROM tags WHERE owner_id = ? AND key = ? ORDER BY parent_id IS NOT NULL, id LIMIT 1', [c.owner, key]);
      return have?.id ?? (await c.tx.run('INSERT INTO tags (owner_id, name, key, parent_id, created_at) VALUES (?, ?, ?, NULL, ?)', [c.owner, name.replace(/>/g, ' ').slice(0, 60), key, c.at])).lastId;
    };
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Holiday'), 100);
      const rule = cellOf(row, 'How it finds its day').toLowerCase();
      if (!name || !['fixed', 'weekday', 'manual'].includes(rule)) { skip(d, at, name ? 'it does not say how it finds its day' : 'it has no name'); continue; }
      const month = wholeOf(cellOf(row, 'Month'));
      const dayOfMonth = wholeOf(cellOf(row, 'Day of the month'));
      const weekday = wholeOf(cellOf(row, 'Weekday (0 is Sunday)'));
      const nth = wholeOf(cellOf(row, 'Which one (1 to 4, or -1 for the last)'));
      const lead = wholeOf(cellOf(row, 'Start planning (weeks ahead)'));
      // A download made before these columns has none of them: the rule is one of the first three, every year.
      const calendar = cellOf(row, 'Calendar').toLowerCase();
      const otherWay = cellOf(row, 'Other way it finds its day (after or calendar)').toLowerCase();
      // On a calendar Life Is no longer offers, the date still comes in, as one the person sets each year.
      const other = otherWay === 'calendar' && !(CALENDARS as readonly string[]).includes(calendar) ? '' : otherWay;
      const calMonth = cellOf(row, 'Month on that calendar');
      const calDay = wholeOf(cellOf(row, 'Day on that calendar'));
      const everyRaw = wholeOf(cellOf(row, 'Comes back every (years)'));
      const every = everyRaw !== null && everyRaw >= 2 && everyRaw <= 10 ? everyRaw : null;
      const from = wholeOf(cellOf(row, 'Counted from year'));
      const monthOk = month !== null && month >= 1 && month <= 12;
      const fine = other === 'calendar' ? rule === 'manual' && calendarMonths(calendar as CalendarName).some((m) => m.key === calMonth) && calDay !== null && calDay >= 1 && calDay <= 30
        : other === 'after' ? rule === 'manual' && monthOk && dayOfMonth !== null && dayOfMonth >= 1 && dayOfMonth <= 31 && weekday !== null && weekday >= 0 && weekday <= 6
        : other === '' && (rule === 'manual' || (monthOk && (rule === 'fixed' ? dayOfMonth !== null && dayOfMonth >= 1 && dayOfMonth <= 31 : weekday !== null && weekday >= 0 && weekday <= 6 && nth !== null && [1, 2, 3, 4, -1].includes(nth))));
      if (!fine) { skip(d, at, 'its date rule is not complete'); continue; }
      const kept = other === 'calendar' || other === 'after' ? other : null;
      d.found += 1;
      const key = labelKey(name);
      let id = seen.get(key);
      if (id === undefined) {
        const skips = rule !== 'manual' || kept !== null ? every : null;
        id = (await c.tx.run(`INSERT INTO holidays (owner_id, name, rule, month, day_of_month, weekday, nth, rule_kind, calendar, cal_month, cal_day, every_years, every_from, lead_weeks, event_id, first_year, tag_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
          [c.owner, name, rule, rule === 'manual' && kept !== 'after' ? null : month, rule === 'fixed' || kept === 'after' ? dayOfMonth : null, rule === 'weekday' || kept === 'after' ? weekday : null, rule === 'weekday' ? nth : null,
            kept, kept === 'calendar' ? calendar : null, kept === 'calendar' ? calMonth : null, kept === 'calendar' ? calDay : null, skips, skips !== null ? from : null,
            lead !== null && lead >= 1 && lead <= 26 ? lead : 6, wholeOf(cellOf(row, 'First year of the date')), await tagFor(name), c.at, c.at])).lastId;
        seen.set(key, id);
        d.fresh += 1;
      } else d.already += 1;
      for (const y of years.filter((r) => labelKey(cellOf(r, 'Holiday')) === key)) {
        const start = dayOf(cellOf(y, 'Starts'));
        const plan = start ? await planAt(cellOf(y, 'Plan'), start) : null;
        if (!start || plan === null) { if (start || cellOf(y, 'Plan')) d.unlinked += 1; continue; }
        if (await c.tx.get('SELECT 1 AS x FROM holiday_years WHERE plan_id = ?', [plan])) continue;
        const year = Number(start.slice(0, 4));
        if (await c.tx.get('SELECT 1 AS x FROM holiday_years WHERE holiday_id = ? AND year = ?', [id, year])) continue;
        // A download made before food worked on any plan has the dinner time and the turkey here: they become what the plan holds now.
        const time = cellOf(y, 'Dinner at');
        const pounds = numberOf(cellOf(y, 'Turkey (pounds)'));
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) await c.tx.run('UPDATE plans SET served_at = ? WHERE id = ? AND served_at IS NULL', [time, plan]);
        if (pounds !== null && pounds >= 1 && pounds <= 60 && !(await c.tx.get('SELECT 1 AS x FROM plan_food WHERE plan_id = ?', [plan]))) {
          await c.tx.run("INSERT INTO plan_food (plan_id, label, thaw_pounds, done, sort_order) VALUES (?, 'Turkey', ?, 0, 1)", [plan, pounds]);
        }
        await c.tx.run('INSERT INTO holiday_years (plan_id, holiday_id, year, put_up_on, take_down_on, taken_down_on, budget_cents, notes_next, notes_done) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [plan, id, year, dayOf(cellOf(y, 'Put up on')), dayOf(cellOf(y, 'Take down on')),
            dayOf(cellOf(y, 'Taken down on')), centsOf(cellOf(y, 'Budget')), clean(cellOf(y, 'Notes for next year'), 5000), yesOf(cellOf(y, 'Notes for next year asked for')) ? 1 : 0]);
        // What a year keeps comes with a year that is new, never added to one already kept.
        await putLists(c, plan, name, lists.filter((r) => cellOf(r, 'Plan').toLowerCase() === cellOf(y, 'Plan').toLowerCase() && cellOf(r, 'Starts') === start));
      }
    }
    return d;
  },

  async garden(c) {
    const d = blank();
    const t = tableOf(c.files, 'garden.csv');
    const book = await PlaceBook.load(c.tx, c.owner, c.at);
    const things = new Map<string, number>();
    for (const i of await c.tx.all<{ id: number; name: string; place_id: number | null }>('SELECT id, name, place_id FROM items WHERE owner_id = ? ORDER BY id DESC', [c.owner])) {
      things.set(`${labelKey(i.name)}\n${labelKey(i.place_id === null ? '' : book.pathOf(i.place_id))}`, i.id);
    }
    const plantFor = new Map<string, number>();
    for (const p of await c.tx.all<{ id: number; item_id: number }>('SELECT id, item_id FROM plants WHERE owner_id = ?', [c.owner])) {
      const i = await c.tx.get<{ name: string; place_id: number | null }>('SELECT name, place_id FROM items WHERE id = ?', [p.item_id]);
      if (i) plantFor.set(`${labelKey(i.name)}\n${labelKey(i.place_id === null ? '' : book.pathOf(i.place_id))}`, p.id);
    }
    const keyOf = (row: Record<string, string>, name: string) => `${labelKey(cellOf(row, name))}\n${labelKey(book.normal(cellOf(row, 'Place')))}`;
    for (const [at, row] of (t?.rows ?? []).entries()) {
      if (!clean(cellOf(row, 'Plant'), 120)) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const key = keyOf(row, 'Plant');
      if (plantFor.has(key)) { d.already += 1; continue; }
      const itemId = things.get(key);
      if (itemId === undefined) { d.found -= 1; skip(d, at, `${cellOf(row, 'Plant')} is not among your things, so it was left out`); continue; }
      const job = await c.tx.get<{ id: number }>("SELECT id FROM upkeep_jobs WHERE owner_id = ? AND item_id = ? AND kind = 'chore' ORDER BY id LIMIT 1", [c.owner, itemId]);
      const every = wholeOf(cellOf(row, 'Water every (days)'));
      const made = await c.tx.run('INSERT INTO plants (owner_id, item_id, crop, outdoor, water_every, water_job_id, planted_on, how_it_did, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [c.owner, itemId, clean(cellOf(row, 'Kind of plant'), 40), /^indoor/i.test(cellOf(row, 'Lives')) ? 0 : 1, every !== null && every > 0 && every <= 365 && job ? every : null, job?.id ?? null,
          dayOf(cellOf(row, 'Planted on')), clean(row['how it did'], 2000), c.at]);
      plantFor.set(key, made.lastId);
      if (every !== null && !job) d.unlinked += 1;
      d.fresh += 1;
    }
    const harvested = new Set((await c.tx.all<{ plant_id: number; day: string; amount: number | null; unit: string | null }>('SELECT h.plant_id, h.day, h.amount, h.unit FROM plant_harvests h JOIN plants p ON p.id = h.plant_id WHERE p.owner_id = ?', [c.owner]))
      .map((h) => `${h.plant_id}|${h.day}|${h.amount ?? ''}|${labelKey(h.unit ?? '')}`));
    for (const row of tableOf(c.files, 'garden-harvests.csv')?.rows ?? []) {
      const plant = plantFor.get(keyOf(row, 'Plant'));
      const day = dayOf(cellOf(row, 'Day'));
      if (plant === undefined || !day) continue;
      const amount = numberOf(cellOf(row, 'Amount'));
      const unit = clean(cellOf(row, 'Unit'), 30);
      const mark = `${plant}|${day}|${amount ?? ''}|${labelKey(unit ?? '')}`;
      if (harvested.has(mark)) continue;
      harvested.add(mark);
      await c.tx.run('INSERT INTO plant_harvests (plant_id, day, amount, unit, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [plant, day, amount !== null && amount >= 0 ? amount : null, unit, clean(cellOf(row, 'Notes'), 500), c.at]);
    }
    const frostRow = tableOf(c.files, 'garden-frost.csv')?.rows[0];
    if (frostRow && !(await c.tx.get('SELECT 1 AS yes FROM garden_frost WHERE owner_id = ?', [c.owner]))) {
      const md = (text: string) => { const m = /^(\d{2})-(\d{2})$/.exec(text); return m && dayOf(`2024-${text}`) ? text : null; };
      const how = cellOf(frostRow, 'How it was found') === 'weather' ? 'weather' : 'typed';
      await c.tx.run('INSERT INTO garden_frost (owner_id, last_spring, first_fall, how, worked_out_on) VALUES (?, ?, ?, ?, ?)',
        [c.owner, md(cellOf(frostRow, 'Last spring frost (month-day)')), md(cellOf(frostRow, 'First fall frost (month-day)')), how, dayOf(cellOf(frostRow, 'Worked out on'))]);
    }
    const kept = new Set((await c.tx.all<{ plant_id: number }>('SELECT DISTINCT f.plant_id FROM plant_photos f JOIN plants p ON p.id = f.plant_id WHERE p.owner_id = ?', [c.owner])).map((r) => r.plant_id));
    for (const row of tableOf(c.files, 'garden-photos.csv')?.rows ?? []) {
      const plant = plantFor.get(keyOf(row, 'Plant'));
      const file = cellOf(row, 'File');
      if (plant === undefined || !file || kept.has(plant)) continue;
      d.pending.push({ file, as: 'plant-photo', id: plant, name: cellOf(row, 'Caption') });
    }
    return d;
  },

  async trips(c) {
    const d = blank();
    const t = tableOf(c.files, 'outdoor-trips.csv');
    if (!t) return d;
    const years = tableOf(c.files, 'outdoor-trip-years.csv')?.rows ?? [];
    const lists = tableOf(c.files, 'outdoor-trip-lists.csv')?.rows ?? [];
    const seen = new Map((await c.tx.all<{ id: number; name: string }>('SELECT id, name FROM outdoor_trips WHERE owner_id = ? ORDER BY id', [c.owner])).map((h) => [labelKey(h.name), h.id]));
    const planAt = async (name: string, day: string) => (await c.tx.get<{ id: number }>('SELECT id FROM plans WHERE owner_id = ? AND start_day = ? AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1', [c.owner, day, name]))?.id ?? null;
    const tagFor = async (name: string) => {
      const key = labelKey(name);
      const have = await c.tx.get<{ id: number }>('SELECT id FROM tags WHERE owner_id = ? AND key = ? ORDER BY parent_id IS NOT NULL, id LIMIT 1', [c.owner, key]);
      return have?.id ?? (await c.tx.run('INSERT INTO tags (owner_id, name, key, parent_id, created_at) VALUES (?, ?, ?, NULL, ?)', [c.owner, name.replace(/>/g, ' ').slice(0, 60), key, c.at])).lastId;
    };
    const partOf = (text: string) => (['camping', 'fishing', 'hunting'].includes(text.toLowerCase()) ? text.toLowerCase() : null);
    const thingNamed = (name: string) => (name ? c.tx.get<{ id: number }>('SELECT id FROM items WHERE owner_id = ? AND name = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1', [c.owner, name]) : Promise.resolve(undefined));
    for (const [at, row] of t.rows.entries()) {
      const name = clean(cellOf(row, 'Trip'), 100);
      if (!name) { skip(d, at, 'it has no name'); continue; }
      d.found += 1;
      const key = labelKey(name);
      let id = seen.get(key);
      if (id === undefined) {
        id = (await c.tx.run('INSERT INTO outdoor_trips (owner_id, name, camping, fishing, hunting, private, tag_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [c.owner, name, yesOf(cellOf(row, 'Camping')) ? 1 : 0, yesOf(cellOf(row, 'Fishing')) ? 1 : 0, yesOf(cellOf(row, 'Hunting')) ? 1 : 0, yesOf(cellOf(row, 'Private')) ? 1 : 0, await tagFor(name), c.at, c.at])).lastId;
        seen.set(key, id);
        d.fresh += 1;
      } else d.already += 1;
      for (const y of years.filter((r) => labelKey(cellOf(r, 'Trip')) === key)) {
        const start = dayOf(cellOf(y, 'Starts'));
        const plan = start ? await planAt(cellOf(y, 'Plan'), start) : null;
        if (!start || plan === null) { if (start || cellOf(y, 'Plan')) d.unlinked += 1; continue; }
        if (await c.tx.get('SELECT 1 AS x FROM outdoor_trip_years WHERE plan_id = ?', [plan])) continue;
        const year = Number(start.slice(0, 4));
        if (await c.tx.get('SELECT 1 AS x FROM outdoor_trip_years WHERE trip_id = ? AND year = ?', [id, year])) continue;
        await c.tx.run('INSERT INTO outdoor_trip_years (plan_id, trip_id, year, water, campground, site, confirmation, check_in, check_out, event_id, budget_cents, notes_next, notes_done) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)',
          [plan, id, year, clean(cellOf(y, 'Water'), 200), clean(cellOf(y, 'Campground'), 200), clean(cellOf(y, 'Site'), 100), clean(cellOf(y, 'Confirmation'), 100), dayOf(cellOf(y, 'Check in')), dayOf(cellOf(y, 'Check out')),
            centsOf(cellOf(y, 'Budget')), clean(cellOf(y, 'Notes for next year'), 5000), yesOf(cellOf(y, 'Notes for next year asked for')) ? 1 : 0]);
        // What a year keeps comes with a year that is new, never added to one already kept.
        let order = 1;
        for (const l of lists.filter((r) => cellOf(r, 'Plan').toLowerCase() === cellOf(y, 'Plan').toLowerCase() && cellOf(r, 'Starts') === start)) {
          const list = cellOf(l, 'List').toLowerCase();
          const label = clean(cellOf(l, 'Name'), 300);
          const part = partOf(cellOf(l, 'Part'));
          const day = dayOf(cellOf(l, 'Day'));
          const status = cellOf(l, 'Status').toLowerCase();
          const also = cellOf(l, 'Also');
          const note = clean(cellOf(l, 'Note'), 500);
          if (!label || !part) continue;
          if (list === 'gear') {
            const thing = await thingNamed(also);
            const after = /after (dry|clean|repair|replace)/.exec(status)?.[1] ?? null;
            const amount = numberOf(cellOf(l, 'Amount'));
            await c.tx.run('INSERT INTO outdoor_gear (plan_id, part, thing_id, label, quantity, caliber, packed, returned, after_trip, after_done, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              [plan, part, thing?.id ?? null, label.slice(0, 200), amount !== null && amount > 0 ? amount : null, part === 'hunting' ? clean(cellOf(l, 'Tag number or caliber'), 40) : null, status.includes('packed') ? 1 : 0, status.includes('returned') ? 1 : 0,
                after, after && status.includes('after done') ? 1 : 0, note, order]);
          } else if (list === 'season' && part !== 'camping') {
            if (!day) continue;
            const remind = wholeOf(cellOf(l, 'Amount'));
            await c.tx.run('INSERT INTO outdoor_seasons (plan_id, part, label, opens_on, closes_on, remind_days, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [plan, part, label.slice(0, 100), day, dayOf(cellOf(l, 'Place or water')), remind !== null && remind >= 0 && remind <= 120 ? remind : 7, note]);
          } else if (list === 'catch') {
            if (!day) continue;
            const length = numberOf(cellOf(l, 'Length (inches)'));
            const weight = numberOf(cellOf(l, 'Weight (pounds)'));
            const lure = await thingNamed(also);
            await c.tx.run('INSERT INTO outdoor_catch (plan_id, fish, day, water, length_inches, weight_lb, kept, lure_thing_id, lure, frozen, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              [plan, label.slice(0, 100), day, clean(cellOf(l, 'Place or water'), 200), length !== null && length >= 0 ? length : null, weight !== null && weight >= 0 ? weight : null, status.includes('kept') ? 1 : 0,
                lure?.id ?? null, clean(also, 100), status.includes('frozen') ? 1 : 0, note]);
          } else if (list === 'harvest') {
            if (!day) continue;
            const weight = numberOf(cellOf(l, 'Weight (pounds)'));
            await c.tx.run('INSERT INTO outdoor_harvest (plan_id, animal, day, place, tag_number, weight_lb, frozen, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
              [plan, label.slice(0, 100), day, clean(cellOf(l, 'Place or water'), 200), clean(cellOf(l, 'Tag number or caliber'), 60), weight !== null && weight >= 0 ? weight : null, status.includes('frozen') ? 1 : 0, note]);
          } else continue;
          order += 1;
        }
      }
    }
    return d;
  },

  async budget(c) {
    const d = blank();
    const income = tableOf(c.files, 'money-income.csv');
    const goals = tableOf(c.files, 'money-goals.csv');
    if (!income && !goals) return d;
    const every = ['weekly', 'biweekly', 'twice_monthly', 'monthly', 'yearly', 'once'];
    const incomeSeen = new Seen((await c.tx.all<{ name: string; cents: number; every: string; start_day: string | null }>('SELECT name, cents, every, start_day FROM money_income WHERE owner_id = ?', [c.owner]))
      .map((i) => `${labelKey(i.name)}\n${i.cents}\n${i.every}\n${i.start_day ?? ''}`));
    for (const [at, row] of (income?.rows ?? []).entries()) {
      const name = clean(cellOf(row, 'What'), 120);
      const cents = centsOf(cellOf(row, 'Amount'));
      const how = cellOf(row, 'How often').toLowerCase().replace(/\s+/g, '_');
      if (!name || cents === null || !every.includes(how)) { skip(d, at, !name ? 'it says nothing' : cents === null ? 'its amount is not an amount of money' : 'it does not say how often'); continue; }
      d.found += 1;
      const start = dayOf(cellOf(row, 'First day'));
      if (incomeSeen.take(`${labelKey(name)}\n${cents}\n${how}\n${start ?? ''}`)) { d.already += 1; continue; }
      const end = dayOf(cellOf(row, 'Last day'));
      await c.tx.run('INSERT INTO money_income (owner_id, name, cents, every, start_day, end_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [c.owner, name, cents, how, start, start && end && end < start ? null : end, c.at]);
      d.fresh += 1;
    }
    const goalSeen = new Seen((await c.tx.all<{ name: string }>('SELECT name FROM money_goals WHERE owner_id = ?', [c.owner])).map((g) => labelKey(g.name)));
    const saved = tableOf(c.files, 'money-goal-saved.csv')?.rows ?? [];
    const lines = tableOf(c.files, 'money-goal-lines.csv')?.rows ?? [];
    const filled = new Set<string>();
    for (const [at, row] of (goals?.rows ?? []).entries()) {
      const name = clean(cellOf(row, 'Goal'), 120);
      const target = centsOf(cellOf(row, 'Target'));
      if (!name || target === null || target <= 0) { skip(d, at, !name ? 'it has no name' : 'its target is not an amount of money'); continue; }
      d.found += 1;
      const key = labelKey(name);
      if (goalSeen.take(key)) { d.already += 1; continue; }
      const forProject = cellOf(row, 'For project');
      const project = forProject ? await c.tx.get<{ id: number }>('SELECT id FROM projects WHERE owner_id = ? AND name = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1', [c.owner, forProject]) : undefined;
      const forPlan = cellOf(row, 'For plan');
      const plan = forPlan ? await c.tx.get<{ id: number }>('SELECT id FROM plans WHERE owner_id = ? AND name = ? COLLATE NOCASE AND start_day = ? AND id NOT IN (SELECT plan_id FROM money_goals WHERE plan_id IS NOT NULL) ORDER BY id LIMIT 1', [c.owner, forPlan, dayOf(cellOf(row, 'Plan starts')) ?? '']) : undefined;
      const made = await c.tx.run('INSERT INTO money_goals (owner_id, name, target_cents, by_day, project_id, plan_id, settled_on, created_at, made_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [c.owner, name, target, dayOf(cellOf(row, 'Reach it by')), project?.id ?? null, plan?.id ?? null, dayOf(cellOf(row, 'Settled on')), c.at, dayOf(cellOf(row, 'Made on')) ?? c.today]);
      d.fresh += 1;
      // Each put-toward is told apart by the goal's name: of two goals with one name, only the first is given them.
      if (filled.has(key)) continue;
      filled.add(key);
      for (const s of saved.filter((r) => labelKey(cellOf(r, 'Goal')) === key)) {
        const day = dayOf(cellOf(s, 'Day'));
        const cents = signedCentsOf(cellOf(s, 'Amount (below zero is taken out)'));
        if (!day || cents === null || cents === 0) continue;
        await c.tx.run('INSERT INTO money_goal_saved (goal_id, day, cents, created_at) VALUES (?, ?, ?, ?)', [made.lastId, day, cents, c.at]);
      }
      // The costs typed on it. One hidden from a person this Life Is does not know is left out, never shown to everyone.
      for (const l of lines.filter((r) => labelKey(cellOf(r, 'Goal')) === key)) {
        const label = clean(cellOf(l, 'Line'), 200);
        const priced = cellOf(l, 'Price');
        const cents = priced === '' ? null : centsOf(priced);
        if (!label || (priced !== '' && cents === null)) continue;
        const hiddenName = cellOf(l, 'Hidden from');
        const hidden = hiddenName ? await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [hiddenName]) : undefined;
        if (hiddenName && !hidden) continue;
        await c.tx.run('INSERT INTO money_goal_lines (goal_id, label, cents, hidden_from, created_at) VALUES (?, ?, ?, ?, ?)', [made.lastId, label, cents, hidden?.id ?? null, c.at]);
      }
    }
    return d;
  },

  async splits(c) {
    const d = blank();
    const t = tableOf(c.files, 'splits.csv');
    if (!t) return d;
    const groups = new Map<string, Record<string, string>[]>();
    for (const row of t.rows) {
      const k = cellOf(row, 'Split');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(row);
    }
    const seen = new Seen((await c.tx.all<{ what: string; total_cents: number; day: string }>(
      'SELECT s.what, s.total_cents, s.day FROM splits s WHERE s.creator_id = ? OR EXISTS (SELECT 1 FROM split_shares x WHERE x.split_id = s.id AND x.user_id = ?)', [c.owner, c.owner]))
      .map((s) => `${labelKey(s.what)}\n${s.total_cents}\n${s.day}`));
    let n = 0;
    for (const rows of groups.values()) {
      n += 1;
      const first = rows[0]!;
      const what = clean(cellOf(first, 'What'), 200);
      const total = centsOf(cellOf(first, 'Total'));
      const day = dayOf(cellOf(first, 'Day'));
      if (!what || total === null || total <= 0 || !day) { skip(d, n - 1, !what ? 'it says nothing about what it was for' : 'its total or its day cannot be read'); continue; }
      d.found += 1;
      if (seen.take(`${labelKey(what)}\n${total}\n${day}`)) { d.already += 1; continue; }
      const people: { user_id: number | null; name: string | null; cents: number; paid: boolean; settled: string | null }[] = [];
      const used = new Set<string>();
      let bad = '';
      for (const r of rows) {
        const who = clean(cellOf(r, 'Person'), 60);
        const cents = centsOf(cellOf(r, 'Share'));
        if (!who || cents === null) { bad = 'a share cannot be read'; break; }
        const user = cellOf(r, 'Kind of person') === 'typed' ? undefined : await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [who]);
        const key = user ? `u${user.id}` : `n${labelKey(who)}`;
        if (used.has(key)) { bad = 'a person is in it twice'; break; }
        used.add(key);
        people.push({ user_id: user?.id ?? null, name: user ? null : who, cents, paid: yesOf(cellOf(r, 'Paid it')), settled: dayOf(cellOf(r, 'Settled on')) });
      }
      if (!bad && (people.length < 2 || people.filter((p) => p.paid).length !== 1)) bad = 'it needs two people and one who paid';
      if (!bad && people.reduce((sum, p) => sum + p.cents, 0) !== total) bad = 'the shares do not add up to the total';
      if (bad) { skip(d, n - 1, bad); continue; }
      const made = await c.tx.run('INSERT INTO splits (creator_id, what, total_cents, day, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [c.owner, what, total, day, clean(cellOf(first, 'Note'), 1000), c.at]);
      for (const [at, p] of people.entries()) {
        await c.tx.run('INSERT INTO split_shares (split_id, user_id, name, cents, paid, settled_on, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)', [made.lastId, p.user_id, p.name, p.cents, p.paid ? 1 : 0, p.paid ? null : p.settled, at]);
      }
      d.fresh += 1;
    }
    return d;
  },

  async pots(c) {
    const d = blank();
    const t = tableOf(c.files, 'money-pots.csv');
    if (!t) return d;
    const byName = new Map<string, { name: string; rows: Record<string, string>[] }>();
    for (const row of t.rows) {
      const name = clean(cellOf(row, 'Pot'), 80);
      if (!name) continue;
      const k = labelKey(name);
      if (!byName.has(k)) byName.set(k, { name, rows: [] });
      byName.get(k)!.rows.push(row);
    }
    for (const pot of byName.values()) {
      d.found += 1;
      const first = pot.rows[0]!;
      let id = (await c.tx.get<{ id: number }>('SELECT id FROM money_pots WHERE owner_id = ? AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1', [c.owner, pot.name]))?.id ?? null;
      const old = id !== null;
      if (id === null) {
        id = (await c.tx.run('INSERT INTO money_pots (owner_id, name, closed_on, created_at) VALUES (?, ?, ?, ?)', [c.owner, pot.name, dayOf(cellOf(first, 'Closed on')), c.at])).lastId;
        for (const who of listOf(cellOf(first, 'Shared with'))) {
          const user = await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [who]);
          if (user && user.id !== c.owner) await c.tx.run('INSERT OR IGNORE INTO money_pot_shares (pot_id, user_id) VALUES (?, ?)', [id, user.id]);
          else d.unlinked += 1;
        }
      }
      const have = new Seen((await c.tx.all<{ day: string; cents: number; note: string | null }>('SELECT day, cents, note FROM money_pot_lines WHERE pot_id = ?', [id])).map((l) => `${l.day}\n${l.cents}\n${l.note ?? ''}`));
      let added = 0;
      for (const r of pot.rows) {
        const day = dayOf(cellOf(r, 'Day'));
        const cents = signedCentsOf(cellOf(r, 'Amount (below zero is taken out)'));
        if (!day || cents === null || cents === 0) continue;
        const note = clean(cellOf(r, 'Note'), 300);
        if (have.take(`${day}\n${cents}\n${note ?? ''}`)) continue;
        const by = cellOf(r, 'Added by') ? await c.tx.get<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [cellOf(r, 'Added by')]) : undefined;
        await c.tx.run('INSERT INTO money_pot_lines (pot_id, user_id, day, cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, by?.id ?? c.owner, day, cents, note, c.at]);
        added += 1;
      }
      if (old && added === 0) d.already += 1; else d.fresh += 1;
    }
    return d;
  },

  async tags(c) {
    const d = blank();
    const t = tableOf(c.files, 'tags.csv');
    if (!t) return d;
    const targets = new Map<TagKind, Map<string, number[]>>();
    const used = new Map<string, number>();
    const countTags = async () => (await c.tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM tags WHERE owner_id = ?', [c.owner]))?.n ?? 0;
    for (const [at, row] of t.rows.entries()) {
      const path = cellOf(row, 'Tag');
      if (!path) { skip(d, at, 'it has no tag'); continue; }
      const before = await countTags();
      const tag = await ensurePath(c.tx, c.owner, path, c.at);
      if (tag === null) { skip(d, at, 'it has no tag'); continue; }
      d.found += 1;
      let fresh = (await countTags()) > before;
      const label = cellOf(row, 'Used on');
      const title = cellOf(row, 'Name');
      if (label || title) {
        const kind = tagKindOfLabel(label);
        let id: number | undefined;
        if (kind && title) {
          if (!targets.has(kind)) targets.set(kind, await targetsByTitle(c.tx, c.owner, kind));
          // Of several with one name, the nth row for a tag goes to the nth of them, so twins are not all tagged.
          const same = `${tag}\n${kind}\n${labelKey(title)}`;
          const nth = used.get(same) ?? 0;
          used.set(same, nth + 1);
          id = targets.get(kind)!.get(labelKey(title))?.[nth];
        }
        if (id === undefined) d.unlinked += 1;
        else if ((await c.tx.run('INSERT OR IGNORE INTO tag_links (tag_id, kind, target_id) VALUES (?, ?, ?)', [tag, kind!, id])).changes > 0) fresh = true;
      }
      if (fresh) d.fresh += 1;
      else d.already += 1;
    }
    return d;
  },
};
/** How a jotting's tie is written in jottings.csv: the kind's word, then the name. */
const TIE_WORDS: Record<TieKind, string> = { project: 'Project', thing: 'Thing', recipe: 'Recipe', plan: 'Plan', pet: 'Pet' };
const ORDER = ['places', 'things', 'recipes', 'meals', 'cooked', 'stepfixes', 'cookingplaces', 'grocery', 'pantry', 'leftovers', 'preserving', 'preservingsupplies', 'allergies', 'household', 'care', 'pets', 'upkeep', 'routines', 'medicines', 'measures', 'daycounts', 'checkups', 'checkins', 'incidents', 'manual', 'services', 'meters', 'licenses', 'renting', 'collection', 'lists', 'events', 'money', 'stores', 'barcodes', 'prices', 'coupons', 'projects', 'plans', 'jottings', 'garden', 'holidays', 'trips', 'budget', 'splits', 'pots', 'tags'];

function rowsIn(files: Files, info: KindInfo): number {
  return tableOf(files, info.file)?.rows.length ?? 0;
}

function asReport(info: KindInfo, d: Done | null, found: number, pictures: number): KindReport {
  return { key: info.key, label: info.label, importable: info.importable, found: d ? d.found : found, fresh: d?.fresh ?? 0, already: d?.already ?? 0, unlinked: d?.unlinked ?? 0, skipped: d?.skipped ?? [], pictures, note: d?.note };
}

function checkedFiles(files: Files): void {
  if (!files || typeof files !== 'object') throw new Problem(400, 'Choose the zip file you downloaded');
  const names = Object.keys(files).map((n) => n.toLowerCase());
  const known = KINDS.map((k) => k.file);
  if (!names.some((n) => known.includes(n) || known.includes(n.replace(/^[^/]*\//, '')) || n.endsWith('readme.txt'))) {
    throw new Problem(400, "That doesn't look like a download made by Life Is. Choose the zip you got from “Export everything”.");
  }
}

/**
 * What a download holds, kind by kind: how many records, how many of them are new, how many are already kept.
 * Nothing is kept: the whole import is tried inside one transaction that is then undone.
 */
export async function lookAtDownload(db: Db, owner: number, files: Files, clock: Clock = () => new Date()): Promise<{ kinds: KindReport[]; made_on: string | null }> {
  checkedFiles(files);
  const ctx = (tx: Queries): Ctx => ({ tx, owner, today: todayOf(clock), at: stamp(clock()), files });
  const results = new Map<string, Done>();
  const tx = await db.begin();
  try {
    for (const key of ORDER) {
      try { results.set(key, await importers[key]!(ctx(tx))); } catch { /* a kind that fails now is reported when it is really tried */ }
    }
  } finally {
    await tx.rollback();
  }
  const readme = Object.keys(files).find((n) => n.toLowerCase().endsWith('readme.txt'));
  const made = readme ? /(?:Made on|Creado el) (\d{4}-\d{2}-\d{2})/.exec(files[readme] ?? '')?.[1] ?? null : null;
  return {
    made_on: made,
    kinds: KINDS.map((info) => {
      const d = results.get(info.key) ?? null;
      const pictures = d ? d.pending.length : 0;
      return asReport(info, info.importable ? d : null, rowsIn(files, info), pictures);
    }),
  };
}

/**
 * Brings the chosen kinds in. Each is its own transaction: one that fails is undone and reported, and the
 * others stand. Returns what each did, and the pictures and papers that belong to what was added (the page
 * sends those next, a few at a time, to `bringInPictures`).
 */
export async function bringInDownload(db: Db, owner: number, files: Files, chosen: string[], clock: Clock = () => new Date()): Promise<Brought> {
  checkedFiles(files);
  if (!Array.isArray(chosen) || chosen.some((k) => typeof k !== 'string')) throw new Problem(400, 'Choose what to import');
  const kinds: KindReport[] = [];
  const pending: Pending[] = [];
  for (const key of ORDER.filter((k) => chosen.includes(k))) {
    const info = KINDS.find((k) => k.key === key)!;
    try {
      const d = await atomic(db, (tx) => importers[key]!({ tx, owner, today: todayOf(clock), at: stamp(clock()), files }));
      pending.push(...d.pending);
      kinds.push({ ...asReport(info, d, rowsIn(files, info), d.pending.length), ok: true });
    } catch (problem) {
      const why = problem instanceof Problem ? problem.message : 'Something went wrong while reading it';
      kinds.push({ ...asReport(info, null, rowsIn(files, info), 0), ok: false, problem: `${why}. Nothing from ${info.label.toLowerCase()} was kept.` });
    }
  }
  return { kinds, pending };
}

export type PictureIn = { as: Pending['as']; id: number; kind?: string; name?: string; spot?: string; bytes: Uint8Array };
const PAPER_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

/**
 * Keeps pictures and papers on records that came in (see `Pending`). Only ever one that has none yet, and only
 * the person's own: a thing that has a photo keeps it, and nothing is replaced.
 */
export async function bringInPictures(db: Db, owner: number, pictures: PictureIn[], clock: Clock = () => new Date()): Promise<{ kept: number; left: number }> {
  let kept = 0;
  let left = 0;
  const at = stamp(clock());
  await atomic(db, async (tx) => {
    for (const p of pictures) {
      const type = p.bytes.length > 4 && p.bytes[0] === 0x25 && p.bytes[1] === 0x50 && p.bytes[2] === 0x44 && p.bytes[3] === 0x46 ? 'application/pdf' : pictureType(p.bytes);
      if (!type || p.bytes.length > 12_000_000 || !Number.isInteger(p.id)) { left += 1; continue; }
      if (p.as === 'thing-photo') {
        const ok = await tx.get('SELECT i.id FROM items i WHERE i.id = ? AND i.owner_id = ? AND NOT EXISTS (SELECT 1 FROM item_photos x WHERE x.item_id = i.id)', [p.id, owner]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 8_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO item_photos (item_id, type, bytes) VALUES (?, ?, ?)', [p.id, type, p.bytes]);
      } else if (p.as === 'thing-paper') {
        const kind = ['receipt', 'manual', 'warranty', 'other'].includes(p.kind ?? '') ? p.kind! : 'other';
        const name = clean(p.name, 120) ?? (kind === 'other' ? 'Paper' : kind[0]!.toUpperCase() + kind.slice(1));
        const ok = await tx.get('SELECT i.id FROM items i WHERE i.id = ? AND i.owner_id = ? AND (SELECT COUNT(*) FROM item_documents d WHERE d.item_id = i.id) < 20 AND NOT EXISTS (SELECT 1 FROM item_documents d WHERE d.item_id = i.id AND d.name = ? AND d.kind = ?)', [p.id, owner, name, kind]);
        if (!ok || !PAPER_TYPES.includes(type)) { left += 1; continue; }
        await tx.run('INSERT INTO item_documents (item_id, kind, name, type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)', [p.id, kind, name, type, p.bytes, at]);
      } else if (p.as === 'pet-photo') {
        const ok = await tx.get('SELECT id FROM pets WHERE id = ? AND owner_id = ? AND photo IS NULL', [p.id, owner]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 8_000_000) { left += 1; continue; }
        await tx.run('UPDATE pets SET photo_type = ?, photo = ? WHERE id = ?', [type, p.bytes, p.id]);
      } else if (p.as === 'medicine-photo') {
        const ok = await tx.get('SELECT id FROM medicines WHERE id = ? AND owner_id = ? AND photo IS NULL', [p.id, owner]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 8_000_000) { left += 1; continue; }
        await tx.run('UPDATE medicines SET photo_type = ?, photo = ? WHERE id = ?', [type, p.bytes, p.id]);
      } else if (p.as === 'plan-photo') {
        const ok = await tx.get<{ last: number | null }>(
          'SELECT (SELECT MAX(x.sort_order) FROM plan_photos x WHERE x.plan_id = l.id) AS last FROM plans l WHERE l.id = ? AND l.owner_id = ? AND (SELECT COUNT(*) FROM plan_photos x WHERE x.plan_id = l.id) < 80 AND NOT EXISTS (SELECT 1 FROM plan_photos x WHERE x.plan_id = l.id AND x.bytes = ?)',
          [p.id, owner, p.bytes]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 3_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO plan_photos (plan_id, source, type, bytes, caption, sort_order, created_at, spot) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [p.id, 'kept', type, p.bytes, clean(p.name, 300), (ok.last ?? 0) + 1, at, clean(p.spot, 100)]);
      } else if (p.as === 'project-picture') {
        const ok = await tx.get<{ last: number | null }>(
          'SELECT (SELECT MAX(x.sort_order) FROM project_pictures x WHERE x.project_id = l.id) AS last FROM projects l WHERE l.id = ? AND l.owner_id = ? AND (SELECT COUNT(*) FROM project_pictures x WHERE x.project_id = l.id) < 80 AND NOT EXISTS (SELECT 1 FROM project_pictures x WHERE x.project_id = l.id AND x.bytes = ?)',
          [p.id, owner, p.bytes]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 3_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO project_pictures (project_id, source, kind, type, bytes, caption, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [p.id, 'kept', p.kind === 'mine' ? 'mine' : 'idea', type, p.bytes, clean(p.name, 300), (ok.last ?? 0) + 1, at]);
      } else if (p.as === 'rental-photo') {
        const phase = p.kind === 'out' ? 'out' : 'in';
        const ok = await tx.get('SELECT r.id FROM rental_rooms r WHERE r.id = ? AND r.owner_id = ? AND (SELECT COUNT(*) FROM rental_photos x WHERE x.room_id = r.id AND x.phase = ?) < 12 AND NOT EXISTS (SELECT 1 FROM rental_photos x WHERE x.room_id = r.id AND x.bytes = ?)', [p.id, owner, phase, p.bytes]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 8_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO rental_photos (room_id, phase, day, type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)', [p.id, phase, /^\d{4}-\d\d-\d\d$/.test(p.spot ?? '') ? p.spot! : todayOf(clock), type, p.bytes, at]);
      } else if (p.as === 'plant-photo') {
        const ok = await tx.get<{ last: number | null }>(
          'SELECT (SELECT MAX(x.sort_order) FROM plant_photos x WHERE x.plant_id = l.id) AS last FROM plants l WHERE l.id = ? AND l.owner_id = ? AND (SELECT COUNT(*) FROM plant_photos x WHERE x.plant_id = l.id) < 40 AND NOT EXISTS (SELECT 1 FROM plant_photos x WHERE x.plant_id = l.id AND x.bytes = ?)',
          [p.id, owner, p.bytes]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 3_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO plant_photos (plant_id, source, type, bytes, caption, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [p.id, 'kept', type, p.bytes, clean(p.name, 300), (ok.last ?? 0) + 1, at]);
      } else if (p.as === 'cover') {
        const ok = await tx.get('SELECT m.id FROM media m WHERE m.id = ? AND m.owner_id = ? AND NOT EXISTS (SELECT 1 FROM media_covers x WHERE x.media_id = m.id)', [p.id, owner]);
        if (!ok || type === 'application/pdf' || p.bytes.length > 8_000_000) { left += 1; continue; }
        await tx.run('INSERT INTO media_covers (media_id, type, bytes) VALUES (?, ?, ?)', [p.id, type, p.bytes]);
      } else { left += 1; continue; }
      kept += 1;
    }
  });
  return { kept, left };
}

/** A download's files, read from the zip: the spreadsheets and text as text, and the pictures and papers as bytes. For the tests and for anywhere that holds the whole zip. */
export async function splitDownload(zip: Uint8Array): Promise<{ files: Files; pictures: Map<string, Uint8Array> }> {
  const files: Files = {};
  const pictures = new Map<string, Uint8Array>();
  for (const f of await readZip(zip)) {
    if (/\.(csv|txt|json)$/i.test(f.path)) files[f.path] = new TextDecoder().decode(f.bytes).replace(/^﻿/, '');
    else pictures.set(f.path, f.bytes);
  }
  return { files, pictures };
}

