/**
 * Everything a signed-in person does, as addresses: the front page, the kitchen, things, projects, the
 * calendar, the collection, plans, shopping, mail, and the outside services each can turn on.
 *
 * Nothing here knows how a request arrived or who checked the sign-in. The server puts these behind its
 * front door (app.ts); the phone app hands the pages' requests straight to them (frontend/src/device). So
 * this file, and the ones it gathers, must run anywhere: no files, no network of their own, nothing from Node.
 * What reaches outside is handed in (`fetcher`, and the tools for each service), and is left out where
 * Life Is can't or shouldn't reach out.
 */
import { addDays, todayOf } from '../../core/src/small.ts';
import { Problem, quick, remembered, search, type SearchKind } from '../../core/src/index.ts';
import { busyLink, homeServices, householdAdult, manual } from '../../core/src/index.ts';
import { prep, type PrepStepInput } from '../../core/src/index.ts';
import { reminders, COVERS, EMAIL_SERVICE, NTFY_SERVICE, PUSH_SERVICE, type PushSender, type ReminderSettings } from '../../core/src/index.ts';
import { displayName, dontForget, features, home, life, mayChangeFeatures, lookups, MAX_THING_PHOTO, recipeFromWeb, recipeText, weather, BOOK_SERVICE, GROCERY_SERVICE, MANUAL_SERVICE, thingManual, RECIPE_WEB_SERVICE, TITLE_SERVICES, WEATHER_SERVICE, type Db, type Fetcher } from '../../core/src/index.ts';
import { FILM_SERVICE, fillFrom, TMDB_API, TMDB_IMAGES } from '../../core/src/lookups.ts';
import { connectionRoutes, type Reach } from './connectionRoutes.ts';
import type { AssistantTools } from '../../core/src/index.ts';
import { enjoyingRoutes } from './enjoyingRoutes.ts';
import { gardenRoutes } from './gardenRoutes.ts';
import { notUnderstood, queryNumber, read, Refusal, type Body, type Context, type Route } from './http.ts';
import { mailRoutes, type MailTools } from './mailRoutes.ts';
import { makingRoutes } from './makingRoutes.ts';
import { moneyRoutes } from './moneyRoutes.ts';
import { splitRoutes } from './splitRoutes.ts';
import { askAppRoutes } from './askAppRoutes.ts';
import { assistantRoutes } from './assistantRoutes.ts';
import { twoWeekRoutes } from './twoWeekRoutes.ts';
import { pausedRoutes } from './pausedRoutes.ts';
import { tickerRoutes } from './tickerRoutes.ts';
import { tvScreenRoutes } from './tvScreenRoutes.ts';
import { privacyRoutes } from './privacyRoutes.ts';
import { firstStepRoutes } from './firstStepRoutes.ts';
import { actionRoutes } from './actionRoutes.ts';
import { holidayRoutes } from './holidayRoutes.ts';
import { outdoorTripRoutes } from './outdoorTripRoutes.ts';
import { planRoutes } from './planRoutes.ts';
import { jottingRoutes } from './jottingRoutes.ts';
import { rememberRoutes } from './rememberRoutes.ts';
import { noteScanRoutes } from './noteScanRoutes.ts';
import { measureRoutes } from './measureRoutes.ts';
import { recordRoutes } from './recordRoutes.ts';
import { routineRoutes } from './routineRoutes.ts';
import { careRoutes } from './careRoutes.ts';
import { householdRoutes } from './householdRoutes.ts';
import { medicineRoutes } from './medicineRoutes.ts';
import { shoppingRoutes } from './shoppingRoutes.ts';
import { allergyRoutes } from './allergyRoutes.ts';
import { nextTripRoutes } from './nextTripRoutes.ts';
import { wishlistRoutes } from './wishlistRoutes.ts';
import { dayCounterRoutes } from './dayCounterRoutes.ts';
import { houseWishlistRoutes } from './houseWishlistRoutes.ts';
import { whatsNewRoutes } from './whatsNewRoutes.ts';
import { meterRoutes } from './meterRoutes.ts';
import { recallRoutes } from './recallRoutes.ts';
import { startRoutes } from './startRoutes.ts';
import { licenseRoutes } from './licenseRoutes.ts';
import { renterRoutes } from './renterRoutes.ts';
import { exportRoutes } from './exportRoutes.ts';
import { tagRoutes } from './tagRoutes.ts';
import { cookingModeRoutes } from './cookingModeRoutes.ts';
import { nutritionRoutes } from './nutritionRoutes.ts';
import { trashRoutes, withTrash } from './trashRoutes.ts';
import { webhookRoutes, withHooks } from './webhookRoutes.ts';

export type Outside = {
  /** How the weather and the barcode lookups are asked. Left out: they can't be turned on. */
  fetcher?: Fetcher;
  /** The weather is held back, whatever is saved: the phone app keeping things on the phone (Open-Meteo's free service is not for an app that is sold). */
  noWeather?: boolean;
  /** Film, music and game lookups are held back, whatever is saved: the phone app again (MusicBrainz's free service is not for an app that is sold). */
  noTitles?: boolean;
  /** Owner's manual lookups are held back, whatever is saved: the phone app again (the Internet Archive's terms are unclear for an app that is sold). A link already kept still shows. */
  noManuals?: boolean;
  /** How a media server is reached and its key locked. Left out: none can be connected. */
  reach?: Reach;
  mail?: MailTools;
  photos?: Reach;
  calendars?: Reach;
  bank?: Reach & { allowLocal?: boolean };
  /** How the assistant reaches a model (and locks its key), or the phone's own model. Left out: it can't be turned on. */
  assistant?: AssistantTools;
  /** How a browser is sent a reminder, and the key it checks them by. Left out: browsers can't be sent any. */
  push?: { publicKey: string; send: PushSender };
};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** ?cards=days,pantry: the Home cards on screen, so "Don't forget" does not repeat them. */
function shownCards(query: URLSearchParams): string[] {
  return (query.get('cards') ?? '').split(',').filter((key) => /^[a-z]{1,20}$/.test(key)).slice(0, 40);
}

/** A picture sent as base64 text, as the pages send them. Too large or damaged: refused. */
function pictureFrom(text: string): Uint8Array {
  if (text.length > MAX_THING_PHOTO * 1.4 || !BASE64.test(text)) throw new Refusal(400, 'That picture is too large to keep, or was damaged on the way');
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
}

/** What a page unpacked from a file of recipes: each thing found in it as JSON, and any entry that couldn't be opened. */
function recipeFileFrom(body: Body) {
  return {
    sources: read.records(body, 'sources').map((one) => {
      // A recipe's picture comes beside it, already shrunk by the page (`photo`); looking over only hears that there is one.
      const photo = read.maybeText(one, 'photo');
      return {
        name: read.maybeText(one, 'name') ?? 'A recipe', data: one.data, original: read.maybeText(one, 'original'),
        photo: photo && BASE64.test(photo) && photo.length <= MAX_THING_PHOTO * 1.4 ? pictureFrom(photo) : null,
        has_photo: one.has_photo === true,
      };
    }),
    unreadable: read.records(body, 'unreadable').map((one) => ({ name: read.maybeText(one, 'name') ?? 'A recipe', why: read.maybeText(one, 'why') ?? "It couldn't be opened" })),
  };
}

/** Prep steps a page sent: each with words, a rule (night_before, morning_of or hours_before), a time or a number of hours, and `remind` (false: shown, never sent). */
function stepsFrom(body: Body, name = 'steps'): PrepStepInput[] {
  return read.records(body, name).map((one) => ({
    words: read.text(one, 'words'), rule: read.text(one, 'rule') as PrepStepInput['rule'],
    at: read.maybeText(one, 'at'), hours: read.maybeWhole(one, 'hours'),
    ...(Object.hasOwn(one, 'remind') ? { remind: read.yesNo(one, 'remind') } : {}),
  }));
}

function recipeFrom(body: Body) {
  return {
    title: read.text(body, 'title'),
    description: read.maybeText(body, 'description'),
    servings: read.maybeNumber(body, 'servings'),
    prep_minutes: read.maybeWhole(body, 'prep_minutes'),
    cook_minutes: read.maybeWhole(body, 'cook_minutes'),
    source_url: read.maybeText(body, 'source_url'),
    ingredients_text: read.maybeText(body, 'ingredients_text'),
    steps_text: read.maybeText(body, 'steps_text'),
    notes: read.maybeText(body, 'notes'),
    tags: read.texts(body, 'tags'),
    original_text: read.maybeText(body, 'original_text'),
    // Stars and nutrition: left out, a recipe being changed keeps what it had; null clears.
    ...(Object.hasOwn(body, 'rating') ? { rating: read.maybeNumber(body, 'rating') } : {}),
    ...(Object.hasOwn(body, 'nutrition') ? { nutrition: read.maybeText(body, 'nutrition') } : {}),
    // Only used when a recipe is made: when it was first kept, its prep steps, and the aisles of its foods.
    added_on: read.maybeText(body, 'added_on'),
    ...(Object.hasOwn(body, 'prep') ? { prep: stepsFrom(body, 'prep') } : {}),
    ...(Object.hasOwn(body, 'aisles') ? { aisles: read.records(body, 'aisles').map((one) => ({ name: read.text(one, 'name'), aisle: read.text(one, 'aisle') })) } : {}),
    // What it's cooked in. Left out altogether, a recipe being changed keeps what it had.
    ...(Object.hasOwn(body, 'equipment') ? {
      equipment: read.records(body, 'equipment').map((one) => ({
        item_id: read.maybeWhole(one, 'item_id'), label: read.maybeText(one, 'label'), quantity: read.maybeNumber(one, 'quantity'), note: read.maybeText(one, 'note'),
      })),
    } : {}),
  };
}

/** Where TMDB and its pictures, and the Internet Archive, are asked. A walk-through can point them at a stand-in with TMDB_API, TMDB_IMAGES and ARCHIVE_API; nothing else changes them. */
const tmdbAddress = (name: 'TMDB_API' | 'TMDB_IMAGES' | 'ARCHIVE_API', real: string): string => {
  const set = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
  return set && /^https?:\/\//.test(set) ? set : real;
};

/** A number the request has to carry. */
const need = (value: number | null, name: string): number => value ?? (() => { throw notUnderstood(name); })();

/** A whole number the request has to carry. */
const mustWhole = (body: Body, name: string): number => read.maybeWhole(body, name) ?? (() => { throw notUnderstood(name); })();
/** What is being cooked: a planned meal, or a recipe, and for how many. */
const cookInput = (body: Body) => ({ meal_id: read.maybeWhole(body, 'meal_id'), recipe_id: read.maybeWhole(body, 'recipe_id'), servings: read.maybeNumber(body, 'servings') });

const maybeCount = (v: unknown): number | null => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

/** Who is asking, for canning and preserving: a kid sees no Things behind a batch, and a key uses only Things already linked there. */
const reachOf = (c: Context) => ({ things: c.user.kind === 'adult', linked: Boolean(c.viaKey) });

/**
 * Where a change can use up jars: the pantry and its batches, cooking a meal, and the meal plan. Only these send empty
 * jars and rings back to Things. Reading routes that happen to be a POST (a recipe from the web, an allergy check,
 * a note or book read, "cook/look") are not listed.
 */
const SETTLING_AFTER = ['^\\/api\\/kitchen\\/pantry', '^\\/api\\/kitchen\\/cook$', '^\\/api\\/kitchen\\/cook\\/undo$', '^\\/api\\/kitchen\\/plan'];

/**
 * After a signed-in adult changes one of those, empty jars and rings go back to Things for jars eaten. Looking never
 * moves them, and neither does an API key (a key's writes never change Things).
 */
function settling(routes: Route[]): Route[] {
  return routes.map((route) => {
    const [method, pattern, handler] = route;
    if (method === 'GET' || !SETTLING_AFTER.some((start) => pattern.source.startsWith(start))) return route;
    return [method, pattern, async (c: Context) => {
      const reply = await handler(c);
      if (c.user.kind === 'adult' && !c.viaKey) await c.kitchen.returnJars().catch(() => undefined);
      return reply;
    }];
  });
}

export function everydayRoutes(db: Db, options: Outside = {}): Route[] {
  const outside = options.fetcher;
  /** A person's profile with whether they may turn parts of Life Is on or off (only a person in charge), for the pages. */
  const withMay = async <T extends object>(c: Context, profile: T) => ({ ...profile, can_change_features: await mayChangeFeatures(db, c.user.id) });
  const skies = (c: Context) => weather(db, c.user.id, c.clock, outside, options.noWeather);
  // TMDB's key is locked with the same lock as the assistant's (or a media server's), and so is kept only where one of them is.
  const finder = (c: Context) => lookups(db, c.user.id, c.clock, outside, {
    sealer: options.assistant?.sealer ?? options.reach?.sealer, api: tmdbAddress('TMDB_API', TMDB_API), images: tmdbAddress('TMDB_IMAGES', TMDB_IMAGES), noTitles: options.noTitles, noManuals: options.noManuals,
  });
  const lookupState = async (c: Context) => ({ ...await finder(c).status(), service: BOOK_SERVICE, grocery_service: GROCERY_SERVICE, ...(options.noTitles ? {} : { title_services: TITLE_SERVICES }), film_service: FILM_SERVICE, ...(options.noManuals ? {} : { manual_service: MANUAL_SERVICE }) });
  // The owner's manual of one thing: found only from the thing, so a gun or ammunition can be refused.
  const manualState = async (c: Context, state: Awaited<ReturnType<ReturnType<typeof ownersManual>['get']>>) => {
    const { available, manuals: on } = await finder(c).status();
    return { json: { ...state, available: available && !options.noManuals, on, service: MANUAL_SERVICE } };
  };
  const ownersManual = (c: Context) => thingManual(db, c.user.id, c.clock, outside, { archive: tmdbAddress('ARCHIVE_API', MANUAL_SERVICE.site), noManuals: options.noManuals });
  const book = (c: Context) => manual(db, c.user.id, c.clock);
  const services = (c: Context) => homeServices(db, c.user.id, c.clock);
  const serviceFrom = (body: Body) => ({
    name: read.maybeText(body, 'name'), address: read.maybeText(body, 'address'), address_at: read.maybeText(body, 'address_at'),
    address2: read.maybeText(body, 'address2'), address2_at: read.maybeText(body, 'address2_at'), icon: read.maybeText(body, 'icon'), color: read.maybeText(body, 'color'),
    group: read.maybeText(body, 'group'), order: read.maybeWhole(body, 'order'), note: read.maybeText(body, 'note'), who: read.maybeText(body, 'who'),
    people: read.wholes(body, 'people'), guests: Object.hasOwn(body, 'guests') ? read.yesNo(body, 'guests') : false,
  });
  const entryFrom = (body: Body) => ({
    section: read.text(body, 'section'), title: read.text(body, 'title'), body: read.maybeText(body, 'body'), phone: read.maybeText(body, 'phone'),
    place_id: read.maybeWhole(body, 'place_id'), private: Object.hasOwn(body, 'private') ? read.yesNo(body, 'private') : false,
  });
  const remind = (c: Context) => reminders(db, c.user.id, c.clock, { fetcher: outside, mail: options.mail, push: options.push?.send });
  /** The settings, with what each way sends and whether this Life Is can use it. */
  const reminderState = async (c: Context) => {
    const mine = remind(c);
    const hasMail = Boolean(await db.get('SELECT 1 AS yes FROM mail_accounts WHERE owner_id = ?', [c.user.id]));
    return {
      settings: await mine.settings(),
      browsers: (await mine.browsers()).map((b) => ({ endpoint: b.endpoint, label: b.label })),
      can: { email: Boolean(options.mail) && hasMail, mail_available: Boolean(options.mail), ntfy: Boolean(outside), push: Boolean(options.push) },
      push_key: options.push?.publicKey ?? null,
      services: { email: EMAIL_SERVICE, ntfy: NTFY_SERVICE, push: PUSH_SERVICE },
    };
  };

  // Every delete of something kept goes through the trash first (trashRoutes.ts), and every change is told to the
  // webhooks that hear it (webhookRoutes.ts).
  return withHooks(db, outside, withTrash(db, settling([
    // What Life Is calls the person (their sign-in name stays as it is).
    ['GET', /^\/api\/account\/name$/, async (c) => ({ json: await displayName(db, c.user.id).get() })],
    ['PUT', /^\/api\/account\/name$/, async (c) => ({ json: await displayName(db, c.user.id).set(c.body.display_name) })],

    // The front page: what today holds, gathered from every section the person uses.
    ['GET', /^\/api\/home$/, async (c) => ({ json: await home(db, c.user.id, c.clock, outside, options.noWeather).summary() })],
    // What the quick buttons open (Shop, Cook, and the project open now).
    ['GET', /^\/api\/home\/quick$/, async (c) => ({ json: await quick(remembered(db), c.user.id, c.clock) })],
    ['GET', /^\/api\/home\/dont-forget$/, async (c) => ({ json: await dontForget(remembered(db), c.user.id, c.clock).lines(shownCards(c.query)) })],
    ['POST', /^\/api\/home\/dont-forget\/([a-z]{3,8}-\d{1,15})$/, async (c) => ({ json: await dontForget(db, c.user.id, c.clock).push(c.path.split('/').pop()!, read.text(c.body, 'action'), shownCards(c.query)) })],
    ['PUT', /^\/api\/home\/cards$/, async (c) => {
      if (!Array.isArray(c.body.hidden)) throw notUnderstood('hidden');
      // `order` left out keeps the saved order; `null` or [] goes back to the usual order.
      const order = Object.hasOwn(c.body, 'order') ? read.texts(c.body, 'order') : undefined;
      // `wide` left out (an older app) keeps the saved sizes; `null` goes back to the usual sizes.
      const wide = Object.hasOwn(c.body, 'wide') ? (c.body.wide === null ? null : read.texts(c.body, 'wide')) : undefined;
      return { json: await home(db, c.user.id, c.clock, outside, options.noWeather).saveCards(read.texts(c.body, 'hidden'), order, wide) };
    }],

    // The weather: an outside service, off until the person turns it on. See core/'s weather.ts for what it sends.
    ['GET', /^\/api\/weather$/, async (c) => ({ json: { ...await skies(c).status(), service: WEATHER_SERVICE } })],
    ['GET', /^\/api\/weather\/places$/, async (c) => ({ json: await skies(c).findPlaces(c.query.get('q') ?? '') })],
    ['PUT', /^\/api\/weather$/, async (c) => {
      const [latitude, longitude] = [read.maybeNumber(c.body, 'latitude'), read.maybeNumber(c.body, 'longitude')];
      if (latitude === null || longitude === null) throw notUnderstood('latitude');
      return { json: { ...await skies(c).turnOn({ name: read.text(c.body, 'name'), latitude, longitude, units: read.maybeText(c.body, 'units') }), service: WEATHER_SERVICE } };
    }],
    // Looking a book up from its barcode: an outside service too, off until turned on. See core/'s lookups.ts.
    ['GET', /^\/api\/lookups$/, async (c) => ({ json: await lookupState(c) })],
    ['PUT', /^\/api\/lookups$/, async (c) => {
      if (!['books', 'groceries', 'titles', 'films', 'forget_films_key', 'manuals'].some((k) => Object.hasOwn(c.body, k))) throw notUnderstood('books');
      if (Object.hasOwn(c.body, 'books')) await finder(c).setBooks(read.yesNo(c.body, 'books'));
      if (Object.hasOwn(c.body, 'groceries')) await finder(c).setGroceries(read.yesNo(c.body, 'groceries'));
      if (Object.hasOwn(c.body, 'titles')) await finder(c).setTitles(read.yesNo(c.body, 'titles'));
      if (Object.hasOwn(c.body, 'manuals')) await finder(c).setManuals(read.yesNo(c.body, 'manuals'));
      // TMDB: the key typed here is locked and kept, and never sent back to the page.
      if (Object.hasOwn(c.body, 'films')) await finder(c).setFilms(read.yesNo(c.body, 'films'), read.maybeText(c.body, 'films_key'));
      if (read.yesNo(c.body, 'forget_films_key', false)) await finder(c).forgetFilmsKey();
      return { json: await lookupState(c) };
    }],
    // The owner's manual of a thing, from the Internet Archive. See core/'s thingManual.ts and lookups.ts. Only `find` asks anything outside.
    ['GET', /^\/api\/things\/items\/(\d{1,15})\/manual$/, async (c) => manualState(c, await ownersManual(c).get(c.id))],
    ['GET', /^\/api\/things\/items\/(\d{1,15})\/manual\/find$/, async (c) => ({ json: await ownersManual(c).find(c.id, c.query.get('q') ?? '') })],
    ['PUT', /^\/api\/things\/items\/(\d{1,15})\/manual$/, async (c) => manualState(c, await ownersManual(c).keep(c.id, { id: read.text(c.body, 'id'), title: read.text(c.body, 'title') }))],
    ['DELETE', /^\/api\/things\/items\/(\d{1,15})\/manual$/, async (c) => manualState(c, await ownersManual(c).remove(c.id))],
    // Films and shows from TMDB, with the person's own key. See core/'s lookups.ts for what is sent.
    ['POST', /^\/api\/lookups\/films\/test$/, async (c) => ({ json: await finder(c).testFilms() })],
    ['GET', /^\/api\/lookups\/films\/search$/, async (c) => ({ json: { matches: await finder(c).searchFilms({ title: c.query.get('q') ?? '', year: maybeCount(c.query.get('year')), kind: c.query.get('kind') ?? 'film' }) } })],
    // A title chosen from the matches: its details, set against what the form already says (the person's own words stay unless `all`).
    ['POST', /^\/api\/lookups\/films\/pick$/, async (c) => {
      const found = await finder(c).filmDetails(read.text(c.body, 'kind'), read.text(c.body, 'id'));
      if (!found) return { json: { found: null } };
      const mine = read.record(c.body, 'current');
      const current = { title: typeof mine.title === 'string' ? mine.title.trim() : '', year: maybeCount(mine.year), creator: typeof mine.creator === 'string' ? mine.creator.trim() : '', minutes: maybeCount(mine.minutes),
        genres: Array.isArray(mine.genres) ? mine.genres.filter((g): g is string => typeof g === 'string' && g.trim() !== '') : [], summary: typeof mine.summary === 'string' ? mine.summary.trim() : '' };
      return { json: { found, ...fillFrom(current, found, read.yesNo(c.body, 'all', false)) } };
    }],
    ['GET', /^\/api\/lookups\/films\/poster$/, async (c) => {
      const picture = await finder(c).poster(c.query.get('path') ?? '', c.query.get('size') ?? 'w92');
      return { body: picture.bytes, headers: { 'Content-Type': picture.type, 'Cache-Control': 'private, max-age=86400' } };
    }],
    ['POST', /^\/api\/lookups\/films\/cover$/, async (c) => ({ json: await finder(c).keepPoster(read.maybeWhole(c.body, 'media_id') ?? (() => { throw notUnderstood('media_id'); })(), read.text(c.body, 'path')) })],
    ['GET', /^\/api\/lookups\/product$/, async (c) => ({ json: { product: await finder(c).product(c.query.get('code') ?? '') } })],
    ['GET', /^\/api\/lookups\/book$/, async (c) => ({ json: { book: await finder(c).book(c.query.get('code') ?? '') } })],
    ['GET', /^\/api\/lookups\/title$/, async (c) => ({ json: { title: await finder(c).title(c.query.get('code') ?? '') } })],
    ['POST', /^\/api\/weather\/(pause|resume)$/, async (c) => ({ json: { ...await (c.path.endsWith('resume') ? skies(c).resume() : skies(c).pause()), service: WEATHER_SERVICE } })],
    ['DELETE', /^\/api\/weather$/, async (c) => ({ json: { ...await skies(c).turnOff(), service: WEATHER_SERVICE } })],

    // The house manual, and the link it's shared by. See core/'s manual.ts.
    ['GET', /^\/api\/manual$/, async (c) => {
      if (c.user.kind === 'adult') return { json: await book(c).get() };
      // A kid or a helper reads the adult's manual, without the entries marked private and without the link it is shared by.
      const m = await manual(db, await householdAdult(db, c.user.id), c.clock).get();
      return { json: { ...m, sections: m.sections.map((sec) => ({ ...sec, ideas: [], entries: sec.entries.filter((e) => !e.private) })), share: { on: false, token: null, expires_on: null, pets: true } } };
    }],
    ['POST', /^\/api\/manual\/entries$/, async (c) => ({ status: 201, json: await book(c).addEntry(entryFrom(c.body)) })],
    ['PUT', /^\/api\/manual\/entries\/(\d{1,15})$/, async (c) => ({ json: await book(c).updateEntry(c.id, entryFrom(c.body)) })],
    ['DELETE', /^\/api\/manual\/entries\/(\d{1,15})$/, async (c) => ({ json: await book(c).removeEntry(c.id) })],
    ['PUT', /^\/api\/manual\/share$/, async (c) => ({ json: await book(c).shareFor(read.maybeWhole(c.body, 'days'), Object.hasOwn(c.body, 'pets') ? read.yesNo(c.body, 'pets') : true) })],
    ['PUT', /^\/api\/manual\/until$/, async (c) => ({ json: await book(c).setShowUntil(read.yesNo(c.body, 'on')) })],
    ['PUT', /^\/api\/manual\/credit$/, async (c) => ({ json: await book(c).setCredit(read.yesNo(c.body, 'on')) })],
    ['DELETE', /^\/api\/manual\/share$/, async (c) => ({ json: await book(c).stopSharing() })],
    // The busy-times link: a page of busy and free blocks only. See core/'s busy.ts.
    ['GET', /^\/api\/busy\/link$/, async (c) => ({ json: await busyLink(db, c.user.id, c.clock).get() })],
    ['PUT', /^\/api\/busy\/link$/, async (c) => ({ json: await busyLink(db, c.user.id, c.clock).shareFor(read.maybeWhole(c.body, 'days') ?? 0) })],
    ['PUT', /^\/api\/busy\/credit$/, async (c) => ({ json: await busyLink(db, c.user.id, c.clock).setCredit(read.yesNo(c.body, 'on')) })],
    ['DELETE', /^\/api\/busy\/link$/, async (c) => ({ json: await busyLink(db, c.user.id, c.clock).stopSharing() })],
    // Home services: links to programs at home. The person in charge keeps them; each person pins the ones they want on their Home page. See core/'s homeServices.ts.
    ['GET', /^\/api\/home-services$/, async (c) => ({ json: await services(c).list() })],
    ['POST', /^\/api\/home-services$/, async (c) => ({ status: 201, json: await services(c).create(serviceFrom(c.body)) })],
    ['PUT', /^\/api\/home-services\/(\d{1,15})$/, async (c) => ({ json: await services(c).update(c.id, serviceFrom(c.body)) })],
    ['DELETE', /^\/api\/home-services\/(\d{1,15})$/, async (c) => ({ json: await services(c).remove(c.id) })],
    ['PUT', /^\/api\/home-services\/(\d{1,15})\/pin$/, async (c) => ({ json: await services(c).pin(c.id) })],
    ['DELETE', /^\/api\/home-services\/(\d{1,15})\/pin$/, async (c) => ({ json: await services(c).unpin(c.id) })],

    // One search across everything the person keeps. See core/'s search.ts.
    ['GET', /^\/api\/search$/, async (c) => ({ json: await search(db, c.user.id, c.query.get('q') ?? '', (c.query.get('kind') || null) as SearchKind | null) })],

    // Reminders that reach you: a morning digest, sent only the ways the person turns on. See core/'s reminders.ts.
    ['GET', /^\/api\/reminders$/, async (c) => ({ json: await reminderState(c) })],
    ['PUT', /^\/api\/reminders$/, async (c) => {
      const b = c.body;
      const input: Partial<ReminderSettings> = {};
      if (Object.hasOwn(b, 'time')) input.time = read.text(b, 'time');
      if (Object.hasOwn(b, 'zone')) input.zone = read.maybeText(b, 'zone');
      for (const k of ['email', 'push', 'phone'] as const) if (Object.hasOwn(b, k)) input[k] = read.yesNo(b, k);
      if (Object.hasOwn(b, 'covers')) {
        const covers = read.record(b, 'covers');
        input.covers = Object.fromEntries(COVERS.filter((k) => typeof covers[k] === 'boolean').map((k) => [k, covers[k] as boolean])) as ReminderSettings['covers'];
      }
      if (Object.hasOwn(b, 'say')) {
        const say = read.record(b, 'say');
        input.say = { ...(typeof say.push === 'boolean' ? { push: say.push } : {}), ...(typeof say.phone === 'boolean' ? { phone: say.phone } : {}) } as ReminderSettings['say'];
      }
      if (Object.hasOwn(b, 'ntfy')) {
        const n = b.ntfy === null ? null : read.record(b, 'ntfy');
        input.ntfy = n === null ? null : { server: read.maybeText(n, 'server') ?? '', topic: read.maybeText(n, 'topic') ?? '', detail: read.maybeText(n, 'detail') === 'full' ? 'full' : 'count' };
      }
      await remind(c).save(input, c.origin);
      return { json: await reminderState(c) };
    }],
    // Prep reminders: "thaw the chicken the night before", kept on a recipe or on one planned meal. See core/'s prep.ts.
    ['GET', /^\/api\/prep\/recipes\/(\d{1,15})$/, async (c) => ({ json: await prep(db, c.user.id, c.clock).recipeSteps(c.id) })],
    ['PUT', /^\/api\/prep\/recipes\/(\d{1,15})$/, async (c) => ({ json: await prep(db, c.user.id, c.clock).setRecipeSteps(c.id, stepsFrom(c.body)) })],
    ['GET', /^\/api\/prep\/meals\/(\d{1,15})$/, async (c) => ({ json: await prep(db, c.user.id, c.clock).meal(c.id) })],
    ['PUT', /^\/api\/prep\/meals\/(\d{1,15})$/, async (c) => ({
      json: await prep(db, c.user.id, c.clock).setMeal(c.id, {
        ...(Object.hasOwn(c.body, 'eat_time') ? { eat_time: read.maybeText(c.body, 'eat_time') } : {}),
        ...(Object.hasOwn(c.body, 'steps') ? { steps: stepsFrom(c.body) } : {}),
      }),
    })],
    // What is coming: by the days the meals are eaten (the week page), or by the days the steps fall due (the front page, the phone).
    ['GET', /^\/api\/prep\/coming$/, async (c) => {
      const mine = prep(remembered(db), c.user.id, c.clock);
      const mealsFrom = c.query.get('meals_from');
      if (mealsFrom) return { json: await mine.forMeals(mealsFrom, addDays(mealsFrom, (queryNumber(c.query, 'days') ?? 7) - 1)) };
      const from = c.query.get('from') ?? todayOf(c.clock);
      return { json: await mine.due(from, addDays(from, (queryNumber(c.query, 'days') ?? 2) - 1)) };
    }],
    ['GET', /^\/api\/reminders\/digest$/, async (c) => {
      const ahead = Number(c.query.get('ahead') ?? 0);
      if (!Number.isInteger(ahead) || ahead < 1 || ahead > 7) return { json: await remind(c).digest() };
      // A later morning's (up to a week on), so the phone can have it waiting even if the app isn't opened till then.
      const later = Object.assign(() => c.clock(), { today: () => addDays(todayOf(c.clock), ahead) });
      return { json: await reminders(db, c.user.id, later, {}).digest() };
    }],
    ['POST', /^\/api\/reminders\/try$/, async (c) => {
      const channel = read.maybeText(c.body, 'channel');
      if (channel !== null && !['email', 'ntfy', 'push'].includes(channel)) throw notUnderstood('channel');
      const mine = remind(c);
      const d = await mine.digest();
      // A try always sends something, even on a quiet day, so the person sees it work.
      return { json: await mine.send(d, (channel ?? undefined) as 'email' | 'ntfy' | 'push' | undefined) };
    }],
    ['POST', /^\/api\/reminders\/browsers$/, async (c) => {
      const keys = read.record(c.body, 'keys');
      await remind(c).addBrowser({ endpoint: read.text(c.body, 'endpoint'), p256dh: read.text(keys, 'p256dh'), auth: read.text(keys, 'auth'), label: read.maybeText(c.body, 'label') });
      return { status: 201, json: await reminderState(c) };
    }],
    ['DELETE', /^\/api\/reminders\/browsers$/, async (c) => {
      await remind(c).removeBrowser(c.query.get('endpoint') ?? '');
      return { json: await reminderState(c) };
    }],

    // The sections the household has on or off. Everyone reads them (the menus follow them); only a person in charge changes them.
    ['GET', /^\/api\/features$/, async (c) => ({ json: await features(db, c.user.id).list() })],
    ['PUT', /^\/api\/features$/, async (c) => {
      if (!Array.isArray(c.body.off)) throw notUnderstood('off');
      await features(db, c.user.id).save(read.texts(c.body, 'off'));
      return { json: await withMay(c, await life(db, c.user.id, c.clock).getProfile()) };
    }],

    // What the person wants Life Is to look after: asked once, theirs to change.
    ['GET', /^\/api\/life$/, async (c) => ({ json: await withMay(c, await life(db, c.user.id, c.clock).getProfile()) })],
    ['PUT', /^\/api\/life$/, async (c) => {
      if (!Array.isArray(c.body.areas)) throw notUnderstood('areas');
      return { json: await withMay(c, await life(db, c.user.id, c.clock).saveProfile(read.texts(c.body, 'areas'))) };
    }],

    // ==================== THE KITCHEN ====================

    ['GET', /^\/api\/kitchen\/ingredients$/, async (c) => ({ json: await c.kitchen.listIngredients() })],
    ['PUT', /^\/api\/kitchen\/ingredients\/(\d{1,15})$/, async (c) =>
      ({ json: await c.kitchen.updateIngredient(c.id, { name: read.maybeText(c.body, 'name'), aisle: read.maybeText(c.body, 'aisle') }) })],

    // What is said about a food: its other names, what a cup of it weighs, whether it is ever bought. And the
    // pairs that look like one food under two names, with the answer to each ("same" or "keep apart").
    ['GET', /^\/api\/kitchen\/foods$/, async (c) => ({ json: await c.kitchen.foods() })],
    ['GET', /^\/api\/kitchen\/foods\/look-alikes$/, async (c) => ({ json: await c.kitchen.lookAlikes() })],
    ['GET', /^\/api\/kitchen\/foods\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.food(c.id) })],
    ['POST', /^\/api\/kitchen\/foods\/same$/, async (c) => ({ json: await c.kitchen.sayIsSame(mustWhole(c.body, 'from'), mustWhole(c.body, 'into')) })],
    ['POST', /^\/api\/kitchen\/foods\/apart$/, async (c) => (await c.kitchen.sayIsApart(mustWhole(c.body, 'a'), mustWhole(c.body, 'b')), { status: 204 })],
    ['POST', /^\/api\/kitchen\/foods\/(\d{1,15})\/names$/, async (c) => ({ status: 201, json: await c.kitchen.addName(c.id, read.text(c.body, 'name')) })],
    ['DELETE', /^\/api\/kitchen\/foods\/names\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.forgetName(c.id) })],
    ['PUT', /^\/api\/kitchen\/foods\/(\d{1,15})\/buying$/, async (c) => ({
      json: await c.kitchen.setBuying(c.id, {
        never_buy: Object.hasOwn(c.body, 'never_buy') ? read.yesNo(c.body, 'never_buy') : undefined,
        staple: Object.hasOwn(c.body, 'staple') ? read.yesNo(c.body, 'staple') : undefined,
      }),
    })],
    ['POST', /^\/api\/kitchen\/foods\/(\d{1,15})\/measures$/, async (c) => ({
      status: 201,
      json: await c.kitchen.saveMeasure(c.id, {
        unit: read.maybeText(c.body, 'unit'), equals_unit: read.maybeText(c.body, 'equals_unit'),
        quantity: read.maybeNumber(c.body, 'quantity') ?? (() => { throw notUnderstood('quantity'); })(),
      }),
    })],
    ['DELETE', /^\/api\/kitchen\/foods\/measures\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.deleteMeasure(c.id) })],

    ['GET', /^\/api\/kitchen\/recipes$/, async (c) => {
      const q = c.query.get('q');
      const tag = c.query.get('tag');
      if ((q?.length ?? 0) > 100) throw notUnderstood('q');
      if ((tag?.length ?? 0) > 40) throw notUnderstood('tag');
      return { json: await c.kitchen.listRecipes({ q, tag, starred: c.query.get('starred') === '1' }) };
    }],
    // A star on a recipe: "household" is the go-to everyone shares, "mine" is the person's own. Changing one follows the recipe rules (kinds.ts).
    ['PUT', /^\/api\/kitchen\/recipes\/(\d{1,15})\/star$/, async (c) => {
      const which = read.text(c.body, 'which');
      if (which !== 'household' && which !== 'mine') throw notUnderstood('which');
      return { json: await c.kitchen.setStar(c.id, which, read.yesNo(c.body, 'on')) };
    }],
    // Meals to suggest, only when asked: the household's go-tos first, then the person's own stars, then the rest.
    ['GET', /^\/api\/kitchen\/suggest-meals$/, async (c) => ({ json: await c.kitchen.suggestMeals(queryNumber(c.query, 'limit') ?? 8) })],
    ['POST', /^\/api\/kitchen\/recipes$/, async (c) => ({ status: 201, json: await c.kitchen.createRecipe(recipeFrom(c.body)) })],
    // A recipe read from text (typed, pasted, or read off a photo) or from a web page, given back as a draft
    // to look over. Nothing is saved by these two.
    ['POST', /^\/api\/kitchen\/recipes\/read$/, async (c) => ({ json: recipeText.readImport(read.text(c.body, 'text'))[0] })],
    ['POST', /^\/api\/kitchen\/recipes\/from-web$/, async (c) => ({ json: await recipeFromWeb(outside, read.text(c.body, 'url')) })],
    ['GET', /^\/api\/kitchen\/recipes\/from-web$/, async () => ({ json: { available: Boolean(outside), service: RECIPE_WEB_SERVICE } })],
    // Recipes from another app's file (Paprika, schema.org JSON, a Life Is export), unpacked by the page and sent as
    // JSON: looked over first (nothing kept), then brought in as one change. See recipeFiles.ts.
    ['POST', /^\/api\/kitchen\/recipes\/file\/read$/, async (c) => ({ json: await c.kitchen.lookOverRecipeFile(recipeFileFrom(c.body)) })],
    ['POST', /^\/api\/kitchen\/recipes\/file$/, async (c) => ({ status: 201, json: await c.kitchen.bringInRecipeFile(recipeFileFrom(c.body)) })],
    ['POST', /^\/api\/kitchen\/recipes\/import$/, async (c) => ({ status: 201, json: await c.kitchen.importRecipes(read.text(c.body, 'text')) })],
    ['GET', /^\/api\/kitchen\/recipes\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.getRecipe(c.id, queryNumber(c.query, 'servings')) })],
    ['PUT', /^\/api\/kitchen\/recipes\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.updateRecipe(c.id, recipeFrom(c.body)) })],
    ['DELETE', /^\/api\/kitchen\/recipes\/(\d{1,15})$/, async (c) => (await c.kitchen.deleteRecipe(c.id), { status: 204 })],
    // Can it be made from the pantry, and the days it was cooked ("Cooked it", with a short note).
    ['GET', /^\/api\/kitchen\/recipes\/(\d{1,15})\/can-make$/, async (c) => ({ json: await c.kitchen.canMake(c.id) })],
    ['POST', /^\/api\/kitchen\/recipes\/(\d{1,15})\/cooked$/, async (c) => ({ status: 201, json: await c.kitchen.cookedIt(c.id, read.maybeText(c.body, 'note')) })],
    ['DELETE', /^\/api\/kitchen\/cooked\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.removeCooked(c.id) })],
    // A recipe's picture, sent as base64 text in "data" the way a thing's photo is.
    ['PUT', /^\/api\/kitchen\/recipes\/(\d{1,15})\/photo$/, async (c) => ({ json: await c.kitchen.setPhoto(c.id, pictureFrom(read.text(c.body, 'data'))) })],
    ['DELETE', /^\/api\/kitchen\/recipes\/(\d{1,15})\/photo$/, async (c) => ({ json: await c.kitchen.removePhoto(c.id) })],
    ['GET', /^\/api\/kitchen\/recipes\/(\d{1,15})\/photo$/, async (c) => {
      const photo = await c.kitchen.photo(c.id);
      if (!photo) return { status: 404, json: { detail: 'Not found' } };
      return { body: photo.bytes, headers: { 'Content-Type': photo.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } };
    }],

    ['GET', /^\/api\/kitchen\/pantry$/, async (c) => ({ json: await c.kitchen.listPantry(c.query.get('look') !== '1') })], // ?look=1: another page only looks, so nothing is made
    ['PUT', /^\/api\/kitchen\/pantry$/, async (c) => ({
      json: await c.kitchen.savePantry({
        name: read.text(c.body, 'name'), quantity: read.maybeNumber(c.body, 'quantity'), unit: read.maybeText(c.body, 'unit'),
        ...(Object.hasOwn(c.body, 'location') ? { location: read.maybeText(c.body, 'location') } : {}), ...(Object.hasOwn(c.body, 'place_id') ? { place_id: read.maybeNumber(c.body, 'place_id') } : {}), expires_on: read.maybeText(c.body, 'expires_on'), low_at: read.maybeNumber(c.body, 'low_at'),
        ...(Object.hasOwn(c.body, 'frozen_on') ? { frozen_on: read.maybeText(c.body, 'frozen_on') } : {}),
      }),
    })],
    // Batches: a food is split only when the person asks. Move out of a freezer into a fridge place is thawing.
    ['POST', /^\/api\/kitchen\/pantry\/(\d{1,15})\/split$/, async (c) => ({ json: await c.kitchen.splitBatch(c.id, { batch_id: read.maybeNumber(c.body, 'batch_id'), quantity: need(read.maybeNumber(c.body, 'quantity'), 'quantity') }) })],
    ['POST', /^\/api\/kitchen\/pantry\/(\d{1,15})\/move$/, async (c) => ({ json: await c.kitchen.moveBatch(c.id, { batch_id: read.maybeNumber(c.body, 'batch_id'), quantity: read.maybeNumber(c.body, 'quantity'), place_id: need(read.maybeNumber(c.body, 'place_id'), 'place_id') }) })],
    ['POST', /^\/api\/kitchen\/pantry\/(\d{1,15})\/opened$/, async (c) => ({ json: await c.kitchen.openBatch(c.id, { batch_id: read.maybeNumber(c.body, 'batch_id'), quantity: read.maybeNumber(c.body, 'quantity'), ...(Object.hasOwn(c.body, 'expires_on') ? { expires_on: read.maybeText(c.body, 'expires_on') } : {}) }) })],
    ['POST', /^\/api\/kitchen\/pantry\/(\d{1,15})\/batch$/, async (c) => ({ json: await c.kitchen.changeBatch(c.id, { batch_id: read.maybeNumber(c.body, 'batch_id'), ...(Object.hasOwn(c.body, 'quantity') ? { quantity: read.maybeNumber(c.body, 'quantity') } : {}), ...(Object.hasOwn(c.body, 'expires_on') ? { expires_on: read.maybeText(c.body, 'expires_on') } : {}) }) })],
    ['DELETE', /^\/api\/kitchen\/pantry\/(\d{1,15})$/, async (c) => (await c.kitchen.deletePantry(c.id), { status: 204 })],
    // Canning and preserving: the log of batches put up, whose jars are pantry food. A kid looks (GET), an adult changes.
    ['GET', /^\/api\/kitchen\/pantry\/preserving$/, async (c) => ({ json: await c.kitchen.preserving(reachOf(c)) })],
    ['POST', /^\/api\/kitchen\/pantry\/preserving$/, async (c) => ({
      status: 201,
      json: await c.kitchen.putUp({
        what: read.text(c.body, 'what'), method: read.text(c.body, 'method'), source: read.maybeText(c.body, 'source'), made_on: read.maybeText(c.body, 'made_on'),
        count: need(read.maybeNumber(c.body, 'count'), 'count'), unit: read.maybeText(c.body, 'unit'), size: read.maybeText(c.body, 'size'), note: read.maybeText(c.body, 'note'),
        use_by: read.maybeText(c.body, 'use_by'), place_id: read.maybeNumber(c.body, 'place_id'),
        used: c.body.used && typeof c.body.used === 'object' && !Array.isArray(c.body.used)
          ? { size: read.text(c.body.used as Body, 'size'), jars: read.maybeWhole(c.body.used as Body, 'jars'), lids: read.maybeWhole(c.body.used as Body, 'lids'), rings: read.maybeWhole(c.body.used as Body, 'rings') } : null,
        gear_id: read.maybeNumber(c.body, 'gear_id'),
      }, reachOf(c)),
    })],
    // Jars, lids and rings as things: the sizes set up, and "We opened one" on a batch (one jar used from its pantry line).
    ['POST', /^\/api\/kitchen\/pantry\/preserving\/supplies$/, async (c) => {
      const pick = (name: string) => {
        const v = c.body[name];
        if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
        const o = v as Body;
        return { item_id: read.maybeNumber(o, 'item_id'), make: read.maybeWhole(o, 'make'), low_at: read.maybeNumber(o, 'low_at') };
      };
      return { status: 201, json: await c.kitchen.addSupply({ size: read.text(c.body, 'size'), jar: pick('jar'), lid: pick('lid'), ring: pick('ring') }, reachOf(c)) };
    }],
    ['DELETE', /^\/api\/kitchen\/pantry\/preserving\/supplies\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.removeSupply(c.id) })],
    ['GET', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.batch(c.id, reachOf(c)) })],
    ['POST', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})\/open-one$/, async (c) => ({ json: await c.kitchen.openOne(c.id) })],
    ['POST', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})\/seal$/, async (c) => ({ json: await c.kitchen.sealCheck(c.id, { unsealed: read.maybeNumber(c.body, 'unsealed') }) })],
    ['PUT', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})$/, async (c) => ({
      json: await c.kitchen.change(c.id, {
        ...(Object.hasOwn(c.body, 'what') ? { what: read.text(c.body, 'what') } : {}), ...(Object.hasOwn(c.body, 'method') ? { method: read.text(c.body, 'method') } : {}),
        ...(Object.hasOwn(c.body, 'source') ? { source: read.maybeText(c.body, 'source') } : {}), ...(Object.hasOwn(c.body, 'made_on') ? { made_on: read.maybeText(c.body, 'made_on') } : {}),
        ...(Object.hasOwn(c.body, 'size') ? { size: read.maybeText(c.body, 'size') } : {}), ...(Object.hasOwn(c.body, 'note') ? { note: read.maybeText(c.body, 'note') } : {}),
        ...(Object.hasOwn(c.body, 'gear_id') ? { gear_id: read.maybeNumber(c.body, 'gear_id') } : {}),
      }, reachOf(c)),
    })],
    // Deleting a batch goes to the trash (trashRoutes.ts) and never touches the jars in the pantry.
    ['DELETE', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})$/, async (c) => (await c.kitchen.deleteBatch(c.id), { status: 204 })],
    ['POST', /^\/api\/kitchen\/pantry\/preserving\/(\d{1,15})\/next-year$/, async (c) => ({ json: await c.kitchen.nextYearNote(c.id, read.maybeText(c.body, 'note')) })],
    // Leftovers: cooked food kept a few days. Saved after cooking or by hand; closed as ate it, used it or tossed it.
    ['GET', /^\/api\/kitchen\/leftovers$/, async (c) => ({ json: await c.kitchen.listLeftovers() })],
    ['POST', /^\/api\/kitchen\/leftovers$/, async (c) => ({
      status: 201,
      json: await c.kitchen.addLeftover({
        label: read.maybeText(c.body, 'label'), recipe_id: read.maybeWhole(c.body, 'recipe_id'), portions: read.maybeNumber(c.body, 'portions'),
        made_on: read.maybeText(c.body, 'made_on'), keep_days: read.maybeWhole(c.body, 'keep_days'), eat_by: read.maybeText(c.body, 'eat_by'),
        place_id: read.maybeWhole(c.body, 'place_id'), as_food: read.yesNo(c.body, 'as_food', false),
        food_name: read.maybeText(c.body, 'food_name'), food_quantity: read.maybeNumber(c.body, 'food_quantity'), food_unit: read.maybeText(c.body, 'food_unit'),
      }),
    })],
    ['PUT', /^\/api\/kitchen\/leftovers\/(\d{1,15})$/, async (c) => ({
      json: await c.kitchen.changeLeftover(c.id, {
        ...(Object.hasOwn(c.body, 'label') ? { label: read.maybeText(c.body, 'label') } : {}),
        ...(Object.hasOwn(c.body, 'portions') ? { portions: read.maybeNumber(c.body, 'portions') } : {}),
        ...(Object.hasOwn(c.body, 'eat_by') ? { eat_by: read.maybeText(c.body, 'eat_by') } : {}),
        ...(Object.hasOwn(c.body, 'keep_days') ? { keep_days: read.maybeWhole(c.body, 'keep_days') } : {}),
        ...(Object.hasOwn(c.body, 'place_id') ? { place_id: read.maybeWhole(c.body, 'place_id') } : {}),
      }),
    })],
    ['POST', /^\/api\/kitchen\/leftovers\/(\d{1,15})\/close$/, async (c) => ({ json: await c.kitchen.closeLeftover(c.id, read.text(c.body, 'outcome')) })],
    ['DELETE', /^\/api\/kitchen\/leftovers\/(\d{1,15})$/, async (c) => (await c.kitchen.deleteLeftover(c.id), { status: 204 })],

    ['GET', /^\/api\/kitchen\/plan$/, async (c) => {
      const start = c.query.get('start');
      if (!start) throw notUnderstood('start');
      return { json: await c.kitchen.listPlan(start, queryNumber(c.query, 'days') ?? 7) };
    }],
    ['GET', /^\/api\/kitchen\/equipment$/, async (c) => {
      const start = c.query.get('start');
      if (!start) throw notUnderstood('start');
      return { json: await c.kitchen.equipmentCheck(start, queryNumber(c.query, 'days') ?? 7) };
    }],
    ['POST', /^\/api\/kitchen\/plan$/, async (c) => ({
      status: 201,
      json: await c.kitchen.addPlan({
        day: read.text(c.body, 'day'), meal: read.maybeText(c.body, 'meal') ?? 'dinner', recipe_id: read.maybeWhole(c.body, 'recipe_id'),
        title: read.maybeText(c.body, 'title'), servings: read.maybeNumber(c.body, 'servings'),
        meal_name_id: read.maybeWhole(c.body, 'meal_name_id'), any_time: read.yesNo(c.body, 'any_time', false), leftover: read.yesNo(c.body, 'leftover', false), note: read.maybeText(c.body, 'note'),
        leftover_id: read.maybeWhole(c.body, 'leftover_id'),
      }),
    })],
    // Change one planned meal: only what is sent changes (null clears a meal name, a note or the servings).
    ['PUT', /^\/api\/kitchen\/plan\/(\d{1,15})$/, async (c) => ({
      json: await c.kitchen.updatePlan(c.id, {
        ...(Object.hasOwn(c.body, 'day') ? { day: read.text(c.body, 'day') } : {}),
        ...(Object.hasOwn(c.body, 'meal') ? { meal: read.text(c.body, 'meal') } : {}),
        ...(Object.hasOwn(c.body, 'meal_name_id') ? { meal_name_id: read.maybeWhole(c.body, 'meal_name_id') } : {}),
        ...(Object.hasOwn(c.body, 'any_time') ? { any_time: read.yesNo(c.body, 'any_time') } : {}),
        ...(Object.hasOwn(c.body, 'leftover') ? { leftover: read.yesNo(c.body, 'leftover') } : {}),
        ...(Object.hasOwn(c.body, 'note') ? { note: read.maybeText(c.body, 'note') } : {}),
        ...(Object.hasOwn(c.body, 'servings') ? { servings: read.maybeNumber(c.body, 'servings') } : {}),
        ...(Object.hasOwn(c.body, 'title') ? { title: read.maybeText(c.body, 'title') } : {}),
      }),
    })],
    ['DELETE', /^\/api\/kitchen\/plan\/(\d{1,15})$/, async (c) => (await c.kitchen.deletePlan(c.id), { status: 204 })],
    ['POST', /^\/api\/kitchen\/plan\/(\d{1,15})\/cooked$/, async (c) => ({ json: await c.kitchen.cooked(c.id) })],
    // The look before the list is made: every food the week needs, and where it stands. Nothing is changed.
    ['GET', /^\/api\/kitchen\/plan\/needs$/, async (c) => ({ json: await c.kitchen.planNeeds(c.query.get('start') ?? '', queryNumber(c.query, 'days') ?? 7, tripOf(c.query.get('trip'))) })],
    // Cooking a planned meal or any recipe: the look first, then the cooking, and taking it back.
    ['POST', /^\/api\/kitchen\/cook\/look$/, async (c) => ({ json: await c.kitchen.cookPreview(cookInput(c.body)) })],
    ['POST', /^\/api\/kitchen\/cook$/, async (c) => ({
      json: await c.kitchen.cook({
        ...cookInput(c.body),
        takes: Object.hasOwn(c.body, 'takes') ? read.records(c.body, 'takes').map((one) => ({
          ingredient_id: mustWhole(one, 'ingredient_id'), quantity: read.maybeNumber(one, 'quantity') ?? (() => { throw notUnderstood('quantity'); })(),
        })) : undefined,
      }),
    })],
    ['POST', /^\/api\/kitchen\/cook\/undo$/, async (c) => ({
      json: await c.kitchen.undoCook({
        meal_id: read.maybeWhole(c.body, 'meal_id'),
        taken: read.records(c.body, 'taken').map((one) => ({
          ingredient_id: mustWhole(one, 'ingredient_id'), name: read.maybeText(one, 'name') ?? '', unit: read.maybeText(one, 'unit'),
          quantity: read.maybeNumber(one, 'quantity') ?? (() => { throw notUnderstood('quantity'); })(),
          was: read.maybeNumber(one, 'was') ?? 0, was_about: read.yesNo(one, 'was_about', false),
        })),
      }),
    })],
    // Copying a week onto another, and week templates (kept with the person's settings).
    ['POST', /^\/api\/kitchen\/plan\/copy$/, async (c) => ({ json: await c.kitchen.copyWeek(read.text(c.body, 'from'), read.text(c.body, 'to'), read.maybeWhole(c.body, 'days') ?? 7) })],
    ['GET', /^\/api\/kitchen\/plan\/templates$/, async (c) => ({ json: await c.kitchen.listTemplates() })],
    ['POST', /^\/api\/kitchen\/plan\/templates$/, async (c) => ({ status: 201, json: await c.kitchen.saveTemplate(read.text(c.body, 'start'), read.text(c.body, 'name')) })],
    ['PUT', /^\/api\/kitchen\/plan\/templates\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.renameTemplate(c.id, read.text(c.body, 'name')) })],
    ['DELETE', /^\/api\/kitchen\/plan\/templates\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.deleteTemplate(c.id) })],
    ['POST', /^\/api\/kitchen\/plan\/templates\/(\d{1,15})\/use$/, async (c) => ({ json: await c.kitchen.useTemplate(c.id, read.text(c.body, 'start')) })],
    // The person's own meal names ("Meal prep") beside the four built-in meals, each with a time of day. Each answer is the whole list.
    ['GET', /^\/api\/kitchen\/meal-names$/, async (c) => ({ json: await c.kitchen.mealNames() })],
    ['POST', /^\/api\/kitchen\/meal-names$/, async (c) => ({ status: 201, json: await c.kitchen.addMealName({ name: read.text(c.body, 'name'), eat_time: read.text(c.body, 'eat_time') }) })],
    ['PUT', /^\/api\/kitchen\/meal-names\/(\d{1,15})$/, async (c) => ({
      json: await c.kitchen.updateMealName(c.id, {
        ...(Object.hasOwn(c.body, 'name') ? { name: read.maybeText(c.body, 'name') } : {}),
        ...(Object.hasOwn(c.body, 'eat_time') ? { eat_time: read.maybeText(c.body, 'eat_time') } : {}),
      }),
    })],
    ['DELETE', /^\/api\/kitchen\/meal-names\/(\d{1,15})$/, async (c) => ({ json: await c.kitchen.deleteMealName(c.id) })],
    // What else a MealBoard export holds (its recipes come in through the recipe file addresses): looked over first (nothing kept), then brought in as one change.
    ['POST', /^\/api\/kitchen\/mealboard\/read$/, async (c) => ({ json: await c.kitchen.lookOverMealBoard(c.body) })],
    ['POST', /^\/api\/kitchen\/mealboard$/, async (c) => ({ status: 201, json: await c.kitchen.bringInMealBoard(c.body) })],
    // Text pasted out of MealBoard's emails or messages, for anyone without its export file: looked over first (nothing kept), then its recipes kept as one change. Its grocery list goes through the pasted-list address.
    ['POST', /^\/api\/kitchen\/mealboard\/paste\/read$/, async (c) => ({ json: await c.kitchen.lookOverMealBoardPaste(read.text(c.body, 'text')) })],
    ['POST', /^\/api\/kitchen\/mealboard\/paste$/, async (c) => ({ status: 201, json: await c.kitchen.bringInMealBoardPaste(read.text(c.body, 'text'), read.wholes(c.body, 'leave')) })],
    // Names to offer while a food is typed: ?q=
    ['GET', /^\/api\/kitchen\/suggestions$/, async (c) => {
      const q = c.query.get('q') ?? '';
      if (q.length > 100) throw notUnderstood('q');
      return { json: await c.kitchen.suggestFoods(q) };
    }],
    // Recipes for what is about to run out, and putting something scanned in the pantry.
    ['GET', /^\/api\/kitchen\/use-it-up$/, async (c) => ({ json: await c.kitchen.useItUp(queryNumber(c.query, 'days') ?? 5) })],
    ['GET', /^\/api\/kitchen\/pantry\/scan$/, async (c) => ({ json: await c.kitchen.scanForPantry(c.query.get('code') ?? '') })],
    ['POST', /^\/api\/kitchen\/pantry\/scan$/, async (c) => ({
      json: await c.kitchen.addScanned({
        code: read.text(c.body, 'code'), quantity: Object.hasOwn(c.body, 'quantity') ? read.maybeNumber(c.body, 'quantity') : undefined, unit: read.maybeText(c.body, 'unit'),
        ingredient_id: read.maybeWhole(c.body, 'ingredient_id'), name: read.maybeText(c.body, 'name'), product: read.maybeText(c.body, 'product'), size: read.maybeText(c.body, 'size'),
        needs_name: Object.hasOwn(c.body, 'needs_name') ? read.yesNo(c.body, 'needs_name') : undefined,
        place_id: read.maybeWhole(c.body, 'place_id'),
      }),
    })],
    // Putting something in a place: it goes in the pantry and is kept at that place.
    ['POST', /^\/api\/kitchen\/pantry\/put-in$/, async (c) => ({
      json: await c.kitchen.putIn({ name: read.text(c.body, 'name'), quantity: read.maybeNumber(c.body, 'quantity'), unit: read.maybeText(c.body, 'unit'), place_id: read.maybeWhole(c.body, 'place_id'), said: read.maybeText(c.body, 'said') }),
    })],
    // A store receipt's lines: which are food, which are put away already, and where the pantry keeps each.
    ['POST', /^\/api\/kitchen\/pantry\/receipt-look$/, async (c) => ({
      json: await c.kitchen.receiptLook(read.records(c.body, 'lines').map((one) => ({ text: read.text(one, 'text'), quantity: read.maybeNumber(one, 'quantity') }))),
    })],

    // Taking back what one scan put in: the same amount comes off, and the item stays.
    ['POST', /^\/api\/kitchen\/pantry\/scan\/undo$/, async (c) => ({
      json: await c.kitchen.takeBackScanned({
        ingredient_id: read.maybeWhole(c.body, 'ingredient_id') ?? (() => { throw notUnderstood('ingredient_id'); })(),
        quantity: read.maybeNumber(c.body, 'quantity'), unit: read.maybeText(c.body, 'unit'), was_new: read.yesNo(c.body, 'was_new', false),
      }),
    })],

    // What the pantry already has of what is on the list (in date, not marked low), for the note "You have 2 cups at home".
    ['GET', /^\/api\/kitchen\/grocery\/at-home$/, async (c) => ({ json: await c.kitchen.atHome() })],
    ['GET', /^\/api\/kitchen\/grocery\/have$/, async (c) => ({ json: await c.kitchen.haveAtHome(c.query.get('name') ?? '') })],
    ['POST', /^\/api\/kitchen\/grocery\/(\d{1,15})\/have-ok$/, async (c) => (await c.kitchen.dismissAtHome(c.id), { status: 204 })],
    // Which planned meals need each line, and the lines that look left over (no meal needs them now, or old). Nothing is changed.
    ['GET', /^\/api\/kitchen\/grocery\/needs$/, async (c) => ({ json: await c.kitchen.groceryNeeds() })],
    ['POST', /^\/api\/kitchen\/grocery\/(\d{1,15})\/keep$/, async (c) => ({ json: await c.kitchen.keepGrocery(c.id) })],
    ['GET', /^\/api\/kitchen\/grocery$/, async (c) => ({ json: await c.kitchen.listGrocery() })],
    ['POST', /^\/api\/kitchen\/grocery$/, async (c) => ({
      status: 201,
      json: await c.kitchen.addGrocery({ label: read.text(c.body, 'label'), quantity: read.maybeNumber(c.body, 'quantity'), unit: read.maybeText(c.body, 'unit') }),
    })],
    // One line for something to buy that is not food (batteries), added only when it is not already on the list.
    ['POST', /^\/api\/kitchen\/grocery\/once$/, async (c) => ({ status: 201, json: await c.kitchen.addGroceryOnce({ label: read.text(c.body, 'label'), quantity: read.maybeWhole(c.body, 'quantity'), note: read.maybeText(c.body, 'note') }) })],
    // A list pasted in: looked over (nothing added), then added line by line as if typed.
    ['POST', /^\/api\/kitchen\/grocery\/paste\/read$/, async (c) => ({ json: await c.kitchen.lookOverGroceries(read.text(c.body, 'text')) })],
    ['POST', /^\/api\/kitchen\/grocery\/paste$/, async (c) => ({ status: 201, json: await c.kitchen.addGroceries(read.texts(c.body, 'lines')) })],
    ['POST', /^\/api\/kitchen\/grocery\/from-plan$/, async (c) =>
      ({
        json: await c.kitchen.groceryFromPlan(read.text(c.body, 'start'), read.maybeWhole(c.body, 'days') ?? 7, {
          // What the person changed in the look: foods to leave off, and foods to buy anyway.
          leave: Object.hasOwn(c.body, 'leave') ? read.wholes(c.body, 'leave') : undefined,
          add: Object.hasOwn(c.body, 'add') ? read.wholes(c.body, 'add') : undefined,
          trip: tripOf(read.maybeText(c.body, 'trip')),
        }),
      })],
    // Ticking off, with what went into the pantry said back. `bought` is what was really bought, when the person says.
    ['POST', /^\/api\/kitchen\/grocery\/(\d{1,15})\/check-off$/, async (c) => ({
      json: await c.kitchen.checkOff(c.id, {
        done: read.yesNo(c.body, 'done'), put_away: read.yesNo(c.body, 'put_away', true),
        bought: Object.hasOwn(c.body, 'bought') && c.body.bought !== null
          ? { quantity: read.maybeNumber(read.record(c.body, 'bought'), 'quantity'), unit: read.maybeText(read.record(c.body, 'bought'), 'unit') } : undefined,
      }),
    })],
    ['POST', /^\/api\/kitchen\/grocery\/clear-done$/, async (c) => ({ json: await c.kitchen.clearDone() })],
    ['POST', /^\/api\/kitchen\/grocery\/from-pantry-low$/, async (c) => ({ json: await c.kitchen.groceryFromLow() })],
    ['POST', /^\/api\/kitchen\/grocery\/(\d{1,15})\/tick$/, async (c) =>
      ({ json: await c.kitchen.tickGrocery(c.id, { done: read.yesNo(c.body, 'done'), put_away: read.yesNo(c.body, 'put_away', true) }) })],
    ['DELETE', /^\/api\/kitchen\/grocery\/(\d{1,15})$/, async (c) => (await c.kitchen.deleteGrocery(c.id), { status: 204 })],

    ...nextTripRoutes(db),
    ...wishlistRoutes(db),
    ...houseWishlistRoutes(db),
    ...dayCounterRoutes(db),
    ...whatsNewRoutes(db),
    ...meterRoutes(db),
    ...makingRoutes(db, options.photos),
    ...moneyRoutes(db, options.bank),
    ...splitRoutes(db),
    ...assistantRoutes(db, options.assistant),
    ...askAppRoutes(db),
    ...twoWeekRoutes(db),
    ...pausedRoutes(db),
    ...tickerRoutes(db),
    ...tvScreenRoutes(db),
    ...privacyRoutes(db),
    ...firstStepRoutes(db, options.assistant),
    ...actionRoutes(db),
    ...(options.reach ? connectionRoutes(db, options.reach) : []),
    ...enjoyingRoutes(db, options.calendars),
    ...mailRoutes(db, options.mail),
    ...holidayRoutes(db),
    ...outdoorTripRoutes(db),
    ...planRoutes(db, options.photos),
    ...gardenRoutes(db, { fetcher: outside, photos: options.photos, noWeather: options.noWeather }),
    ...shoppingRoutes(db),
    ...allergyRoutes(db),
    ...recallRoutes(db, outside),
    ...startRoutes(db),
    ...licenseRoutes(db),
    ...exportRoutes(db),
    ...tagRoutes(db),
    ...cookingModeRoutes(db),
    ...nutritionRoutes(db),
    ...routineRoutes(db),
    ...medicineRoutes(db),
    ...careRoutes(db),
    ...householdRoutes(db),
    ...measureRoutes(db),
    ...jottingRoutes(db),
    ...rememberRoutes(db),
    ...noteScanRoutes(),
    ...renterRoutes(db),
    ...recordRoutes(db),
    ...trashRoutes(db),
    ...webhookRoutes(db, outside),
  ])));
}

/** The shopping trip a grocery list is for: 'first' (the first trip of a two week plan) or, by default, 'all'. */
function tripOf(given: string | null | undefined): 'all' | 'first' {
  if (given == null || given === '' || given === 'all') return 'all';
  if (given === 'first') return 'first';
  throw new Problem(400, 'Unknown trip');
}
