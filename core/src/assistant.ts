/**
 * An optional assistant: questions about your own household, answered by an AI model you choose.
 *
 * Answers come from one of two places, chosen by the person:
 *   - the phone's own built-in AI (Apple Intelligence on an iPhone or iPad, Gemini Nano on Android), in the app.
 *     The model is part of the phone, so nothing leaves the device. It is small, so it is given less.
 *   - a model at an address: one you run yourself (Ollama, LM Studio,
 *     llama.cpp's server: all speak the same OpenAI-style language). Addresses on this computer or your own
 *     network are allowed as they are. Anything else (a cloud AI) needs an explicit "yes, my information leaves
 *     this computer" tick, and that is off by default.
 *
 * What the model is given is chosen by you, part by part (the kitchen, your things, projects, spending, the
 * calendar), and you can see exactly what was sent with every answer. Never: mail, passwords, notes on the
 * calendar, or anything someone else hasn't shared with you. Times from a calendar you follow go as "busy" and
 * nothing more, whatever that calendar shows elsewhere.
 *
 * Bring your own AI: the assistant is optional, and works with a local AI or a cloud model of the person's choice, with
 * their own key. Buying Life Is does not include an AI.
 *
 * Every answer is labeled, part by part: "From your records" or "General idea" (a cooking tip, an ingredient swap).
 * The model marks its parts; a part is only ever labeled as records when records were really read for that question.
 * Then plain code (answerCheck.ts) looks for every name in what was really looked up. In the Claude chat an answer with
 * a name that isn't there is sent back once to be put right; whatever is still unfound is shown with the answer.
 *
 * The assistant answers; it never changes anything in Life Is by itself. With a model at an address it holds a short
 * chat: Claude's own address in Claude's language, any other in the common /chat/completions language with tools (a
 * server that turns tools away gets the question the old way, with the facts in one message). It uses the connector's
 * own tools (connector.ts, assistantTools) for the checked parts: a look-up runs at once, and a tool that adds,
 * changes, checks off or removes only becomes a suggestion. The page shows it with Yes and No, and only Yes runs it
 * (doTool), with the same rules as an AI app: a removal goes to the trash for 30 days, and the person in charge sees a
 * line on Home. Nothing of the chat is kept on the server.
 *
 * In the chat you can also choose a photo of a price sign or a thing in a store. The photo alone goes to the model,
 * which reads what it is and its price, and the page offers to put it on your Wanted list. None of your records go
 * with the photo.
 */
import { hasAll, pageOf, readSearch as readWords, type Search } from './findRecords.ts';
import { kitchen } from './kitchen.ts';
import { calendar } from './calendar.ts';
import { checkAnswer, doubted, type Doubts, type Looked, type Source as AnswerSource } from './answerCheck.ts';
import type { Db } from './db.ts';
import type { Fetcher, Sealer } from './connections.ts';
import { assistantTools, callTool, toolKind, toolTitle, type Live, type SectionId } from './connector.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { placePaths } from './inventory.ts';
import { jottings } from './jottings.ts';
import { money } from './money.ts';
import { PAUSED_CALENDARS } from './paused.ts';
import { Problem } from './problem.ts';
import { projects } from './projects.ts';
import { occurrences, REPEAT_WORDS, REPEATING_WHERE, type Repeats } from './repeats.ts';
import { addDays, clean, dayNumber, todayOf, type Clock } from './small.ts';
import { MEDIA_TYPES as MEDIA_KINDS } from './media.ts';
import { MOST_SPINES, spineType } from './spines.ts';
import { attachTags } from './tags.ts';
import { notFromBook } from './bookImport.ts';
import { twoWeeks } from './twoWeeks.ts';
import { matchesSearch, readSearch } from './searchQuery.ts';

export const ASSISTANT_SERVICE = {
  name: 'An AI assistant',
  sends: 'Only when you ask a question: your question, and what Life Is holds in the parts you check below, go to the model at the address you give. ' +
    'With a Claude model at Claude\'s own address, the last few questions and answers of this visit go too, and Claude is sent only what it looks up in those parts. ' +
    'When you choose a photo in the chat, such as a price sign, the photo alone goes to that model, and none of your records go with it. ' +
    'Nothing is sent at any other time. The assistant changes nothing by itself: it can suggest adding, changing, checking off or removing something in the parts you check, and only your Yes does it. ' +
    'Anything removed waits in your trash for 30 days, and the person in charge sees a line on Home. ' +
    'With a model on your own computer or network, nothing leaves home.',
};
/** LM Studio on the computer running Docker. Ollama is the same address with port 11434. */
export const DEFAULT_URL = 'http://host.docker.internal:1234/v1';
export const AREAS = ['kitchen', 'things', 'projects', 'spending', 'calendar', 'media', 'jottings'] as const;
export type Area = (typeof AREAS)[number];
/** Each part the assistant may look at, as the connector names it: the chat uses the connector's own tools. */
const AREA_SECTION: Record<Area, SectionId> = { kitchen: 'kitchen', things: 'things', projects: 'projects', spending: 'money', calendar: 'calendar', media: 'lists', jottings: 'jottings' };
/** The name an AI removal is noted under for the person in charge, and the in-app assistant's name in the connector's tools. */
export const ASSISTANT_NAME = 'Life Is assistant';
/** Small models take in only so much. Past this, the longest lists are shortened, and the model is told. */
export const FACTS_LIMIT = 24_000;
/** A phone's built-in model takes in far less (Apple's on-device model reads about 4,000 tokens in all). */
export const PHONE_FACTS_LIMIT = 6_000;
/**
 * The longest answer to a question a paid model (Claude) may write, in tokens: about 5,500 words. Room for a week's
 * meal plan, where each suggested meal is a look-up of its own (1,000 ran out before any words were written, owner,
 * Dec 6, 2026). Claude is paid only for what it writes, so a short answer costs the same as before.
 */
export const ASK_LENGTH = 8_000;
/** The most messages from earlier in a visit sent with a new question to Claude: about five questions and answers. */
export const HISTORY_LIMIT = 10;
/** The most rounds of looking things up Claude may take for one question; after that it must answer. */
export const TOOL_ROUNDS = 5;
/** What one look-up may hand Claude, in characters. Longer lists are shortened, and Claude is told. */
export const TOOL_LIMIT = 12_000;
/** Room for one page of a list, leaving space for the counts around it. */
const ROOM = TOOL_LIMIT - 1_000;
/** The most changes Claude may suggest in one answer. */
const MOST_SUGGESTIONS = 12;

/**
 * The phone's own built-in model, handed in by the app. Never present on a server or in a browser.
 * `check` says whether it can answer now; `answer` gives its reply to one prompt.
 */
export type PhoneModel = {
  name: string;
  check(): Promise<{ ready: boolean; why?: string }>;
  answer(system: string, prompt: string): Promise<string>;
};
export type AssistantTools = { fetcher?: Fetcher; sealer?: Sealer; phone?: PhoneModel };
export type Source = 'address' | 'phone';

const BREAK_SYSTEM = 'Give exactly three smaller steps that make the one step you are given easy to start, in the order to do them. ' +
  'Each takes about five minutes or less and starts with a plain action word. One step on each line. No numbers, no bullets, no extra words.';
const SETTING = 'assistant';
/** What every model is told about the two kinds of answer, so each part can be labeled. */
const TWO_KINDS = [
  'Every answer is one of two kinds, or both. Start each part with a line holding only its mark:',
  '[records] for what their records say.',
  '[general] for your own knowledge, such as a cooking tip, an ingredient swap or what goes with a film.',
  'When an answer has both, keep them in separate parts.',
  'Strict rule: never say or suggest that something is in their records, or that they have, own, planned or spent anything, unless their records show it. In a [general] part, never speak of anything as theirs.',
  'If a swap brings in a common allergen, such as nuts, dairy, eggs, soy or wheat, say so. Give no health or medical advice.',
];
const SYSTEM = ['You help someone with their own household. The JSON facts you are given are their records: ' +
  'recipes, pantry, groceries, the things they own and where they are, projects, spending and calendar.',
  ...TWO_KINDS,
  'If a question is about their things and the facts don\'t hold the answer, say so plainly instead of guessing. Be brief and concrete. ' +
  'You can\'t change anything in their records; if they ask you to, say what they could do in Life Is instead. Money is in the currency the facts give.',
].join('\n');

export type AssistantStatus = {
  available: boolean;
  enabled: boolean;
  /** Where answers come from: the phone's built-in AI, or a model at an address. */
  source: Source;
  /** The phone's built-in AI, when this is the app on a phone that may have one. */
  phone: { name: string } | null;
  url: string;
  model: string;
  /** A second model just for reading photos of handwritten recipes. Empty: the main model reads them too. */
  photo_model: string;
  /** Whether a cloud AI (an address that isn't this computer or your own network) has been allowed. */
  cloud_ok: boolean;
  key_saved: boolean;
  /** Whether any setup is kept (so that, switched off, it can be forgotten). */
  saved: boolean;
  /** Whether nothing leaves home: the phone's own model, or an address on this computer or your own network. */
  local: boolean;
  areas: Area[];
  /** Where the Ask box shows: on Home only, on every page, or nowhere (it can still read handwritten recipes). 'hidden' is Hide AI: no sign of AI shows anywhere but Settings, and the setup is kept. */
  show: Show;
  /** Whether questions go to Claude as a chat (follow-ups, look-ups, suggested changes) rather than one at a time. */
  chat: boolean;
  service: typeof ASSISTANT_SERVICE;
};
/** One earlier message in the visit's chat, as the page keeps it. */
export type ChatTurn = { role: 'user' | 'assistant'; text: string };
/** A change Claude suggests. It is only shown; the page makes it when the person taps Yes. */
export type Suggestion =
  | { kind: 'grocery'; label: string; text: string }
  | { kind: 'meal'; day: string; meal: string; recipe_id: number | null; title: string; text: string }
  | { kind: 'wanted'; title: string; note: string | null; text: string }
  /** One of the connector's tools that adds, changes or removes; the page sends it back to be run when the person taps Yes. */
  | { kind: 'tool'; tool: string; args: Record<string, unknown>; text: string; removes: boolean };
/** One look-up Claude made, and exactly what it was handed back. */
export type LookedUp = { tool: string; asked: Record<string, unknown>; returned: unknown };
/** One part of an answer and where it came from: their records, or the model's general knowledge. */
export type AnswerPart = { from: 'records' | 'general'; text: string };
/** A list only part of which was looked at for an answer. Plain code counts it, so the page can say so whatever the model said. */
export type Cut = { where: string; shown: number; total: number; capped?: boolean };
export type Answer = { answer: string; parts?: AnswerPart[]; sources?: AnswerSource[]; doubts?: Doubts; cut?: Cut[]; given: Record<string, unknown>; suggestions?: Suggestion[] };
export const SHOW_PLACES = ['home', 'everywhere', 'nowhere', 'hidden'] as const;
export type Show = typeof SHOW_PLACES[number];
const isShow = (v: unknown): v is Show => (SHOW_PLACES as readonly unknown[]).includes(v);
export type AssistantInput = { source?: string; enabled?: boolean; url?: string | null; model?: string | null; photo_model?: string | null; cloud_ok?: boolean; key?: string | null; clear_key?: boolean; areas?: string[]; show?: string };
type Kept = { source: Source; enabled: boolean; url: string; model: string; photo_model: string; cloud_ok: boolean; key: string | null; areas: Area[]; show: Show };

const hostOf = (address: string) => { try { return new URL(address).hostname; } catch { return ''; } };

/** This computer, your own network, or your Tailscale network. */
export function isLocal(address: string): boolean {
  let host: string;
  try { host = new URL(address).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  if (['localhost', 'host.docker.internal'].includes(host) || /\.(local|lan|home\.arpa|ts\.net|localhost|internal)$/.test(host)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
}

/**
 * What a model is told when it is handed a photo of a recipe. It copies; it doesn't cook. Life Is keeps a
 * recipe as it was written, so the model is asked for the words on the page and nothing of its own.
 */
const COPY_OUT = 'You are shown a photo of a recipe, handwritten or printed. Copy out exactly what is written, in the same words, ' +
  'the same amounts and the same order. Do not correct, reword, translate, shorten or add anything, and do not comment. ' +
  'Put the title on the first line. Then the ingredients, one to a line. Then the steps, one to a line. ' +
  'Where a word cannot be read, write [?] in its place. If the photo is not a recipe, or nothing can be read, answer with exactly: NOTHING';
/** What a model is told when it is handed a photo of a handwritten note: copy the lines out, nothing more. */
const COPY_NOTE = 'You are shown a photo of a handwritten or printed note, such as a shopping list or a to-do list. Copy out exactly what is written, ' +
  'one item to a line, in the same words and the same order. Keep amounts such as "2 lb" with their item. Do not correct, reword, translate, shorten ' +
  'or add anything, and do not comment. Where a word cannot be read, write [?] in its place. If nothing can be read, answer with exactly: NOTHING';
/**
 * What a model is told when it is handed a photo from a store: a price sign, a shelf tag, or the thing itself. It
 * reads; it doesn't guess a price that isn't shown. The answer is a small piece of JSON Life Is checks.
 */
const READ_SIGN = 'You are shown a photo taken in a store: a price sign, a shelf tag, a box, or the thing itself. ' +
  'Say what the thing is and what the photo shows about it. Answer with only one JSON object and nothing else, like ' +
  '{"name": "Paper towels, 12 rolls", "price": "$21.99", "store": "Costco", "item_number": "1234567", "until": "Dec 24"}. ' +
  'name: what it is, short, as a shopper would write it, with its size or count if shown. ' +
  'price: the price as shown, with its sign; if a sale price and a regular price are both shown, give the sale price. ' +
  'store: the store, only if the photo shows it. item_number: the store\'s item or product number, only if shown. ' +
  'until: when a sale or rebate ends, only if shown. Leave out anything the photo does not show; never guess. ' +
  'If the photo shows no thing to buy, answer with exactly: NOTHING';
/**
 * What a model is told when it is handed a photo of a shelf. It reads the spines in the order a person reads the shelf
 * and nothing else. The answer is JSON Life Is checks; matching to the collection happens here, never by sending the
 * collection to the model.
 */
const READ_SPINES = 'You are shown a photo of a shelf, rack or stack of books, discs, tapes or games. ' +
  'List the spines in the order a person reads them. A row of standing spines goes left to right. When the spines lie flat in stacks, ' +
  'or the rack has columns, go top to bottom down the leftmost column, then top to bottom down the next column to the right, and so on. ' +
  'Leaning or tilted spines are read as normal. Anything lying across the top of the row, or flat in front of it, is not part of the row: list those last, after the whole row, each with "lying": true. ' +
  'Answer with only one JSON array and nothing else, like ' +
  '[{"title": "Maps of Nowhere", "creator": "A. Writer", "format": "Paperback", "type": "book", "column": 1}, {"title": "Apple Hill", "column": 1}, {"creator": "The Example Band", "format": "Cassette", "type": "music", "column": 2}]. ' +
  'title: the title as printed on the spine. creator: the author or artist, only if the spine shows it. ' +
  'If the spine shows only one name and it is clearly the artist or author, put it in creator and leave title out; never move a word from one to the other and never invent one. ' +
  'format: one word such as Paperback, Hardcover, DVD, Blu-ray, VHS, CD, Vinyl, Cassette, 8-track, MiniDisc or Cartridge, only if you can see it; it may be told from the case itself when that is clear (a Blu-ray case carries the Blu-ray band, a DVD case is a taller black or clear one, a cassette case is a cassette). ' +
  'type: book, film, show, music or game, only if it is clear from the photo. ' +
  'column: 1 for the first column or row group, 2 for the next, and so on, only if the shelf has more than one column. ' +
  'Skip anything you cannot read, and never guess a title or a name. If the photo shows no spines, answer with exactly: NOTHING';
/**
 * What a model is told when the page could not tell what a photo is of by reading its words on the device. One answer says
 * what it is and, for words on paper, copies them out. Life Is checks the answer; an unknown kind is treated as no answer.
 */
const READ_PHOTO = 'You are shown a photo. Decide what it is of, and answer with only one JSON object and nothing else. ' +
  'kind is one of: "receipt" (a store receipt), "recipe" (a recipe, handwritten or printed), "note" (a shopping list or a to-do list), ' +
  'or "sign" (a price sign, a shelf tag, a box, or the thing itself, in a store). ' +
  'For a receipt, a recipe or a note, add text: every word on the photo, copied exactly, one line of the photo to a line, in the same words and the same order. ' +
  'Do not correct, reword, translate, shorten or add anything, and do not comment. Where a word cannot be read, write [?] in its place. ' +
  'For a sign, add name, price, store, item_number and until, only those the photo shows, like ' +
  '{"kind": "sign", "name": "Paper towels, 12 rolls", "price": "$21.99", "store": "Costco", "item_number": "1234567", "until": "Dec 24"}; ' +
  'never guess a price that is not shown. If you cannot tell what it is, or nothing can be read, answer with exactly: NOTHING';
/** A photo no larger than this is sent as it is; the page shrinks photos well below it. */
const MAX_PICTURE_BYTES = 4_000_000;

/** Thinking some models write out before their answer (<think>…</think>) is left out of what is shown. */
const answerOnly = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

const isClaudeAddress = (url: string) => /(^|\.)anthropic\.com$/i.test(hostOf(url));
/** Claude's own address with a Claude model named: questions become a chat with look-ups. */
const claudeChat = (k: { source: Source; url: string; model: string }) => k.source === 'address' && isClaudeAddress(k.url) && /^claude-/i.test(k.model);
/** Current Claude models take an effort; older ones (4.5 and before) turn it away. */
const takesEffort = (model: string) => /^claude-(opus|sonnet|haiku|fable|mythos)-([5-9]|\d{2})/i.test(model);

const CHAT_SYSTEM = (today: string) => [
  `You help one person with their own household, using Life Is, their home organizer. Today is ${today}.`,
  'You can answer from their records, which you read with the tools, and you can give general help, such as cooking tips, ingredient swaps or what goes with a film.',
  ...TWO_KINDS,
  'For anything about their own things, look it up before you answer; do not guess. A [records] part may only say what a tool returned for this question. Earlier answers in this chat are not records: look it up again.',
  'If their records do not hold the answer, say so in one short [records] line. Never list unrelated things to fill the answer.',
  'In a [records] part, put the name of every recipe, film, food, thing, project and event in **bold**, written exactly as the tool returned it. Bold nothing else there.',
  'Keep answers short and concrete. Use a short list or **bold** only when it helps.',
  'Life Is can add a whole shelf from one photo, in order: open Collection and tap Add a whole shelf. Send them there for that. This chat cannot do it; the camera in the search window reads one price sign or item.',
  'You cannot change anything yourself. The tools that add, change, check off or remove only suggest: the person sees each one and taps Yes or No. ' +
    'Suggest a change only when the person asks for it or clearly wants it, and suggest a removal only when they asked for that thing to be removed. ' +
    'Look things up first to get their ids. Say in "say" exactly what the change does, in a short plain line. For anything you have no tool for, say where in Life Is they can do it.',
  'To use food up, call get_use_soon. To say whether they can afford something, call get_afford: give the numbers and what is not known, not advice. To plan a day, call get_day_plan. Offer a meal for an open day with add_meals.',
  'A search may be several words, and every word has to be found. For films not seen yet use watched "no"; for a time limit use max_minutes.',
  'A look-up gives the total, and says "more" when its list is cut short. Never present part of a list as all of it: give the total, then ask for the next page or say how many more there are.',
  'Money in the records is in cents; write it as dollars and cents in the currency the records give.',
].join('\n');

/** Earlier messages from the page, tidied: the last few, plain text, taking turns, starting with a question. */
export function tidyHistory(given: unknown): ChatTurn[] {
  if (!Array.isArray(given)) return [];
  let turns: ChatTurn[] = [];
  for (const one of given.slice(-100)) {
    if (!one || typeof one !== 'object') continue;
    const { role, text } = one as { role?: unknown; text?: unknown };
    const words = typeof text === 'string' ? clean(text, 4000) : null;
    if ((role !== 'user' && role !== 'assistant') || !words) continue;
    if (turns.at(-1)?.role === role) continue;
    turns.push({ role, text: words });
  }
  // A question with no answer after it (the answer failed) is left out; the new question comes next.
  if (turns.at(-1)?.role === 'user') turns.pop();
  turns = turns.slice(-HISTORY_LIMIT);
  while (turns[0]?.role === 'assistant') turns.shift();
  return turns;
}

const MARK = /^\s*(?:\*\*)?\[(records|general)\](?:\*\*)?\s*:?\s*(.*)$/i;

/**
 * The model's answer split at its marks. Anything it didn't mark is a general idea, and so is a "records" part when
 * nothing of theirs was read for the question: the records label is only ever shown when records were really read.
 */
export function labelAnswer(said: string, read: boolean, unmarked: AnswerPart['from'] = 'general'): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let from = unmarked;
  let lines: string[] = [];
  const close = () => {
    const text = lines.join('\n').trim();
    lines = [];
    if (!text) return;
    const last = parts.at(-1);
    if (last?.from === from) last.text += `\n\n${text}`; else parts.push({ from, text });
  };
  for (const line of said.split('\n')) {
    const mark = MARK.exec(line);
    if (!mark) { lines.push(line); continue; }
    close();
    from = mark[1]!.toLowerCase() === 'records' && read ? 'records' : 'general';
    if (mark[2]) lines.push(mark[2]);
  }
  close();
  return parts;
}

/** The answer as the page gets it: labeled parts, and the same words without marks. */
function labeled(said: string, read: boolean, notice = ''): { answer: string; parts: AnswerPart[] } {
  const parts = labelAnswer(said, read);
  const words = parts.map((p) => p.text).join('\n\n');
  if (!words) return { answer: notice || '(The model gave no answer.)', parts };
  if (notice) parts.at(-1)!.text += `\n\n${notice}`;
  return { answer: notice ? `${words}\n\n${notice}` : words, parts };
}

/** Whether the facts handed to a model hold any of their records, not only the date and a note. */
const hasRecords = (data: Record<string, unknown>) => Object.keys(data).some((k) => k !== 'today' && k !== 'note');

/** Look-ups that read more than one part at once. */
const ACROSS = new Set(['get_everywhere', 'get_use_soon', 'get_afford', 'get_day_plan']);

/** What each look-up, and each part of the facts, is called under an answer. */
const WHERE: Record<string, string> = {
  get_recipes: 'Recipes', get_pantry: 'Pantry', get_grocery_list: 'Grocery list', get_meal_plan: 'Meal plan', get_things: 'Things',
  get_projects: 'Projects', get_project: 'Projects', get_spending: 'Spending', get_calendar: 'Calendar', get_media: 'Media',
  find_recipes: 'Recipes', get_meals: 'Meal plan', find_things: 'Things', get_lists: 'Media', get_wishlist: 'Wishlist', get_jottings: 'Jottings', jottings: 'Jottings',
  recipes: 'Recipes', pantry: 'Pantry', grocery_list: 'Grocery list', meals_this_week: 'Meal plan', things: 'Things', projects: 'Projects',
  spending_this_month: 'Spending', calendar_next_30_days: 'Calendar', busy_times: 'Calendar', media: 'Media',
  pantry_past_date: 'Pantry', meals: 'Meal plan', events: 'Calendar', films_not_seen: 'Media',
};
const fromFacts = (data: Record<string, unknown>): Looked[] => Object.entries(data).filter(([k]) => WHERE[k]).map(([k, returned]) => ({ where: WHERE[k]!, returned }));

/**
 * A labeled answer with its sources, and anything in it that wasn't found. What is checked is the answer as the model
 * marked it, so a "records" part with nothing looked up behind it has its names checked too, not only its label changed.
 * Words with no mark are labeled a general idea, but where something was looked up their names are checked as records:
 * a model that forgets its marks is not accused of inventing what it was given.
 */
function checked(said: string, answer: { answer: string; parts: AnswerPart[] }, looked: Looked[], question: string, extra: string[] = []) {
  const { doubts, sources } = checkAnswer(labelAnswer(said, true, looked.length ? 'records' : 'general'), looked, question, extra);
  return { ...answer, ...(sources.length ? { sources } : {}), ...(doubted(doubts) ? { doubts } : {}) };
}

/** Sent back to Claude, once, when its answer names something that wasn't looked up. */
const putRight = (d: Doubts) => [
  'Life Is checked that answer before showing it.',
  ...(d.names.length ? [`These are not in anything you looked up for this question: ${d.names.join('; ')}.`] : []),
  ...(d.claim ? ['A [general] part speaks about their things, or a [records] part had nothing looked up behind it.'] : []),
  'Look them up with the tools, or leave them out. Then give your whole answer again, with the marks. Do not mention this check.',
].join(' ');

/** Shortens the longest lists (also one level down) until it fits, and says so. */
function fit(out: Record<string, unknown>, limit: number): Record<string, unknown> {
  for (let size = JSON.stringify(out).length, rounds = 0; size > limit && rounds < 60; size = JSON.stringify(out).length, rounds += 1) {
    const lists: unknown[][] = [];
    for (const value of Object.values(out)) {
      if (Array.isArray(value)) lists.push(value);
      else if (value && typeof value === 'object') for (const inner of Object.values(value)) if (Array.isArray(inner)) lists.push(inner);
    }
    const longest = lists.filter((l) => l.length > 1).sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
    if (!longest) break;
    longest.length = Math.ceil(longest.length / 2);
    out.note = 'Some lists were shortened to fit; say so if the answer might be in what was left out.';
  }
  return out;
}

/** A thing for the Wanted list, as the chat shows it: what it is, and the note that goes with it (its price). */
const wantedSuggestion = (title: string, note: string | null): Suggestion => ({ kind: 'wanted', title, note, text: `Put "${title}"${note ? ` (${note})` : ''} on your Wanted list` });

export type PhotoKind = 'receipt' | 'recipe' | 'note' | 'sign';
/**
 * The model's answer to "what is this photo of?", checked. An answer that is not one JSON object, names a kind Life Is does
 * not know, or has no words (or no name, for a sign) is no answer at all: null. The words are the model's own, to be checked
 * by the person before anything is saved.
 */
export function photoReading(said: string): { kind: PhotoKind; text: string; sign: ReturnType<typeof signReading> } | null {
  const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  if (!text || /^NOTHING\.?$/i.test(text)) return null;
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) return null;
  let got: Record<string, unknown>;
  try { got = JSON.parse(json) as Record<string, unknown>; } catch { return null; }
  if (!got || typeof got !== 'object' || Array.isArray(got) || typeof got.kind !== 'string') return null;
  const kind = got.kind.trim().toLowerCase();
  if (kind === 'sign') { const sign = signReading(json); return sign ? { kind, text: '', sign } : null; }
  if (kind !== 'receipt' && kind !== 'recipe' && kind !== 'note') return null;
  const words = typeof got.text === 'string' ? got.text.replace(/\r\n?/g, '\n').trim().slice(0, kind === 'note' ? 5_000 : 20_000) : '';
  return words ? { kind, text: words, sign: null } : null;
}

/** The model's reading of a store photo, checked: only short plain words, each left out when the model left it out. */
export function signReading(said: string): { name: string; price: string | null; store: string | null; item_number: string | null; until: string | null } | null {
  const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  if (!text || /^NOTHING\.?$/i.test(text)) return null;
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) return null;
  let got: Record<string, unknown>;
  try { got = JSON.parse(json) as Record<string, unknown>; } catch { return null; }
  if (!got || typeof got !== 'object' || Array.isArray(got)) return null;
  const word = (name: string, most: number) => (typeof got[name] === 'string' || typeof got[name] === 'number' ? clean(String(got[name]), most) : null);
  const name = word('name', 200);
  if (!name) return null;
  return { name, price: word('price', 30), store: word('store', 60), item_number: word('item_number', 40), until: word('until', 40) };
}

/** The model's reading of a shelf photo, checked: plain short words, in the order read, at most 200 spines. A spine may have only a creator. */
export type Spine = { title: string; creator: string | null; format: string | null; type: string | null; column: number | null; lying: boolean };

/** Every complete `{...}` at the top level of an array that may be cut off, so a cut-off answer still gives what was read. */
function wholeObjects(text: string): unknown[] {
  const out: unknown[] = [];
  let depth = 0; let from = -1; let inString = false; let escaped = false;
  for (let i = text.indexOf('['); i >= 0 && i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') inString = true;
    else if (ch === '{') { if (depth === 0) from = i; depth += 1; }
    else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && from >= 0) { try { out.push(JSON.parse(text.slice(from, i + 1))); } catch { /* skip one broken item */ } from = -1; }
    }
  }
  return out;
}

/** The spines in an answer, and whether the answer was cut off or had more than the most that are kept. */
export function spinesRead(said: string): { spines: Spine[]; cut: boolean } {
  const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  if (!text || /^NOTHING\.?$/i.test(text)) return { spines: [], cut: false };
  let list: unknown[] = [];
  let cut = false;
  const whole = /\[[\s\S]*\]/.exec(text)?.[0] ?? /\{[\s\S]*\}/.exec(text)?.[0];
  let got: unknown;
  try { got = whole ? JSON.parse(whole) : undefined; } catch { got = undefined; }
  if (Array.isArray(got)) list = got;
  else if (got && typeof got === 'object' && Array.isArray((got as { spines?: unknown }).spines)) list = (got as { spines: unknown[] }).spines;
  else if (text.includes('[')) { list = wholeObjects(text); cut = list.length > 0; }
  const out: Spine[] = [];
  for (const one of list) {
    const row = typeof one === 'string' ? { title: one } : one && typeof one === 'object' ? one as Record<string, unknown> : null;
    if (!row) continue;
    const word = (name: string, most: number) => (typeof row[name] === 'string' ? clean(row[name] as string, most) : null);
    const title = word('title', 200);
    const creator = word('creator', 120);
    if (!title && !creator) continue;
    if (out.length >= MOST_SPINES) { cut = true; break; }
    const column = typeof row.column === 'number' && Number.isInteger(row.column) && row.column >= 1 && row.column <= 50 ? row.column : null;
    out.push({ title: title ?? '', creator, format: word('format', 40), type: spineType(word('type', 20)), column, lying: row.lying === true });
  }
  return { spines: out, cut };
}
export const spinesReading = (said: string): Spine[] => spinesRead(said).spines;

const dayWords = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** What a model is told when it is asked to write 14 dinners. It plans meals; it gives no health or nutrition advice. */
const PLAN_SYSTEM = 'You plan dinners for one household, one dinner for each day you are given. Prefer their saved recipes, written exactly as named. ' +
  'Prefer food that needs using soon, and the food they have. Where no saved recipe fits, give a short plain dinner name. Do not repeat the same dinner on back to back days. ' +
  'The days run in shopping weeks of 7, starting with the first day given. Recipes in fresh_recipes use food that spoils within a week: put them in the first 4 days of a shopping week when you can. ' +
  'Give no health or nutrition advice. Answer with only one JSON object and nothing else, like ' +
  '{"dinners": [{"day": "2046-03-06", "dinner": "Chicken and rice"}]}, with one entry for each day given, using the days exactly as given.';
export type DinnerDraft = { day: string; title: string; recipe_id: number | null };
/** The model's dinners, checked: only the days asked for, once each, in plain short words. A saved recipe is matched by its name. */
export function dinnerDraft(said: string, days: string[], recipes: { id: number; title: string }[]): DinnerDraft[] {
  const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  const json = /[\[{][\s\S]*[\]}]/.exec(text)?.[0];
  if (!json) return [];
  let got: unknown;
  try { got = JSON.parse(json); } catch { return []; }
  const list = Array.isArray(got) ? got : (got as { dinners?: unknown } | null)?.dinners;
  if (!Array.isArray(list)) return [];
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const byName = new Map(recipes.map((r) => [plain(r.title), r]));
  const open = new Set(days);
  const out = new Map<string, DinnerDraft>();
  for (const one of list) {
    if (!one || typeof one !== 'object') continue;
    const { day, dinner } = one as { day?: unknown; dinner?: unknown };
    const title = typeof dinner === 'string' ? clean(dinner.replace(/[*_`]/g, ''), 100) : null;
    if (typeof day !== 'string' || !open.has(day) || out.has(day) || !title) continue;
    const saved = byName.get(plain(title));
    out.set(day, { day, title: saved ? saved.title : title, recipe_id: saved ? saved.id : null });
  }
  return [...out.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

export function assistant(db: Db, owner: number, clock: Clock = () => new Date(), tools?: AssistantTools) {
  async function kept(): Promise<Kept> {
    const row = await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, SETTING]);
    let saved: Partial<Kept> = {};
    try { saved = row?.value ? JSON.parse(row.value) as Partial<Kept> : {}; } catch { /* start again */ }
    return {
      // The phone's model only where there is one: a backup brought to a server falls back to an address.
      source: saved.source === 'phone' && tools?.phone ? 'phone' : 'address',
      enabled: saved.enabled === true, url: typeof saved.url === 'string' ? saved.url : DEFAULT_URL, model: typeof saved.model === 'string' ? saved.model : '',
      photo_model: typeof saved.photo_model === 'string' ? saved.photo_model : '',
      cloud_ok: saved.cloud_ok === true, key: typeof saved.key === 'string' ? saved.key : null,
      areas: Array.isArray(saved.areas) ? saved.areas.filter((a): a is Area => (AREAS as readonly string[]).includes(a)) : ['kitchen'],
      show: isShow(saved.show) ? saved.show : 'home',
    };
  }
  const keep = (k: Kept) => db.run(
    'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [owner, SETTING, JSON.stringify(k)]);
  const shown = (k: Kept): AssistantStatus => ({
    available: Boolean(tools?.fetcher || tools?.phone), enabled: k.enabled, source: k.source, phone: tools?.phone ? { name: tools.phone.name } : null,
    url: k.url, model: k.model, photo_model: k.photo_model, cloud_ok: k.cloud_ok, key_saved: k.key !== null, saved: true, local: k.source === 'phone' || isLocal(k.url), areas: k.areas, show: k.show, chat: k.source === 'address', service: ASSISTANT_SERVICE,
  });
  const need = () => {
    if (!tools?.fetcher) throw new Problem(400, "This copy of Life Is isn't set up to reach outside services");
    return tools.fetcher;
  };
  const sealer = () => {
    if (!tools?.sealer) throw new Problem(400, "A key can't be kept safely here yet. Use a model that needs no key, such as one on your own network.");
    return tools.sealer;
  };
  /**
   * How steady the answer should be. Claude's own address (api.anthropic.com, which speaks this same language)
   * turns away a temperature below 1 on its current models and wants a length, so a Claude model gets a length
   * instead. Every other model gets the temperature, as before.
   */
  const tuned = (k: Kept, temperature: number, length: number) =>
    /^claude-/i.test(k.model) ? { max_tokens: length } : { temperature };

  /** `claude`: Claude's own Messages language, which takes the key as x-api-key and wants its version named. */
  async function call(k: Kept, path: string, send?: string, claude = false) {
    // Claude's own address has no default model: it needs one named.
    if (send && !k.model && isClaudeAddress(k.url)) throw new Problem(400, 'Type a model name in Settings, such as claude-haiku-5-5.');
    const key = k.key ? sealer().unseal(k.key) : null;
    const keyed: Record<string, string> = !key ? {} : claude ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { Authorization: `Bearer ${key}` };
    const headers: Record<string, string> = { Accept: 'application/json', ...(send ? { 'Content-Type': 'application/json' } : {}), ...keyed };
    let answer;
    try {
      answer = await need()(k.url + path, headers, send ? { method: 'POST', body: send } : undefined);
    } catch {
      throw new Problem(400, `Couldn't reach ${k.url}. Is the model running? If it's on the server that runs Life Is in Docker, use host.docker.internal instead of localhost.`);
    }
    if (answer.status === 401 || answer.status === 403) throw new Problem(400, "The model's server didn't accept the key");
    if (answer.status >= 400) {
      // The server's own reason (a model name it doesn't know, no credit left) says what to fix; it is shown as sent, short.
      let reason = '';
      try {
        const got = await answer.json() as { error?: { message?: unknown } | string; message?: unknown };
        const said = typeof got.error === 'string' ? got.error : got.error?.message ?? got.message;
        if (typeof said === 'string') reason = said.replace(/sk-[A-Za-z0-9_-]{8,}/g, '[key]').replace(/\s+/g, ' ').trim().slice(0, 200);
      } catch { /* no reason given */ }
      throw new Problem(400, reason ? `The AI's server said: ${reason}` : "The AI's server couldn't answer just now. Try again in a moment.");
    }
    try { return await answer.json() as Record<string, unknown>; } catch { throw new Problem(400, "The model's server sent something that isn't an answer"); }
  }

  // ---------- what the assistant may read: each piece only what this person may see ----------
  // The kitchen and the calendar are the household's: what any adult added, except another's just-me events.
  // Things, projects, spending and media are the person's own (and spending categories shared with them).

  async function recipeList(reach: number[]) {
    const recipes = (await attachTags(db, owner, 'recipe', await db.all<{ id: number; title: string; minutes: number | null }>(
      `SELECT id, title, CASE WHEN prep_minutes IS NULL AND cook_minutes IS NULL THEN NULL ELSE COALESCE(prep_minutes, 0) + COALESCE(cook_minutes, 0) END AS minutes
       FROM recipes WHERE ${within('owner_id', reach)} AND ${notFromBook()} ORDER BY title`)))
      .map((r) => ({ id: r.id, title: r.title, minutes: r.minutes, tags: r.tag_list.map((t) => t.name).join(',') }));
    const lines = await db.all<{ recipe_id: number; text: string }>(
      `SELECT l.recipe_id, l.text FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE ${within('r.owner_id', reach)} AND ${notFromBook('r')} AND l.part = 'ingredients' AND l.is_heading = 0 ORDER BY l.recipe_id, l.sort_order`);
    return recipes.map((r) => ({ ...r, ingredients: lines.filter((l) => l.recipe_id === r.id).map((l) => l.text).slice(0, 40) }));
  }
  const pantryList = async (reach: number[]) => (await db.all<{ name: string; quantity: number | null; unit: string | null; expires_on: string | null }>(
    `SELECT i.name, p.quantity, p.unit, p.expires_on FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE ${within('p.owner_id', reach)} ORDER BY i.name`))
    .map((p) => ({ name: p.name, ...(p.quantity !== null ? { amount: [p.quantity, p.unit].filter((x) => x !== null).join(' ') } : {}), ...(p.expires_on ? { use_by: p.expires_on } : {}) }));
  const groceryList = async (reach: number[]) => (await db.all<{ label: string; quantity: number | null; unit: string | null }>(
    `SELECT label, quantity, unit FROM grocery WHERE ${within('owner_id', reach)} AND done = 0 ORDER BY id`)).map((g) => [g.quantity, g.unit, g.label].filter((x) => x !== null).join(' '));
  const mealList = (reach: number[], from: string, until: string) => db.all<{ day: string; meal: string; what: string }>(
    `SELECT m.day, m.meal, COALESCE(r.title, m.title, 'A meal') AS what FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id AND ${notFromBook('r')}
     WHERE ${within('m.owner_id', reach)} AND m.day BETWEEN ? AND ? ORDER BY m.day, m.meal`, [from, until]);
  async function thingList() {
    const places = placePaths(await db.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner]));
    return (await db.all<{ name: string; kind: string; quantity: number | null; unit: string | null; place_id: number | null }>(
      'SELECT i.name, k.name AS kind, i.quantity, i.unit, i.place_id FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL ORDER BY k.name, i.name', [owner]))
      .map((t) => ({ name: t.name, kind: t.kind, ...(t.quantity !== null ? { amount: [t.quantity, t.unit].filter((x) => x !== null).join(' ') } : {}), ...(t.place_id !== null && places.has(t.place_id) ? { where: places.get(t.place_id) } : {}) }));
  }
  async function projectList() {
    const making = projects(db, owner, clock);
    const open = (await making.listProjects()).filter((p) => !['done', 'dropped'].includes(p.status));
    return Promise.all(open.map(async (p) => {
      const whole = await making.getProject(p.id);
      return {
        name: p.name, status: p.status, ...(p.activity ? { activity: p.activity } : {}), ...(p.due_on ? { wanted_by: p.due_on } : {}),
        uses: whole.lines.map((l) => ({ what: l.label, ...(l.amount ? { amount: l.amount } : {}), ...(l.short ? { short_by: l.short_text } : {}), ...(l.used_on ? { used: true } : {}) })),
        ...(whole.costs.length ? { budget: { planned_cents: whole.budget.planned, spent_cents: whole.budget.spent, left_cents: whole.budget.left } } : {}),
      };
    }));
  }
  async function spendingNow() {
    const month = await money(db, owner, clock).month();
    return {
      month: month.month, currency: month.currency, amounts_are: 'cents',
      categories: month.categories.map((c) => ({ name: c.name, planned: c.monthly_cents, spent: c.spent, left: c.left })),
      in_no_category: month.uncategorised, paid_on_projects: month.projects.spent, total: month.total,
      spent_on: month.entries.map((e) => ({ day: e.day, what: e.label, cents: e.cents, ...(e.category ? { category: e.category } : {}) })),
    };
  }
  /** Events from `from` to `until`: those still going on then, and each time a yearly date comes round. */
  async function eventList(reach: number[], from: string, until: string): Promise<{ day: string; end_day: string | null; time: string | null; title: string; every_year?: boolean; repeats?: string }[]> {
    const once = await db.all<{ day: string; end_day: string | null; time: string | null; title: string }>(
      `SELECT day, end_day, time, title FROM events WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND yearly = 0 AND repeats IS NULL AND day <= ? AND COALESCE(end_day, day) >= ?`, [until, from]);
    // Each time one comes round every week, two weeks or month.
    const round = (await db.all<{ day: string; time: string | null; title: string; repeats: Repeats; repeat_until: string | null }>(
      `SELECT day, time, title, repeats, repeat_until FROM events WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND yearly = 0 AND ${REPEATING_WHERE}`, [until, from]))
      .flatMap((e) => occurrences(e.day, e.repeats, e.repeat_until, from, until).map((day) => ({ day, end_day: null, time: e.time, title: e.title, repeats: REPEAT_WORDS[e.repeats] })));
    const yearly = (await calendar(db, owner, clock).yearly(from, dayNumber(until) - dayNumber(from) + 1))
      .map((y) => ({ day: y.day, end_day: null, time: y.time, title: y.title, every_year: true }));
    return [...once, ...round, ...yearly].sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '').localeCompare(b.time ?? ''));
  }
  // Other calendars: when, and nothing about what.
  const busyList = async (from: string, until: string) => (await db.all<{ day: string; time: string | null; end_time: string | null }>(
    `SELECT e.day, e.time, e.end_time FROM followed_events e JOIN followed_calendars f ON f.id = e.calendar_id
     WHERE f.owner_id = ? AND e.day BETWEEN ? AND ? AND NOT ${PAUSED_CALENDARS} ORDER BY e.day, e.time`, [owner, from, until, owner])).map((b) => ({ ...b, what: 'busy' }));
  /** The person's own films, shows, music, books and games: owned, wanted or only on a list, with when last enjoyed. */
  async function mediaList() {
    const rows = await db.all<{ id: number; type: string; title: string; creator: string | null; year: number | null; genres: string | null; minutes: number | null; stars: number | null; wanted: number; listed_only: number; last_day: string | null; times: number }>(
      `SELECT m.id, m.type, m.title, m.creator, m.year, m.genres, m.minutes, m.stars, m.wanted, m.listed_only,
         (SELECT MAX(l.day) FROM media_log l WHERE l.media_id = m.id) AS last_day, (SELECT COUNT(*) FROM media_log l WHERE l.media_id = m.id) AS times
       FROM media m WHERE m.owner_id = ? ORDER BY m.title COLLATE NOCASE`, [owner]);
    const onLists = await db.all<{ media_id: number; name: string }>(
      'SELECT i.media_id, l.name FROM media_list_items i JOIN media_lists l ON l.id = i.list_id WHERE l.owner_id = ? ORDER BY l.sort_order, i.sort_order', [owner]);
    return rows.map((m) => {
      const lists = onLists.filter((x) => x.media_id === m.id).map((x) => x.name);
      return {
        type: m.type, title: m.title, ...(m.creator ? { by: m.creator } : {}), ...(m.year ? { year: m.year } : {}), ...(m.genres ? { genres: m.genres } : {}),
        ...(m.minutes ? { minutes: m.minutes } : {}), ...(m.stars ? { stars: m.stars } : {}), own: m.listed_only === 0 && m.wanted === 0, ...(m.wanted ? { wanted: true } : {}),
        ...(lists.length ? { lists } : {}), ...(m.times ? { enjoyed_times: m.times, last_on: m.last_day } : {}),
      };
    });
  }

  /** What the model is given: the ticked parts of Life Is, as plain facts. */
  async function facts(areas: Area[], limit = FACTS_LIMIT, cuts: Cut[] = []): Promise<Record<string, unknown>> {
    const today = todayOf(clock);
    const out: Record<string, unknown> = { today };
    const reach = await reachOf(db, owner);
    if (areas.includes('kitchen')) {
      out.recipes = (await recipeList(reach)).map((r) => ({ title: r.title, ...(r.tags ? { tags: r.tags } : {}), ingredients: r.ingredients }));
      out.pantry = await pantryList(reach);
      out.grocery_list = await groceryList(reach);
      out.meals_this_week = await mealList(reach, today, addDays(today, 7));
    }
    if (areas.includes('things')) out.things = await thingList();
    if (areas.includes('projects')) out.projects = await projectList();
    if (areas.includes('spending')) out.spending_this_month = await spendingNow();
    if (areas.includes('calendar')) {
      const until = addDays(today, 30);
      out.calendar_next_30_days = await eventList(reach, today, until);
      out.busy_times = await busyList(today, until);
    }
    if (areas.includes('media')) out.media = await mediaList();
    if (areas.includes('jottings')) out.jottings = (await jottings(db, owner, clock).list()).filter((j) => !j.done).map((j) => ({ day: j.day, jotting: j.text }));
    // Small models take in only so much: the longest lists are shortened until it fits, and the model is told.
    const lists = ['recipes', 'things', 'spent_on', 'calendar_next_30_days', 'pantry', 'media', 'jottings', 'projects'];
    const held = (name: string) => (name === 'spent_on' ? (out.spending_this_month as { spent_on?: unknown[] } | undefined)?.spent_on : out[name]) as unknown[] | undefined;
    const totals = new Map(lists.map((name) => [name, held(name)?.length ?? 0]));
    for (let size = JSON.stringify(out).length, rounds = 0; size > limit && rounds < 60; size = JSON.stringify(out).length, rounds += 1) {
      const holders = lists.map((name) => [name, held(name)] as const)
        .filter((h): h is readonly [string, unknown[]] => Array.isArray(h[1]) && h[1].length > 1)
        .sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length);
      const longest = holders[0];
      if (!longest) break;
      longest[1].length = Math.ceil(longest[1].length / 2);
      out.note = 'Some lists were shortened to fit; say so if the answer might be in what was left out.';
    }
    for (const [name, total] of totals) {
      const shown = held(name)?.length ?? 0;
      if (shown < total) cuts.push({ where: WHERE[name === 'spent_on' ? 'spending_this_month' : name]!, shown, total });
    }
    if (cuts.length) out.note = `Some lists were shortened to fit: ${cuts.map((c) => `${c.where} ${c.shown} of ${c.total}`).join(', ')}. Say so if the answer might be in what was left out.`;
    return out;
  }

  // ---------- the chat with Claude: one tool for each checked part, and two that only suggest ----------

  /** `area`: the part that must be checked for the tool to be offered. null: it reads nothing, so it is always offered. */
  type Tool = {
    name: string; area: Area | Area[] | null; description: string; input_schema: Record<string, unknown>;
    run(input: Record<string, unknown>, reach: number[], suggestions: Suggestion[]): Promise<unknown>;
  };
  const text = (input: Record<string, unknown>, name: string, most = 200) => (typeof input[name] === 'string' ? clean(input[name] as string, most) : null) ?? '';
  const searchWord = { type: 'string', description: 'One or more words, all of which must be found. Leave out to get everything. AND, OR and NOT (in capitals), +word, -word to leave one out, and "quotes" for words that go together all work.' };
  const startAt = { type: 'integer', description: 'How many to skip, to see the next page of a list that was cut short.' };
  /** The input of a look-up that gives a list: a search, where to start, and whatever else it takes. */
  const listed = (more: Record<string, unknown> = {}) => ({ type: 'object', properties: { ...more, search: searchWord, start: startAt } });
  const dayRange = (input: Record<string, unknown>, most: number, usual: number) => {
    const today = todayOf(clock);
    let from = text(input, 'from', 10) || today;
    try { dayNumber(from); } catch { from = today; }
    const days = typeof input.days === 'number' && Number.isFinite(input.days) ? Math.max(1, Math.min(most, Math.round(input.days))) : usual;
    return [from, addDays(from, days - 1)] as const;
  };
  const span = (most: number) => ({
    from: { type: 'string', description: 'First day, written like 2046-03-05. Leave out for today.' },
    days: { type: 'integer', description: `How many days, 1 to ${most}.` },
  });

  // ---------- finding: several words, a time limit, and one search across the checked parts ----------

  /** This month's spending as an AI app reads it: spending made for a gift stays out. */
  async function spentThisMonth(): Promise<{ spent_on: { what: string; category?: string }[] } & Record<string, unknown>> {
    const k = await kept();
    return JSON.parse(await callTool(db, clock, inApp(k), 'get_spending', {})) as { spent_on: { what: string; category?: string }[] } & Record<string, unknown>;
  }

  /** What was asked for: the words (every one found), a time limit, and the fuller kind of search (AND, OR, NOT, quotes) when it was used. */
  type Asked = Search & { rich?: ReturnType<typeof readSearch> };
  const asking = (input: Record<string, unknown>): Asked => {
    const raw = text(input, 'search', 100);
    const asked = readWords(raw);
    const fuller = readSearch(raw);
    const limit = typeof input.max_minutes === 'number' && input.max_minutes > 0 ? Math.round(input.max_minutes) : null;
    return { words: asked.words, maxMinutes: limit ?? asked.maxMinutes, ...(raw && !fuller.plain ? { rich: fuller } : {}) };
  };
  const searching = (asked: Asked) => Boolean(asked.rich) || asked.words.length > 0;
  const only = <T,>(all: T[], asked: Asked, about: (one: T) => (string | null | undefined)[]) => (!searching(asked) ? all
    : all.filter((one) => (asked.rich ? matchesSearch(asked.rich, ...about(one)) : hasAll(asked.words, ...about(one)))));
  /** Under a time limit, only what is known to fit; how many matched but have no time set is said too. */
  const inTime = <T extends { minutes?: number | null }>(all: T[], max: number | null) => (max === null ? { items: all, untimed: 0 }
    : { items: all.filter((x) => typeof x.minutes === 'number' && x.minutes <= max), untimed: all.filter((x) => typeof x.minutes !== 'number').length });
  const recipeMatches = (all: Awaited<ReturnType<typeof recipeList>>, asked: Asked) => inTime(only(all, asked, (r) => [r.title, r.tags, ...r.ingredients]), asked.maxMinutes);
  const DONE: Record<string, string> = { film: 'watched seen', show: 'watched seen', book: 'read', music: 'listened heard', game: 'played' };
  const NOT_DONE: Record<string, string> = { film: 'unwatched unseen', show: 'unwatched unseen', book: 'unread', music: 'unheard', game: 'unplayed' };
  const mediaMatches = (all: Awaited<ReturnType<typeof mediaList>>, asked: Asked) => inTime(only(all, asked, (m) => [m.title, m.by, m.genres, ...(m.lists ?? []), m.type,
    (m.enjoyed_times ? DONE : NOT_DONE)[m.type], m.own ? 'owned' : '', m.wanted ? 'wanted' : '']), asked.maxMinutes);
  const projectWords = (p: Awaited<ReturnType<typeof projectList>>[number]) => [p.name, p.activity, ...p.uses.map((u) => u.what)];

  /** The first few matches from each part the person checked, with each total. Nothing from a part left unchecked. */
  async function everywhere(asked: Search, reach: number[], areas: Area[]) {
    const out: Record<string, unknown> = {};
    const add = (name: string, all: unknown[]) => { if (all.length) { const { items, total, more } = pageOf(all, 0, 2000, 10); out[name] = { items, total, ...(more ? { more: `${total - items.length} more: search that part to see them.` } : {}) }; } };
    const today = todayOf(clock);
    if (areas.includes('kitchen')) {
      add('recipes', recipeMatches(await recipeList(reach), asked).items.map((r) => ({ title: r.title, ...(r.minutes !== null ? { minutes: r.minutes } : {}) })));
      add('pantry', only(await pantryList(reach), asked, (p) => [p.name]));
      add('grocery_list', only(await groceryList(reach), asked, (g) => [g]));
      add('meals_this_week', only(await mealList(reach, addDays(today, -30), addDays(today, 365)), asked, (m) => [m.what, m.meal]));
    }
    if (areas.includes('things')) add('things', only(await thingList(), asked, (t) => [t.name, t.kind, t.where]));
    if (areas.includes('projects')) add('projects', only(await projectList(), asked, projectWords).map((p) => ({ name: p.name, status: p.status, ...(p.wanted_by ? { wanted_by: p.wanted_by } : {}) })));
    if (areas.includes('spending')) add('spending_this_month', only((await spentThisMonth()).spent_on, asked, (e) => [e.what, e.category]));
    if (areas.includes('jottings')) add('jottings', only((await jottings(db, owner, clock).list()).filter((j) => !j.done).map((j) => ({ day: j.day, jotting: j.text })), asked, (j) => [j.jotting]));
    if (areas.includes('calendar')) {
      // Coming up and the last month, and every yearly one whenever it was first entered.
      const events = await db.all<{ day: string; time: string | null; title: string; yearly: number; repeats: Repeats | null }>(
        `SELECT day, time, title, yearly, repeats FROM events WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND (day >= ? OR yearly = 1 OR repeats IS NOT NULL) ORDER BY day, time`, [addDays(today, -30)]);
      add('calendar_next_30_days', only(events, asked, (e) => [e.title]).map((e) => ({ day: e.day, title: e.title, ...(e.time ? { time: e.time } : {}), ...(e.yearly ? { every_year: true } : {}), ...(e.repeats ? { repeats: REPEAT_WORDS[e.repeats] } : {}) })));
    }
    if (areas.includes('media')) add('media', mediaMatches(await mediaList(), asked).items);
    return Object.keys(out).length ? out : { found: 'Nothing matched in the parts they let you read.' };
  }

  const TOOLS: Tool[] = [
    { name: 'get_media', area: 'media', description: 'Their films, shows, music, books and games: what they own, want or keep on a list (such as To watch), with stars and when last enjoyed. A search finds every word in the title, maker, genres or list names.',
      input_schema: listed({ type: { type: 'string', enum: [...MEDIA_KINDS] }, watched: { type: 'string', enum: ['yes', 'no'], description: 'Seen, read or played already, or not yet.' },
        own: { type: 'boolean', description: 'Only what they own.' }, max_minutes: { type: 'integer', description: 'Only what is this many minutes long or less.' } }),
      async run(input) {
        const kind = text(input, 'type', 10);
        const seen = text(input, 'watched', 3);
        const found = mediaMatches((await mediaList()).filter((m) => (!kind || m.type === kind) && (!seen || (seen === 'yes') === Boolean(m.enjoyed_times)) && (input.own !== true || m.own)), asking(input));
        const { items, ...page } = pageOf(found.items, input.start, ROOM);
        return { media: items, ...page, ...(found.untimed ? { with_no_time_set: found.untimed } : {}) };
      } },
    { name: 'get_everywhere', area: null, description: 'One search across every part of their records they let you read. Use it first for a question that could touch more than one part, such as getting ready for a birthday. Gives the first few from each part, with each total.',
      input_schema: { type: 'object', properties: { search: { type: 'string', description: 'The word or words to find.' } }, required: ['search'] },
      async run(input, reach) {
        const asked = asking(input);
        if (!searching(asked)) throw new Problem(400, 'Say what to look for.');
        return everywhere(asked, reach, (await kept()).areas);
      } },
    // ---------- one look-up that follows from one part of Life Is to the next ----------
    { name: 'get_use_soon', area: 'kitchen', description: 'For using food up: what is about to go bad, which of their recipes use it, and which dinners in the next week are still open. One call; no need to read the pantry, recipes and meal plan apart.',
      input_schema: { type: 'object', properties: { days: { type: 'integer', description: 'How soon counts, 0 to 30 days. Usually 5.' } } },
      async run(input, reach) {
        const days = typeof input.days === 'number' && Number.isFinite(input.days) ? Math.max(0, Math.min(30, Math.round(input.days))) : 5;
        const today = todayOf(clock);
        const found = await kitchen(db, owner, clock).useItUp(days, 200);
        // Only recipes the assistant may name: not those copied from a book.
        const mine = new Set((await recipeList(reach)).map((r) => r.id));
        const meals = await mealList(reach, today, addDays(today, 6));
        const taken = new Set(meals.filter((m) => m.meal === 'dinner').map((m) => m.day));
        const past = (await pantryList(reach)).filter((p) => p.use_by && p.use_by < today);
        return {
          pantry: found.soon, ...(past.length ? { pantry_past_date: past.slice(0, 20) } : {}),
          recipes: found.suggestions.filter((s) => mine.has(s.recipe_id)).slice(0, 8).map((s) => ({ title: s.title, uses: s.uses, other_ingredients_in_pantry: `${s.have_others} of ${s.other_total}` })),
          meals, open_dinners: Array.from({ length: 7 }, (_, n) => addDays(today, n)).filter((d) => !taken.has(d)),
          ...(found.soon.length ? {} : { found: `Nothing with a use-by date in the next ${days} days.` }),
        };
      } },
    { name: 'get_afford', area: ['projects', 'spending'], description: "For whether they can afford something: what their open projects are short of and their budgets, beside this month's planned, spent and left. Amounts are in cents.",
      input_schema: { type: 'object', properties: { search: { type: 'string', description: 'A project, or what it is about. Leave out for every open project.' } } },
      async run(input) {
        const areas = (await kept()).areas;
        const out: Record<string, unknown> = {};
        if (areas.includes('projects')) {
          const { items, total, more } = pageOf(only(await projectList(), asking(input), projectWords).map((p) => ({
            name: p.name, status: p.status, ...(p.wanted_by ? { wanted_by: p.wanted_by } : {}), still_short: p.uses.filter((u) => u.short_by && !u.used).map((u) => ({ what: u.what, short_by: u.short_by })), ...(p.budget ? { budget: p.budget } : {}),
          })), 0, ROOM - 3_000, 20);
          out.projects = { items, total, ...(more ? { more } : {}) };
        } else out.projects_not_shared = 'They have not let you read their projects.';
        if (areas.includes('spending')) {
          const { spent_on: _each, ...month } = await spentThisMonth();
          out.spending_this_month = month;
        } else out.spending_not_shared = 'They have not let you read their spending.';
        out.about_prices = 'What something short costs is known only where a budget says so. Do not guess a price.';
        return out;
      } },
    { name: 'get_day_plan', area: ['calendar', 'kitchen', 'media'], description: 'For planning one day: what is on their calendar (yearly dates too) and when they are busy, the meals planned, and films they own and have not seen yet.',
      input_schema: { type: 'object', properties: {
        day: { type: 'string', description: 'The day, written like 2046-03-05. Leave out for today.' },
        search: { type: 'string', description: 'Words the films have to have, such as "family".' },
        max_minutes: { type: 'integer', description: 'Only films this long or shorter.' },
      } },
      async run(input, reach) {
        const areas = (await kept()).areas;
        const [day] = dayRange({ from: input.day }, 1, 1);
        const out: Record<string, unknown> = { day };
        const closed: string[] = [];
        if (areas.includes('calendar')) {
          out.events = await eventList(reach, day, day);
          out.busy_times = await busyList(day, day);
        } else closed.push('calendar');
        if (areas.includes('kitchen')) {
          const meals = await mealList(reach, day, day);
          out.meals = meals;
          out.no_meal_yet_for = ['breakfast', 'lunch', 'dinner'].filter((m) => !meals.some((x) => x.meal === m));
        } else closed.push('meal plan');
        if (areas.includes('media')) {
          const films = mediaMatches((await mediaList()).filter((m) => m.type === 'film' && m.own && !m.enjoyed_times), asking(input));
          const { items, total, more } = pageOf(films.items, 0, 4_000, 15);
          out.films_not_seen = { items, total, ...(more ? { more: `${total - items.length} more: use get_media with watched "no".` } : {}) };
          if (films.untimed) out.films_with_no_time_set = films.untimed;
        } else closed.push('films');
        if (closed.length) out.not_shared = `They have not let you read their ${closed.join(' or ')}.`;
        return out;
      } },
    // Reads nothing of their records, so it is offered whatever parts are checked: a wish while shopping needs no look-up.
    { name: 'suggest_wanted', area: null,
      input_schema: { type: 'object', properties: {
        item: { type: 'string', description: 'What it is, short, as they would write it, such as "Paper towels, 12 rolls".' },
        note: { type: 'string', description: 'Optional: its price, store, item number or sale end, as they said it, such as "$21.99 at Costco".' },
      }, required: ['item'] },
      description: 'Suggest putting one thing they want to buy or get on their Wanted list (their wish list). This changes nothing: they see the suggestion and tap Yes or No.',
      async run(input, _reach, suggestions) {
        const title = text(input, 'item', 200);
        if (!title) throw new Problem(400, 'Say what it is.');
        if (suggestions.some((s) => s.kind === 'wanted' && s.title === title)) return { shown: 'Already shown.' };
        if (suggestions.length >= MOST_SUGGESTIONS) throw new Problem(400, 'That is enough suggestions for one answer.');
        suggestions.push(wantedSuggestion(title, text(input, 'note', 300) || null));
        return { shown: 'The suggestion is shown with Yes and No. Nothing is added unless they tap Yes.' };
      } },
  ];

  /** The in-app assistant as the connector sees it: the person's own parts, and every tick on, since each change waits for their Yes. */
  const inApp = (k: Kept): Live => ({ id: 0, owner, name: ASSISTANT_NAME, sections: k.areas.map((a) => AREA_SECTION[a]), may_add: true, may_edit: true, may_remove: true });
  const SAY = { type: 'string', description: 'One short plain line the person sees with Yes and No, saying exactly what this does, such as "Move the dentist to Tuesday at 3 PM".' };

  /** Every tool the chat may use: the connector's own for the checked parts, then the two of its own. */
  function chatTools(k: Kept): Tool[] {
    const live = inApp(k);
    const shared: Tool[] = assistantTools(live.sections).map((info) => {
      const kind = toolKind(info.name);
      if (kind === 'read') {
        // A long list comes a page at a time, with its total, so part of a list is never taken for all of it.
        const schema = info.inputSchema as { properties?: Record<string, unknown> };
        return { name: info.name, area: null, description: `${info.description} A long list comes a page at a time, with its total: give start to see the next page.`,
          input_schema: { ...schema, properties: { ...(schema.properties ?? {}), start: { type: 'integer', description: 'How many to skip, to see the next page of a list that was cut short.' } } },
          async run(input) {
            const { start, ...args } = input;
            const said = await callTool(db, clock, live, info.name, args);
            let data: unknown;
            try { data = JSON.parse(said) as unknown; } catch { return said; }
            return data && typeof data === 'object' && !Array.isArray(data) ? paged(data as Record<string, unknown>, start, info.name) : data;
          } };
      }
      // A tool that adds, changes or removes only becomes a suggestion; the person's Yes runs it (doTool).
      const schema = info.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      return {
        name: info.name, area: null,
        description: `${info.description} In Life Is this only suggests: the person sees it and taps Yes or No.`,
        input_schema: { ...schema, properties: { ...(schema.properties ?? {}), say: SAY }, required: [...(schema.required ?? []), 'say'] },
        async run(input, _reach, suggestions) {
          const { say, ...args } = input;
          if (suggestions.some((s) => s.kind === 'tool' && s.tool === info.name && JSON.stringify(s.args) === JSON.stringify(args))) return { shown: 'Already shown.' };
          if (suggestions.length >= MOST_SUGGESTIONS) throw new Problem(400, 'That is enough suggestions for one answer.');
          const title = toolTitle(info.name) ?? info.name;
          const line = typeof say === 'string' ? clean(say, 200) : null;
          suggestions.push({ kind: 'tool', tool: info.name, args, text: line ? `${title}: ${line}` : title, removes: kind === 'remove' });
          return { shown: 'The suggestion is shown with Yes and No. Nothing changes unless they tap Yes.' };
        },
      };
    });
    // A look-up across several parts is offered when any one of them is checked; it reads only the checked ones.
    return [...shared, ...TOOLS.filter((t) => (t.area === null ? k.areas.length > 0 || t.name !== 'get_everywhere' : [t.area].flat().some((a) => k.areas.includes(a))))];
  }

  /** How many of a list each connector look-up gives at most (core/src/connector.ts cuts them there). */
  const CONNECTOR_CAPS: Record<string, { key: string; most: number; nested?: string }> = {
    find_recipes: { key: 'recipes', most: 60 }, get_projects: { key: 'projects', most: 40 }, get_lists: { key: 'lists', most: 40 },
    get_wishlist: { key: 'wishlists', most: 100, nested: 'wishes' }, get_jottings: { key: 'jottings', most: 300 },
  };
  /** What `paged` worked out for an answer, so what is left after it is shortened to fit can still be counted. */
  const paging = new WeakMap<object, { key: string; from: number; total: number }>();
  /** The main list of an answer, one page of it, with its total and where the next page starts. */
  function paged(data: Record<string, unknown>, start: unknown, tool = ''): Record<string, unknown> {
    const lists = Object.entries(data).filter((e): e is [string, unknown[]] => Array.isArray(e[1]) && e[1].length > 0).sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length);
    const main = lists[0];
    if (!main) return data;
    const { items, total, first, last, more } = pageOf(main[1], start, ROOM);
    // The connector's own tools stop at a fixed number. A list that is exactly that long may well have more behind it.
    const cap = CONNECTOR_CAPS[tool];
    const capped = Boolean(cap && (cap.nested ? main[1].some((p) => Array.isArray((p as Record<string, unknown>)[cap.nested!]) && ((p as Record<string, unknown>)[cap.nested!] as unknown[]).length >= cap.most) : main[0] === cap.key && main[1].length >= cap.most));
    const out = { ...data, [main[0]]: items, total, first, last, ...(more ? { more } : {}), ...(capped ? { capped: true, note: `This look-up shows at most ${cap!.most} here, so there may be more. Do not give a full count.` } : {}) };
    paging.set(out, { key: main[0], from: last - items.length, total });
    return out;
  }
  /** After an answer was made to fit, the page it really holds. */
  function settled(out: Record<string, unknown>) {
    const page = paging.get(out);
    const list = page ? out[page.key] : undefined;
    if (!page || !Array.isArray(list)) return;
    const last = page.from + list.length;
    out.first = list.length ? page.from + 1 : 0;
    out.last = last;
    if (last < page.total) out.more = `Cut short: ${page.total - last} more. Ask again with start ${last} to see them.`; else delete out.more;
  }

  /** What one chat has read so far: whether any of their records, where each answer's names may come from, and the lists cut short. */
  function tracker() {
    let read = false;
    const found: Looked[] = [];
    // The furthest page seen of each list asked for.
    const pages = new Map<string, Cut>();
    const count = (key: string, where: string, shown: unknown, total: unknown) => {
      if (typeof shown !== 'number' || typeof total !== 'number') return;
      pages.set(key, { where, shown: Math.max(shown, pages.get(key)?.shown ?? 0), total });
    };
    // A list cut at the connector's own limit: the real total is not known, so it counts as cut short.
    const atLeast = (key: string, where: string, shown: unknown) => {
      if (typeof shown === 'number') pages.set(key, { where, shown, total: shown + 1, capped: true });
    };
    return {
      get read() { return read; },
      found,
      cutShort() { const cut = [...pages.values()].filter((c) => c.shown < c.total); return cut.length ? { cut } : {}; },
      /** A look-up that worked. A suggestion reads nothing, so it is not counted. */
      note(name: string, input: Record<string, unknown>, returned: unknown) {
        if (!returned || typeof returned !== 'object') return;
        if (ACROSS.has(name)) {
          // Each part is its own source, under its own name.
          read = true;
          for (const [part, held] of Object.entries(returned as Record<string, { items?: unknown[]; total?: number }>)) {
            if (!WHERE[part]) continue;
            found.push({ where: WHERE[part]!, returned: held?.items ?? held });
            count(`${name} ${JSON.stringify(input)} ${part}`, WHERE[part]!, held?.items?.length, held?.total);
          }
        } else if (WHERE[name]) {
          read = true;
          found.push({ where: WHERE[name]!, returned });
          const page = returned as { last?: number; total?: number };
          const key = `${name} ${JSON.stringify({ ...input, start: undefined })}`;
          count(key, WHERE[name]!, page.last, page.total);
          if ((returned as { capped?: boolean }).capped && typeof page.last === 'number' && page.last >= (page.total ?? 0)) atLeast(key, WHERE[name]!, page.last);
        }
      },
    };
  }

  /** Runs one look-up the model asked for, and keeps what it was handed back. */
  async function runOne(offered: Tool[], name: unknown, input: Record<string, unknown>, reach: number[], suggestions: Suggestion[], looked: LookedUp[], track: ReturnType<typeof tracker>): Promise<{ returned: unknown; failed: boolean }> {
    const tool = offered.find((t) => t.name === name);
    let returned: unknown;
    let failed = false;
    try {
      if (!tool) throw new Problem(400, 'That tool is not offered.');
      const out = await tool.run(input, reach, suggestions);
      returned = out && typeof out === 'object' ? fit(out as Record<string, unknown>, TOOL_LIMIT) : out;
      if (returned && typeof returned === 'object') settled(returned as Record<string, unknown>);
      track.note(String(name), input, returned);
    } catch (err) {
      failed = true;
      returned = { error: err instanceof Problem ? err.message : "That look-up didn't work." };
    }
    looked.push({ tool: String(name), asked: input, returned });
    return { returned, failed };
  }
  const asText = (returned: unknown) => (typeof returned === 'string' ? returned : JSON.stringify(returned));

  type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown };
  /** A chat turn with Claude: earlier messages of this visit, the new question, and the look-ups it asks for. */
  async function chat(k: Kept, question: string, history: ChatTurn[]): Promise<Answer> {
    const reach = await reachOf(db, owner);
    const offered = chatTools(k);
    const looked: LookedUp[] = [];
    const suggestions: Suggestion[] = [];
    const track = tracker();
    // The first answer, when it was sent back to be put right: shown with its warning if the second try fails.
    let first: Answer | null = null;
    let sentBack: Doubts | null = null;
    const messages: { role: 'user' | 'assistant'; content: unknown }[] = [...history.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: question }];
    const ask = {
      model: k.model, max_tokens: ASK_LENGTH, system: CHAT_SYSTEM(todayOf(clock)),
      tools: offered.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
      // Chat needs little thinking; low effort keeps each answer quick and cheap.
      ...(takesEffort(k.model) ? { output_config: { effort: 'low' } } : {}),
    };
    for (let round = 0; ; round += 1) {
      // After the last round of look-ups, Claude must answer with what it has.
      const last = round >= TOOL_ROUNDS;
      let got: Record<string, unknown>;
      try {
        got = await call(k, '/messages', JSON.stringify({ ...ask, messages, ...(last ? { tool_choice: { type: 'none' } } : {}) }), true);
      } catch (err) {
        if (first) return first;
        throw err;
      }
      if (!Array.isArray(got.content)) {
        if (first) return first;
        throw new Problem(400, "The model's server sent something that isn't an answer");
      }
      const content = got.content as Block[];
      if (got.stop_reason === 'refusal' && first) return first;
      if (got.stop_reason === 'refusal') throw new Problem(400, 'Claude turned that question away. Nothing was changed. You can ask it another way.');
      const uses = content.filter((b) => b.type === 'tool_use');
      if (got.stop_reason !== 'tool_use' || uses.length === 0 || last) {
        const said = content.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim();
        const long = got.stop_reason !== 'max_tokens' ? '' : said ? '(The answer stopped at its length limit.)' : 'The answer was too long for its length limit. Try asking about less at once.';
        if (first && !said) return first;
        const result: Answer = {
          ...checked(said, labeled(said, track.read, long), track.found, question, suggestions.map((s) => s.text)),
          ...track.cutShort(),
          given: { question, earlier_messages_sent: history.length, looked_up: looked, ...(sentBack ? { sent_back_to_fix: sentBack } : {}) }, suggestions,
        };
        if (!result.doubts || first || long) return result;
        first = result;
        sentBack = result.doubts;
        messages.push({ role: 'assistant', content }, { role: 'user', content: putRight(result.doubts) });
        // The second try gets its own look-ups, however many the first one used.
        round = Math.min(round, TOOL_ROUNDS - 3);
        continue;
      }
      // Claude's own turn goes back exactly as it came, then one result for each look-up, all in one message.
      messages.push({ role: 'assistant', content });
      const results = [];
      for (const use of uses) {
        const input = use.input && typeof use.input === 'object' ? use.input as Record<string, unknown> : {};
        const { returned, failed } = await runOne(offered, use.name, input, reach, suggestions, looked, track);
        results.push({ type: 'tool_result', tool_use_id: use.id, content: asText(returned), ...(failed ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: results });
    }
  }

  type Call = { id?: unknown; type?: unknown; function?: { name?: unknown; arguments?: unknown } };
  /**
   * The same chat with any other model at an address that speaks the common /chat/completions language with tools
   * (LM Studio, Ollama, OpenAI-style services): a local AI or a cloud model of the person's choice, with their own key.
   * Null when its server turns tools away, so the question goes the old way, with the facts in one message.
   */
  async function toolChat(k: Kept, question: string, history: ChatTurn[]): Promise<Answer | null> {
    const reach = await reachOf(db, owner);
    const offered = chatTools(k);
    const looked: LookedUp[] = [];
    const suggestions: Suggestion[] = [];
    const track = tracker();
    const messages: Record<string, unknown>[] = [{ role: 'system', content: CHAT_SYSTEM(todayOf(clock)) }, ...history.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: question }];
    const tools = offered.map(({ name, description, input_schema }) => ({ type: 'function', function: { name, description, parameters: input_schema } }));
    for (let round = 0; ; round += 1) {
      const last = round >= TOOL_ROUNDS;
      let got: Record<string, unknown>;
      try {
        got = await call(k, '/chat/completions', JSON.stringify({ ...(k.model ? { model: k.model } : {}), ...tuned(k, 0.2, ASK_LENGTH), messages, tools, ...(last ? { tool_choice: 'none' } : {}) }));
      } catch (err) {
        // Its server may not know tools at all: the first round falls back; a later failure is the answer.
        if (round === 0 && err instanceof Problem && /tool|function/i.test(err.message)) return null;
        throw err;
      }
      const message = (got.choices as { message?: { content?: unknown; tool_calls?: Call[] } }[] | undefined)?.[0]?.message;
      if (!message) throw new Problem(400, "The model's server sent something that isn't an answer");
      const calls = Array.isArray(message.tool_calls) ? message.tool_calls.filter((c) => c && c.function) : [];
      if (calls.length === 0 || last) {
        const said = typeof message.content === 'string' ? answerOnly(message.content) : '';
        return { ...checked(said, labeled(said, track.read), track.found, question, suggestions.map((s) => s.text)), ...track.cutShort(), given: { question, earlier_messages_sent: history.length, looked_up: looked }, suggestions };
      }
      messages.push({ role: 'assistant', content: typeof message.content === 'string' ? message.content : null, tool_calls: calls });
      for (const one of calls) {
        let input: Record<string, unknown> = {};
        const raw = one.function?.arguments;
        try {
          const parsed: unknown = typeof raw === 'string' ? (raw.trim() ? JSON.parse(raw) : {}) : raw;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed as Record<string, unknown>;
        } catch { /* not JSON: the tool is asked with nothing */ }
        const { returned } = await runOne(offered, one.function?.name, input, reach, suggestions, looked, track);
        messages.push({ role: 'tool', tool_call_id: typeof one.id === 'string' ? one.id : '', content: asText(returned) });
      }
    }
  }

  return {
    async status(): Promise<AssistantStatus> {
      const row = await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, SETTING]);
      return { ...shown(await kept()), saved: Boolean(row) };
    },

    /** Removes the kept setup (address, model, key, what it may look at) and leaves the assistant off. */
    async forget(): Promise<AssistantStatus> {
      await db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, SETTING]);
      return { ...shown(await kept()), saved: false };
    },

    async save(input: AssistantInput): Promise<AssistantStatus> {
      const before = await kept();
      const source: Source = input.source === undefined ? before.source : input.source === 'phone' ? 'phone' : 'address';
      if (source === 'phone' && !tools?.phone) throw new Problem(400, "This phone or computer doesn't have a built-in AI to use.");
      const url = input.url === undefined || input.url === null ? before.url : input.url.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s]+$/.test(url)) throw new Problem(400, "That web address needs to start with http:// or https://.");
      const cloudOk = input.cloud_ok ?? before.cloud_ok;
      // The address only matters when answers come from it; choosing the phone's own model never needs the tick.
      if (source === 'address' && !isLocal(url) && !cloudOk) {
        throw new Problem(400, "That address isn't on this computer or your own network. Check the box to allow a cloud AI, knowing what you ask about leaves this computer.");
      }
      if (input.show !== undefined && !isShow(input.show)) throw new Problem(400, 'Pick where the Ask box shows: on Home, on every page, nowhere, or hidden.');
      const typedKey = clean(input.key, 500);
      const next: Kept = {
        source, enabled: input.enabled ?? before.enabled, url, model: input.model === undefined || input.model === null ? before.model : input.model.trim().slice(0, 120),
        photo_model: input.photo_model === undefined || input.photo_model === null ? before.photo_model : input.photo_model.trim().slice(0, 120), cloud_ok: cloudOk,
        key: input.clear_key ? null : typedKey ? sealer().seal(typedKey) : before.key,
        areas: input.areas === undefined ? before.areas : [...new Set(input.areas)].filter((a): a is Area => (AREAS as readonly string[]).includes(a)),
        show: isShow(input.show) ? input.show : before.show,
      };
      await keep(next);
      return shown(next);
    },

    /** Reaches the model's server and lists the models it has. */
    async models(): Promise<string[]> {
      const got = await call(await kept(), '/models');
      return (Array.isArray(got.data) ? got.data : []).map((m) => (m && typeof m === 'object' ? (m as { id?: unknown }).id : null)).filter((id): id is string => typeof id === 'string');
    },

    facts: async (): Promise<Record<string, unknown>> => { const k = await kept(); return facts(k.areas, k.source === 'phone' ? PHONE_FACTS_LIMIT : FACTS_LIMIT); },

    /** Whether the phone's built-in AI can answer right now, and if not, why not, in words. */
    async phoneCheck(): Promise<{ ready: boolean; why?: string; name: string }> {
      if (!tools?.phone) throw new Problem(400, "This phone or computer doesn't have a built-in AI to use.");
      try {
        return { name: tools.phone.name, ...(await tools.phone.check()) };
      } catch {
        return { name: tools.phone.name, ready: false, why: `${tools.phone.name} isn't available on this device.` };
      }
    },

    /**
     * The words on a photo of a recipe, copied out by the model at the address you gave: for handwriting, which
     * the reader built into Life Is can't make out. The photo goes to that model and nowhere else, only when
     * asked, and none of your records go with it. The model must be one that can look at pictures.
     */
    async readRecipePhoto(picture: { type?: string | null; base64?: string | null }): Promise<{ text: string }> {
      const type = picture.type ?? '';
      const data = (picture.base64 ?? '').replace(/\s+/g, '');
      if (!/^image\/(jpeg|png|webp)$/.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Problem(400, 'Choose a photo saved as JPEG or PNG.');
      if (data.length * 0.75 > MAX_PICTURE_BYTES) throw new Problem(400, 'That photo is too large to send. Take it again a little further back.');
      const saved = await kept();
      // A model kept just for photos (one better at handwriting) reads them; with none named, the main model does.
      const k = saved.photo_model ? { ...saved, model: saved.photo_model } : saved;
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'phone') throw new Problem(409, "The phone's built-in AI can't look at photos. Choose a model at an address in Settings to read handwriting.");
      if (!isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const got = await call(k, '/chat/completions', JSON.stringify({
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0, 8000),
        messages: [{ role: 'user', content: [{ type: 'text', text: COPY_OUT }, { type: 'image_url', image_url: { url: `data:${type};base64,${data}` } }] }],
      }));
      const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
      if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer. Is it a model that can look at pictures?");
      // Some models wrap what they copy in a code fence; the words inside are what was asked for.
      const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
      if (!text || /^NOTHING\.?$/i.test(text)) throw new Problem(400, "The model couldn't read a recipe in that photo. A sharper photo, straight on and in good light, reads best.");
      return { text: text.slice(0, 20_000) };
    },

    /**
     * The lines of a handwritten note (a shopping list, a to-do list), copied out by the model at the address you gave,
     * for handwriting the reader built into Life Is can't make out. Only the photo goes, only when asked, and none of
     * your records go with it. Nothing is added here: the page shows the lines to check first. The photo is not kept.
     */
    async readNotePhoto(picture: { type?: string | null; base64?: string | null }): Promise<{ text: string }> {
      const type = picture.type ?? '';
      const data = (picture.base64 ?? '').replace(/\s+/g, '');
      if (!/^image\/(jpeg|png|webp)$/.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Problem(400, 'Choose a photo saved as JPEG or PNG.');
      if (data.length * 0.75 > MAX_PICTURE_BYTES) throw new Problem(400, 'That photo is too large to send. Take it again a little further back.');
      const saved = await kept();
      const k = saved.photo_model ? { ...saved, model: saved.photo_model } : saved;
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'phone') throw new Problem(409, "The phone's built-in AI can't look at photos. Choose a model at an address in Settings to read handwriting.");
      if (!isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const got = await call(k, '/chat/completions', JSON.stringify({
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0, 3000),
        messages: [{ role: 'user', content: [{ type: 'text', text: COPY_NOTE }, { type: 'image_url', image_url: { url: `data:${type};base64,${data}` } }] }],
      }));
      const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
      if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer. Is it a model that can look at pictures?");
      const text = answerOnly(said).replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
      if (!text || /^NOTHING\.?$/i.test(text)) throw new Problem(400, "The model couldn't read a note in that photo. A sharper photo, straight on and in good light, reads best.");
      return { text: text.slice(0, 5_000) };
    },

    /**
     * What a store photo shows (a price sign, a shelf tag, the thing itself), read by the model at the address you
     * gave, and a suggestion to put it on your Wanted list. Only the photo goes; none of your records go with it.
     * Nothing is added here: the page shows the suggestion with Yes and No.
     */
    async readSign(picture: { type?: string | null; base64?: string | null }): Promise<{ answer: string; suggestions: Suggestion[]; given: Record<string, unknown> }> {
      const type = picture.type ?? '';
      const data = (picture.base64 ?? '').replace(/\s+/g, '');
      if (!/^image\/(jpeg|png|webp)$/.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Problem(400, 'Choose a photo saved as JPEG or PNG.');
      if (data.length * 0.75 > MAX_PICTURE_BYTES) throw new Problem(400, 'That photo is too large to send. Take it again a little further back.');
      const saved = await kept();
      const k = saved.photo_model ? { ...saved, model: saved.photo_model } : saved;
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'phone') throw new Problem(409, "The phone's built-in AI can't look at photos. Choose a model at an address in Settings to read photos.");
      if (!isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const got = await call(k, '/chat/completions', JSON.stringify({
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0, 1000),
        messages: [{ role: 'user', content: [{ type: 'text', text: READ_SIGN }, { type: 'image_url', image_url: { url: `data:${type};base64,${data}` } }] }],
      }));
      const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
      if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer. Is it a model that can look at pictures?");
      const sign = signReading(said);
      if (!sign) throw new Problem(400, "The model couldn't tell what that is. A sharper photo of the sign, straight on and in good light, reads best.");
      const note = [sign.price, sign.store && `at ${sign.store}`, sign.item_number && `item ${sign.item_number}`, sign.until && `until ${sign.until}`].filter(Boolean).join(', ') || null;
      return {
        answer: `The photo shows **${sign.name}**${note ? `, ${note}` : ''}.`,
        suggestions: [wantedSuggestion(sign.name, note)],
        given: { photo: `one photo (${type}), and nothing else`, model: k.model || 'the default model', read: sign },
      };
    },

    /**
     * What a photo is of and, for a receipt, recipe or note, its words, in one answer from the model at the address you gave.
     * Asked only when the page could not tell on the device. Only the photo goes; none of your records go with it, and
     * nothing is saved here. An answer Life Is can't use (a kind it doesn't know, or no answer) comes back as "unsure", so the
     * page asks the person instead. A price sign or item comes back as the same suggestion for Wanted that read-sign makes.
     */
    async readPhoto(picture: { type?: string | null; base64?: string | null }): Promise<
      | { kind: 'receipt' | 'recipe' | 'note'; text: string; given: Record<string, unknown> }
      | { kind: 'sign'; answer: string; suggestions: Suggestion[]; given: Record<string, unknown> }
      | { kind: 'unsure'; given: Record<string, unknown> }> {
      const type = picture.type ?? '';
      const data = (picture.base64 ?? '').replace(/\s+/g, '');
      if (!/^image\/(jpeg|png|webp)$/.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Problem(400, 'Choose a photo saved as JPEG or PNG.');
      if (data.length * 0.75 > MAX_PICTURE_BYTES) throw new Problem(400, 'That photo is too large to send. Take it again a little further back.');
      const saved = await kept();
      const k = saved.photo_model ? { ...saved, model: saved.photo_model } : saved;
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'phone') throw new Problem(409, "The phone's built-in AI can't look at photos. Choose a model at an address in Settings to read photos.");
      if (!isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const got = await call(k, '/chat/completions', JSON.stringify({
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0, 8000),
        messages: [{ role: 'user', content: [{ type: 'text', text: READ_PHOTO }, { type: 'image_url', image_url: { url: `data:${type};base64,${data}` } }] }],
      }));
      const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
      const given = { photo: `one photo (${type}), and nothing else`, model: k.model || 'the default model' };
      const read = typeof said === 'string' ? photoReading(said) : null;
      if (!read) return { kind: 'unsure', given };
      if (read.kind === 'sign' && read.sign) {
        const sign = read.sign;
        const note = [sign.price, sign.store && `at ${sign.store}`, sign.item_number && `item ${sign.item_number}`, sign.until && `until ${sign.until}`].filter(Boolean).join(', ') || null;
        return { kind: 'sign', answer: `The photo shows **${sign.name}**${note ? `, ${note}` : ''}.`, suggestions: [wantedSuggestion(sign.name, note)], given: { ...given, read: sign } };
      }
      return { kind: read.kind as 'receipt' | 'recipe' | 'note', text: read.text, given: { ...given, read: { kind: read.kind } } };
    },

    /**
     * The spines on a photo of a shelf, read left to right by the model at the address you gave. Only the photo
     * goes; none of your records go with it, and nothing is saved here. Matching to your Collection happens on this
     * side, in media.ts.
     */
    async readSpines(picture: { type?: string | null; base64?: string | null }): Promise<{ spines: Spine[]; note: string | null; given: Record<string, unknown> }> {
      const type = picture.type ?? '';
      const data = (picture.base64 ?? '').replace(/\s+/g, '');
      if (!/^image\/(jpeg|png|webp)$/.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Problem(400, 'Choose a photo saved as JPEG or PNG.');
      if (data.length * 0.75 > MAX_PICTURE_BYTES) throw new Problem(400, 'That photo is too large to send. Take it again a little further back.');
      const saved = await kept();
      const k = saved.photo_model ? { ...saved, model: saved.photo_model } : saved;
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'phone') throw new Problem(409, "The phone's built-in AI can't look at photos. Choose a model at an address in Settings to read photos.");
      if (!isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const got = await call(k, '/chat/completions', JSON.stringify({
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0, 8000),
        messages: [{ role: 'user', content: [{ type: 'text', text: READ_SPINES }, { type: 'image_url', image_url: { url: `data:${type};base64,${data}` } }] }],
      }));
      const first = (got.choices as { message?: { content?: unknown }; finish_reason?: unknown }[] | undefined)?.[0];
      const said = first?.message?.content;
      if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer. Is it a model that can look at pictures?");
      const { spines, cut } = spinesRead(said);
      if (spines.length === 0) throw new Problem(400, "The model couldn't read any titles in that photo. A sharper photo, straight on and in good light, reads best.");
      const more = cut || first?.finish_reason === 'length';
      return { spines, note: more ? 'The photo may have more on it than could be read. Take a second photo for the rest.' : null, given: { photo: `one photo (${type}), and nothing else`, model: k.model || 'the default model' } };
    },

    /**
     * Three smaller steps for one step, from the person's assistant. Only the step's words (and the name of the chore,
     * project or routine it is part of) are sent; none of the household's facts. Fewer than three clean steps is an error,
     * and nothing is changed either way.
     */
    async breakDown(step: string | null | undefined, part: string | null | undefined): Promise<{ steps: string[]; sent: string }> {
      const words = clean(step, 300);
      if (!words) throw new Problem(400, 'There is no step to break down');
      const k = await kept();
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'address' && !isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const of = clean(part, 200);
      const prompt = `${of ? `This is part of: ${of}\n` : ''}Step: ${words}`;
      const sent = of ? `${words} (part of: ${of})` : words;
      let text: string;
      if (k.source === 'phone') {
        const phone = tools!.phone!;
        const state = await phone.check().catch(() => ({ ready: false, why: undefined }));
        if (!state.ready) throw new Problem(409, state.why ?? `${phone.name} isn't ready on this device.`);
        try { text = await phone.answer(BREAK_SYSTEM, prompt); } catch { throw new Problem(400, `${phone.name} couldn't answer that. Nothing was changed.`); }
      } else {
        const got = await call(k, '/chat/completions', JSON.stringify({
          ...(k.model ? { model: k.model } : {}), ...tuned(k, 0.3, 1000),
          messages: [{ role: 'system', content: BREAK_SYSTEM }, { role: 'user', content: prompt }],
        }));
        const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
        if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer");
        text = said;
      }
      const steps = answerOnly(text).split('\n')
        .map((line) => line.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s*/, '').replace(/[*_`]/g, '').trim())
        .filter((line) => line.length > 0 && line.length <= 160);
      if (steps.length !== 3) throw new Problem(400, "The assistant didn't give three clear steps this time. Nothing was changed. You can try again.");
      return { steps, sent };
    },

    /**
     * A draft of dinners for the open days among 14, from the person's assistant. Sent: the days to fill, the pantry's foods and
     * amounts, the names of the foods that need using soon, and the names of the saved recipes. Nothing else. The draft is
     * only shown; nothing lands on the Week until the person puts it there (twoWeeks.ts `put`).
     */
    async planTwoWeeks(start?: string | null, days?: number | null): Promise<{ start: string; draft: DinnerDraft[]; taken: { day: string; title: string }[]; to: string; given: Record<string, unknown> }> {
      const k = await kept();
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'address' && !isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      const what = await twoWeeks(db, owner, clock).forAssistant(start, days);
      if (what.open_days.length === 0) throw new Problem(400, 'Every dinner in those days is already planned.');
      const limit = k.source === 'phone' ? 40 : 200;
      const given = {
        days_to_fill: what.open_days,
        pantry: what.pantry.slice(0, limit), use_soon: what.use_soon.slice(0, 30), saved_recipes: what.recipes.map((r) => r.title).slice(0, limit),
        fresh_recipes: what.fresh_recipes.slice(0, limit),
      };
      const prompt = JSON.stringify(given);
      let text: string;
      let to: string;
      if (k.source === 'phone') {
        const phone = tools!.phone!;
        to = `${phone.name} on this device`;
        const state = await phone.check().catch(() => ({ ready: false, why: undefined }));
        if (!state.ready) throw new Problem(409, state.why ?? `${phone.name} isn't ready on this device.`);
        try { text = await phone.answer(PLAN_SYSTEM, prompt); } catch { throw new Problem(400, `${phone.name} couldn't answer that. Nothing was changed.`); }
      } else {
        to = `${k.model || 'the default model'} at ${k.url}`;
        const got = await call(k, '/chat/completions', JSON.stringify({
          ...(k.model ? { model: k.model } : {}), ...tuned(k, 0.4, 4000),
          messages: [{ role: 'system', content: PLAN_SYSTEM }, { role: 'user', content: prompt }],
        }));
        const said = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
        if (typeof said !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer");
        text = said;
      }
      const draft = dinnerDraft(text, what.open_days, what.recipes);
      if (draft.length === 0) throw new Problem(400, "The assistant didn't give a plan this time. Nothing was changed. You can try again.");
      return { start: what.start, draft, taken: what.taken, to, given };
    },

    /**
     * An answer to a question about the household, and exactly what the model was given to answer it. With a Claude
     * model at Claude's own address, it is a chat turn: `history` is the visit's earlier messages (the last few are
     * sent), and the answer may carry suggested changes for the page to show. Other models get one question, as before.
     */
    /**
     * The person tapped Yes on a change the chat suggested: runs that one tool of the connector's, in the parts they
     * checked, as they asked it. What it removes goes to their trash, and the person in charge sees a line on Home.
     */
    async doTool(tool: unknown, args: unknown): Promise<{ done: string }> {
      const k = await kept();
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      const name = typeof tool === 'string' ? tool : '';
      const kind = toolKind(name);
      if (kind === null || kind === 'read') throw new Problem(400, 'That is not a change the assistant can make.');
      const input = args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : {};
      return { done: await callTool(db, clock, inApp(k), name, input) };
    },

    async ask(given: string | null | undefined, history?: unknown): Promise<Answer> {
      const question = clean(given, 1000);
      if (!question) throw new Problem(400, 'Ask a question');
      const k = await kept();
      if (!k.enabled) throw new Problem(409, 'Turn the assistant on in Settings, under "Connections"');
      if (k.source === 'address' && !isLocal(k.url) && !k.cloud_ok) throw new Problem(409, "The assistant's address isn't on this computer or your network, and a cloud AI hasn't been allowed");
      if (k.areas.length === 0) throw new Problem(409, 'The assistant has been given nothing to look at. Check what it may see in Settings.');
      if (claudeChat(k)) return chat(k, question, tidyHistory(history));
      if (k.source === 'address') {
        const talked = await toolChat(k, question, tidyHistory(history));
        if (talked) return talked;
      }
      const prompt = (data: Record<string, unknown>) => `Facts:\n${JSON.stringify(data)}\n\nQuestion: ${question}`;
      if (k.source === 'phone') {
        const phone = tools!.phone!;
        const state = await phone.check().catch(() => ({ ready: false, why: undefined }));
        if (!state.ready) throw new Problem(409, state.why ?? `${phone.name} isn't ready on this device.`);
        const cuts: Cut[] = [];
        const data = await facts(k.areas, PHONE_FACTS_LIMIT, cuts);
        let text: string;
        try { text = await phone.answer(SYSTEM, prompt(data)); } catch { throw new Problem(400, `${phone.name} couldn't answer that. Try a shorter question, or check fewer things for it to look at.`); }
        return { ...checked(answerOnly(text), labeled(answerOnly(text), hasRecords(data)), fromFacts(data), question), ...(cuts.length ? { cut: cuts } : {}), given: data };
      }
      const cuts: Cut[] = [];
      const data = await facts(k.areas, FACTS_LIMIT, cuts);
      const got = await call(k, '/chat/completions', JSON.stringify({
        // A Claude model is given a length (it needs one); it is paid only for what it writes.
        ...(k.model ? { model: k.model } : {}), ...tuned(k, 0.2, ASK_LENGTH),
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt(data) }],
      }));
      const text = (got.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
      if (typeof text !== 'string') throw new Problem(400, "The model's server sent something that isn't an answer");
      return { ...checked(answerOnly(text), labeled(answerOnly(text), hasRecords(data)), fromFacts(data), question), ...(cuts.length ? { cut: cuts } : {}), given: data };
    },
  };
}
