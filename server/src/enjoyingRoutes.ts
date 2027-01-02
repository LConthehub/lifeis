/**
 * The addresses for the calendar (/api/calendar) and the collection of films, shows, music, books and games
 * (/api/media). What they do is core/'s calendar.ts and media.ts; this only reads what was sent and passes it on.
 */
import { bringInLetterboxd, calendar, calendarFeed, followedCalendars, importBookList, letterboxdFile, media, mediaLists, Problem, readBookList, FOLLOW_SERVICE, type Db, type Fetcher, type Sealer } from '../../core/src/index.ts';
import { importMediaList, readMediaList } from '../../core/src/bookList.ts';
import { notUnderstood, queryNumber, read, type Body, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

const eventFrom = (body: Body) => ({
  title: read.text(body, 'title'), day: read.text(body, 'day'), end_day: read.maybeText(body, 'end_day'),
  time: read.maybeText(body, 'time'), note: read.maybeText(body, 'note'), yearly: read.yesNo(body, 'yearly', false),
  travel_minutes: read.maybeWhole(body, 'travel_minutes'),
  // Left out: shared with the household (a new one) or as it was (a change).
  ...(Object.hasOwn(body, 'just_me') ? { just_me: read.yesNo(body, 'just_me', false) } : {}),
  // How it comes round (weekly, two_weeks, monthly, or null for once) and the last day it may fall on. Left out on a change: as it was.
  ...(Object.hasOwn(body, 'repeats') ? { repeats: read.maybeText(body, 'repeats'), repeat_until: read.maybeText(body, 'repeat_until') } : {}),
});

/** A whole number that has to be there. */
const needWhole = (body: Body, name: string): number => read.maybeWhole(body, name) ?? (() => { throw notUnderstood(name); })();

/** Whether a field was sent at all: left out means "leave it as it is". */
const sent = (body: Body, name: string) => Object.hasOwn(body, name);

function titleFrom(body: Body) {
  const ids: Record<string, string> = {};
  for (const [name, value] of Object.entries(read.record(body, 'ids'))) if (typeof value === 'string' || typeof value === 'number') ids[name] = String(value);
  return {
    type: read.text(body, 'type'), title: read.text(body, 'title'), creator: read.maybeText(body, 'creator'), year: read.maybeWhole(body, 'year'),
    summary: read.maybeText(body, 'summary'), genres: read.texts(body, 'genres'), minutes: read.maybeWhole(body, 'minutes'),
    cover: read.maybeText(body, 'cover'), note: read.maybeText(body, 'note'),
    // Left out: wanted stays as the Wanted list has it (and a new title is not wanted).
    ...(sent(body, 'wanted') ? { wanted: read.yesNo(body, 'wanted', false) } : {}),
    ...(sent(body, 'grown_ups') ? { grown_ups: read.yesNo(body, 'grown_ups', false) } : {}),
    ...(sent(body, 'ids') ? { ids } : {}),
  };
}

/** The files of a Letterboxd download, as { "diary.csv": "text…" }: at most 5 MB in all. */
function letterboxdFiles(body: Body): Record<string, string> {
  const given = read.record(body, 'files');
  const files: Record<string, string> = {};
  let size = 0;
  for (const [name, text] of Object.entries(given)) {
    if (typeof text !== 'string') throw notUnderstood('files');
    size += text.length;
    if (size > 5 * 1024 * 1024) throw new Problem(422, 'That is more than 5 MB of Letterboxd files');
    files[name.slice(0, 300)] = text;
  }
  return files;
}

const copyFrom = (body: Body) => ({
  format: read.text(body, 'format'), place_id: read.maybeWhole(body, 'place_id'), barcode: read.maybeText(body, 'barcode'),
  lent_to: read.maybeText(body, 'lent_to'), lent_on: read.maybeText(body, 'lent_on'), note: read.maybeText(body, 'note'),
  ...(Object.hasOwn(body, 'lent_member') ? { lent_member: read.maybeWhole(body, 'lent_member') } : {}),
  ...(Object.hasOwn(body, 'link') ? { link: read.maybeText(body, 'link') } : {}),
  ...(Object.hasOwn(body, 'pieces') ? { pieces: read.maybeWhole(body, 'pieces') } : {}),
  // What it cost and is worth, in cents, typed by the person. Left out: unchanged.
  ...(Object.hasOwn(body, 'cost_cents') ? { cost_cents: read.maybeWhole(body, 'cost_cents') } : {}),
  ...(Object.hasOwn(body, 'bought_on') ? { bought_on: read.maybeText(body, 'bought_on') } : {}),
  ...(Object.hasOwn(body, 'value_cents') ? { value_cents: read.maybeWhole(body, 'value_cents') } : {}),
  ...(Object.hasOwn(body, 'valued_on') ? { valued_on: read.maybeText(body, 'valued_on') } : {}),
});

export type FollowTools = { fetcher: Fetcher; sealer: Sealer };

export function enjoyingRoutes(db: Db, follow?: FollowTools): Route[] {
  const dates = (c: Context) => calendar(db, c.user.id, c.clock);
  const others = (c: Context) => followedCalendars(db, c.user.id, c.clock, follow);
  const followed = async (c: Context, calendars: Awaited<ReturnType<ReturnType<typeof followedCalendars>['list']>>) =>
    ({ available: others(c).available(), service: FOLLOW_SERVICE, calendars });
  // A kid reads the collection of the adult who made their sign-in, without what is for grown-ups only (core/ media.ts).
  const shelf = (c: Context) => (c.kid ? media(db, c.kid.adult, c.clock, { kid: { member: c.kid.member } }) : media(db, c.user.id, c.clock));
  const lists = (c: Context) => mediaLists(db, c.user.id, c.clock, c.user.kind === 'kid');

  return [
    // ==================== THE CALENDAR ====================

    ['GET', at('calendar'), async (c) => {
      const start = c.query.get('start');
      if (!start) throw notUnderstood('start');
      return { json: await dates(c).between(start, queryNumber(c.query, 'days') ?? 7, queryNumber(c.query, 'tag')) };
    }],
    // Other calendars followed by their link: off until one is added. The link itself is never sent back.
    ['GET', at('calendar/others'), async (c) => ({ json: await followed(c, await others(c).list()) })],
    ['POST', at('calendar/others'), async (c) => ({
      status: 201,
      json: await followed(c, await others(c).add({ name: read.text(c.body, 'name'), url: read.text(c.body, 'url'), show: read.maybeText(c.body, 'show'), zone: read.maybeText(c.body, 'zone') })),
    })],
    ['PUT', at('calendar/others/:id'), async (c) => ({ json: await followed(c, await others(c).update(c.id, { name: read.text(c.body, 'name'), show: read.maybeText(c.body, 'show') })) })],
    ['POST', at('calendar/others/:id/refresh'), async (c) => ({ json: await followed(c, await others(c).refresh(c.id)) })],
    ['DELETE', at('calendar/others/:id'), async (c) => ({ json: await followed(c, await others(c).remove(c.id)) })],
    // The link a calendar app follows: off until made, and what it answers with is in app.ts (/cal/….ics).
    ['GET', at('calendar/link'), async (c) => ({ json: await calendarFeed(db, c.user.id, c.clock).status() })],
    ['PUT', at('calendar/link'), async (c) => ({ json: await calendarFeed(db, c.user.id, c.clock).turnOn(Object.hasOwn(c.body, 'kinds') ? read.texts(c.body, 'kinds') : null) })],
    ['POST', at('calendar/link/renew'), async (c) => ({ json: await calendarFeed(db, c.user.id, c.clock).renew() })],
    ['DELETE', at('calendar/link'), async (c) => ({ json: await calendarFeed(db, c.user.id, c.clock).turnOff() })],
    // The events and reminders in a stretch of days, each once (?start=2046-03-05&days=14, up to 62): for scripts and Home Assistant.
    ['GET', at('calendar/events'), async (c) => {
      const start = c.query.get('start');
      if (!start) throw notUnderstood('start');
      return { json: await dates(c).events(start, queryNumber(c.query, 'days') ?? 14) };
    }],
    ['POST', at('calendar/events'), async (c) => ({ status: 201, json: await dates(c).createEvent(eventFrom(c.body)) })],
    ['GET', at('calendar/events/:id'), async (c) => ({ json: await dates(c).getEvent(c.id) })],
    ['PUT', at('calendar/events/:id'), async (c) => ({ json: await dates(c).updateEvent(c.id, eventFrom(c.body)) })],
    // Move an event to another day, keeping its time: { from_day (where it was shown), to_day }. Moving it back is the same call swapped.
    ['POST', at('calendar/events/:id/move'), async (c) => ({ json: await dates(c).moveEvent(c.id, read.text(c.body, 'from_day'), read.text(c.body, 'to_day')) })],
    ['DELETE', at('calendar/events/:id'), async (c) => (await dates(c).deleteEvent(c.id), { status: 204 })],

    // ==================== FILMS, SHOWS, MUSIC, BOOKS AND GAMES ====================

    ['GET', at('media'), async (c) => {
      const q = c.query.get('q');
      if ((q?.length ?? 0) > 100) throw notUnderstood('q');
      return {
        json: await shelf(c).list({
          type: c.query.get('type'), q, format: c.query.get('format'), place_id: queryNumber(c.query, 'place_id'),
          wanted: c.query.get('wanted') === '1', lent: c.query.get('lent') === '1', tag: queryNumber(c.query, 'tag'),
        }),
      };
    }],
    // Lists of titles (see core/ mediaLists.ts): the person's own, and ones shared with everyone who signs in.
    ['GET', at('media/lists'), async (c) => ({ json: await lists(c).all() })],
    ['POST', at('media/lists'), async (c) => ({ status: 201, json: await lists(c).create({ name: read.maybeText(c.body, 'name'), shared: read.yesNo(c.body, 'shared', false) }) })],
    // Letterboxd files: the download in (read: counts and nothing saved; then saved), and a list out as a file Letterboxd's importer takes.
    ['POST', at('media/letterboxd/read'), async (c) => ({ json: await bringInLetterboxd(db, c.user.id, letterboxdFiles(c.body), false, c.clock) })],
    ['POST', at('media/letterboxd'), async (c) => ({ status: 201, json: await bringInLetterboxd(db, c.user.id, letterboxdFiles(c.body), true, c.clock) })],
    ['GET', at('media/lists/:id/letterboxd'), async (c) => ({ json: await letterboxdFile(db, c.user.id, c.id, c.clock, c.user.kind === 'kid') })],
    ['GET', at('media/lists/:id'), async (c) => ({ json: await lists(c).get(c.id) })],
    ['PUT', at('media/lists/:id'), async (c) => ({
      json: await lists(c).update(c.id, { ...(sent(c.body, 'name') ? { name: read.maybeText(c.body, 'name') } : {}), ...(sent(c.body, 'shared') ? { shared: read.yesNo(c.body, 'shared', false) } : {}) }),
    })],
    ['DELETE', at('media/lists/:id'), async (c) => (await lists(c).remove(c.id), { status: 204 })],
    // A thing to buy onto your own Wanted list, with a note (the price on its sign): the chat's Yes on a suggestion.
    ['POST', at('media/wanted'), async (c) => ({ status: 201, json: await lists(c).wish({ title: read.maybeText(c.body, 'title'), note: read.maybeText(c.body, 'note') }) })],
    ['POST', at('media/lists/:id/titles'), async (c) => ({
      status: 201,
      json: await lists(c).add(c.id, {
        media_id: read.maybeWhole(c.body, 'media_id'), type: read.maybeText(c.body, 'type'), title: read.maybeText(c.body, 'title'),
        creator: read.maybeText(c.body, 'creator'), year: read.maybeWhole(c.body, 'year'), note: read.maybeText(c.body, 'note'),
      }),
    })],
    ['POST', at('media/lists/:id/take'), async (c) => ({ json: await lists(c).take(c.id, needWhole(c.body, 'media_id')) })],
    ['POST', at('media/lists/:id/watched'), async (c) => ({ json: await lists(c).watched(c.id, needWhole(c.body, 'media_id'), read.text(c.body, 'day')) })],
    ['POST', at('media/lists/:id/move'), async (c) => ({ json: await lists(c).move(c.id, needWhole(c.body, 'media_id'), read.text(c.body, 'way') as 'up' | 'down') })],
    // What is checked out, by person, and who a copy can be checked out to.
    ['GET', at('media/out'), async (c) => ({ json: await shelf(c).checkedOut() })],
    ['GET', at('media/borrowers'), async (c) => ({ json: await shelf(c).borrowers() })],
    ['GET', at('media/barcode'), async (c) => ({ json: await shelf(c).findBarcode(c.query.get('code') ?? '') })],
    // Checking out a stack: one scan checks a copy out or puts it back, and the last thing done to a copy can be undone.
    ['POST', at('media/scan'), async (c) => ({ json: await shelf(c).scan(read.text(c.body, 'code'), { to: read.maybeText(c.body, 'to'), member_id: read.maybeWhole(c.body, 'member_id'), copy_id: read.maybeWhole(c.body, 'copy_id') }) })],
    ['POST', at('media/turns/:id/undo'), async (c) => ({ json: await shelf(c).undoTurn(c.id, read.text(c.body, 'was')) })],
    // Who had what before, and how many days until something checked out is due.
    ['GET', at('media/history'), async (c) => ({ json: await shelf(c).history() })],
    ['GET', at('media/loan-days'), async (c) => ({ json: await shelf(c).loanDays() })],
    ['PUT', at('media/loan-days'), async (c) => ({ json: await shelf(c).setLoanDays(needWhole(c.body, 'days')) })],
    // Mark several titles for grown-ups only, or take the mark off: { ids, on }. Adults only (kinds.ts keeps a kid out of this part).
    ['POST', at('media/grown-ups'), async (c) => ({ json: await shelf(c).setGrownUps(read.wholes(c.body, 'ids'), read.yesNo(c.body, 'on', true)) })],
    ['POST', at('media'), async (c) => {
      const copy = read.record(c.body, 'copy');
      return { status: 201, json: await shelf(c).create(titleFrom(c.body), Object.keys(copy).length ? copyFrom(copy) : null) };
    }],
    // The shelves view (core/ media.ts): every copy by place, in shelf order, and the ones with no place; move one up or down; put several on a shelf. Adults only (kinds.ts).
    ['GET', at('media/shelves'), async (c) => {
      const q = c.query.get('q');
      if ((q?.length ?? 0) > 100) throw notUnderstood('q');
      return { json: await shelf(c).shelves({ q }) };
    }],
    ['POST', at('media/shelves/:id/add'), async (c) => ({ json: await shelf(c).shelfAdd(c.id, read.wholes(c.body, 'copy_ids')) })],
    // Reading a shelf photo's spines (the photo goes to the person's model in assistantRoutes.ts; these never send anything): match them to copies, then save what the person approved.
    ['POST', at('media/shelves/:id/spines/match'), async (c) => ({
      json: await shelf(c).spineMatch(c.id, read.records(c.body, 'spines').map((r) => ({ title: read.maybeText(r, 'title') ?? '', creator: read.maybeText(r, 'creator'), format: read.maybeText(r, 'format'), type: read.maybeText(r, 'type'), column: read.maybeWhole(r, 'column'), lying: r.lying === true }))),
    })],
    ['POST', at('media/shelves/:id/spines'), async (c) => ({
      json: await shelf(c).spineSave(c.id, read.records(c.body, 'entries').map((r) => (read.maybeWhole(r, 'copy_id') !== null
        ? { copy_id: read.maybeWhole(r, 'copy_id')! }
        : { add: { title: read.text(r, 'title'), type: read.text(r, 'type'), format: read.text(r, 'format'), creator: read.maybeText(r, 'creator') } }))),
    })],
    ['POST', at('media/copies/:id/shelf-move'), async (c) => ({ json: await shelf(c).shelfMove(c.id, read.text(c.body, 'way')) })],
    ['GET', at('media/formats'), async (c) => ({ json: await shelf(c).formats(c.query.get('type') ?? 'other') })],
    ['GET', at('media/:id'), async (c) => ({ json: await shelf(c).get(c.id) })],
    ['GET', at('media/:id/history'), async (c) => ({ json: await shelf(c).history(c.id) })],
    ['PUT', at('media/:id'), async (c) => ({ json: await shelf(c).update(c.id, titleFrom(c.body)) })],
    ['DELETE', at('media/:id'), async (c) => (await shelf(c).remove(c.id), { status: 204 })],

    ['POST', at('media/:id/copies'), async (c) => ({ status: 201, json: await shelf(c).addCopy(c.id, copyFrom(c.body)) })],
    ['PUT', at('media/copies/:id'), async (c) => ({ json: await shelf(c).updateCopy(c.id, copyFrom(c.body)) })],
    // One tap: check a copy out to a household member (member_id) or a typed name (to), and back in.
    ['POST', at('media/copies/:id/check-out'), async (c) => ({ json: await shelf(c).checkOut(c.id, { to: read.maybeText(c.body, 'to'), member_id: read.maybeWhole(c.body, 'member_id'), on: read.maybeText(c.body, 'on') }) })],
    ['POST', at('media/copies/:id/check-in'), async (c) => ({ json: await shelf(c).checkIn(c.id) })],
    ['PUT', at('media/copies/:id/due'), async (c) => ({ json: await shelf(c).setDue(c.id, read.maybeText(c.body, 'due_on')) })],
    ['POST', at('media/copies/:id/move'), async (c) => ({ json: await shelf(c).moveCopy(c.id, read.maybeWhole(c.body, 'place_id')) })],
    ['GET', at('media/copies/:id/history'), async (c) => ({ json: await shelf(c).copyHistory(c.id) })],
    ['DELETE', at('media/copies/:id'), async (c) => ({ json: await shelf(c).removeCopy(c.id) })],

    // A list of books brought in at once (from Goodreads, a spreadsheet, or typed). Nothing is looked up. See bookList.ts.
    // With "any": true, a list of anything (films, music, games, books), with its columns told back. See bookList.ts.
    ['POST', at('media/list/read'), async (c) => {
      if (c.body.any === true) {
        const list = readMediaList(typeof c.body.text === 'string' ? c.body.text : '', read.maybeText(c.body, 'type') ?? 'film');
        return { json: { count: list.items.length, skipped: list.skipped, first: list.items.slice(0, 8), columns: list.columns, types: list.types, says_format: list.says_format, wanted: list.wanted } };
      }
      const { books, skipped } = readBookList(typeof c.body.text === 'string' ? c.body.text : '');
      return { json: { count: books.length, skipped, first: books.slice(0, 8), to_read: books.filter((b) => b.shelf === 'to-read').length, dated: books.filter((b) => b.read_on).length, says_format: books.filter((b) => b.format).length } };
    }],
    ['POST', at('media/list'), async (c) => ({
      status: 201,
      json: c.body.any === true
        ? await importMediaList(db, c.user.id, c.clock, readMediaList(typeof c.body.text === 'string' ? c.body.text : '', read.maybeText(c.body, 'type') ?? 'film').items, {
          format: read.maybeText(c.body, 'format'), otherwise: read.maybeText(c.body, 'otherwise'), wanted_as_wanted: read.yesNo(c.body, 'wanted_as_wanted', true),
        })
        : await importBookList(db, c.user.id, c.clock, readBookList(typeof c.body.text === 'string' ? c.body.text : '').books, {
        format: read.maybeText(c.body, 'format'), otherwise: read.maybeText(c.body, 'otherwise'),
        to_read_as_wanted: read.yesNo(c.body, 'to_read_as_wanted', true), log_read: read.yesNo(c.body, 'log_read', true),
      }),
    })],

    ['PUT', at('media/:id/stars'), async (c) => ({ json: await shelf(c).rate(c.id, read.maybeNumber(c.body, 'stars')) })],
    ['POST', at('media/:id/log'), async (c) => ({
      status: 201,
      json: await shelf(c).log(c.id, { day: read.text(c.body, 'day'), note: read.maybeText(c.body, 'note'), session_id: read.maybeWhole(c.body, 'session_id') }),
    })],
    ['DELETE', at('media/log/:id'), async (c) => (await shelf(c).removeLog(c.id), { status: 204 })],
  ];
}
