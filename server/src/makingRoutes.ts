/**
 * The addresses for the things you keep (/api/things) and the projects that use them (/api/projects).
 * What they do is core/'s inventory.ts and projects.ts; this only reads what was sent and passes it on.
 */
import { importHomebox, inventory, roomMap, picker, pieces as piecesOf, thingLinks, sharedPhoto, sharedWithMe, lookOverHomebox, readHomebox, packing, pets, projects, upkeep, whatIsThis, MAX_PET_PHOTO, MAX_DOCUMENT, MAX_THING_PHOTO, STARTER_JOBS, type Db, type FieldInput, type FieldType, type JobInput, photoLibrary, routines, ROUTINE_STARTERS, MAX_PHOTO_BYTES, type Fetcher, type Sealer } from '../../core/src/index.ts';
import { notUnderstood, queryNumber, read, Refusal, type Body, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

const fieldFrom = (body: Body): FieldInput => ({
  name: read.text(body, 'name'), type: read.text(body, 'type') as FieldType, unit: read.maybeText(body, 'unit'), choices: read.texts(body, 'choices'),
});

/** A piece as sent: its name, how many, where it is kept, and (when sent) its state and how often it is replaced. */
const pieceFrom = (body: Body) => {
  const n = sent(body, 'every_n') ? read.maybeWhole(body, 'every_n') : undefined;
  return {
    name: read.text(body, 'name'), quantity: read.maybeWhole(body, 'quantity'), place: read.maybeText(body, 'place'),
    ...(sent(body, 'state') ? { state: read.text(body, 'state') } : {}),
    ...(n === undefined ? {} : { every: n === null ? null : { n, unit: read.text(body, 'every_unit') } }),
  };
};

const itemFrom = (body: Body) => ({
  name: read.text(body, 'name'), quantity: read.maybeNumber(body, 'quantity'), unit: read.maybeText(body, 'unit'),
  place_id: read.maybeWhole(body, 'place_id'), low_at: read.maybeNumber(body, 'low_at'), note: read.maybeText(body, 'note'),
  values: read.record(body, 'values'),
  // Left out: left as they are.
  ...(sent(body, 'barcode') ? { barcode: read.maybeText(body, 'barcode') } : {}),
  ...(sent(body, 'activities') ? { activities: read.texts(body, 'activities') } : {}),
  ...(sent(body, 'records') ? { records: recordsFrom(read.record(body, 'records')) } : {}),
  ...(sent(body, 'batteries') ? { batteries: body.batteries === null ? null : (r => ({ size: read.maybeText(r, 'size'), count: read.maybeWhole(r, 'count') }))(read.record(body, 'batteries')) } : {}),
  ...(sent(body, 'insured') ? { insured: read.yesNo(body, 'insured') } : {}),
  ...(sent(body, 'needs_name') ? { needs_name: read.yesNo(body, 'needs_name') } : {}),
  ...(sent(body, 'own_fields') ? { own_fields: read.records(body, 'own_fields').map((f) => ({ name: read.maybeText(f, 'name') ?? '', value: read.maybeText(f, 'value') ?? '' })) } : {}),
  // "Safe for": one entry for each use to say or change; a use left out stays as it is.
  ...(sent(body, 'safe_for') ? { safe_for: read.records(body, 'safe_for').map(safeFrom) } : {}),
});

/** One "safe for" answer as sent: the use, yes / no / unsure, and what goes with a yes. Core checks the combination. */
const safeFrom = (f: Body) => ({
  use: read.text(f, 'use'), answer: read.text(f, 'answer'), max_temp_f: read.maybeWhole(f, 'max_temp_f'),
  ...(sent(f, 'stoves') && f.stoves !== null ? { stoves: read.texts(f, 'stoves') } : {}), note: read.maybeText(f, 'note'),
});

/** A thing's home records as sent: only the fields that were sent, so the rest are left as they are. */
function recordsFrom(r: Body) {
  return {
    ...(sent(r, 'bought_on') ? { bought_on: read.maybeText(r, 'bought_on') } : {}),
    ...(sent(r, 'bought_at') ? { bought_at: read.maybeText(r, 'bought_at') } : {}),
    ...(sent(r, 'price_cents') ? { price_cents: read.maybeWhole(r, 'price_cents') } : {}),
    ...(sent(r, 'value_cents') ? { value_cents: read.maybeWhole(r, 'value_cents') } : {}),
    ...(sent(r, 'serial') ? { serial: read.maybeText(r, 'serial') } : {}),
    ...(sent(r, 'model') ? { model: read.maybeText(r, 'model') } : {}),
    ...(sent(r, 'warranty_until') ? { warranty_until: read.maybeText(r, 'warranty_until') } : {}),
  };
}

/** A photo or a paper sent as base64 text (the "data" field), as the pages send them. */
function photoFrom(body: Body, most = MAX_THING_PHOTO): Uint8Array {
  const text = read.text(body, 'data');
  if (text.length > most * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Refusal(400, 'That photo is too large to keep, or was damaged on the way');
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
}

/** What to leave out of the home inventory, from the address: rooms=3,7 (0 is "no place yet"), min_cents=50000, unvalued=0. */
function reportChoices(query: URLSearchParams) {
  const rooms = query.get('rooms');
  const ids = rooms === null || rooms === '' ? null : rooms.split(',').map(Number);
  if (ids && (ids.length > 200 || !ids.every((id) => Number.isInteger(id) && id >= 0))) throw notUnderstood('rooms');
  const least = queryNumber(query, 'min_cents');
  if (least !== null && !(Number.isInteger(least) && least >= 0)) throw notUnderstood('min_cents');
  return { rooms: ids, min_cents: least, unvalued: query.get('unvalued') !== '0', insured_only: query.get('insured') === '1', guns: query.get('guns') === '1' };
}

const placeFrom = (body: Body) => ({ name: read.text(body, 'name'), parent_id: read.maybeWhole(body, 'parent_id'), note: read.maybeText(body, 'note') });

const projectFrom = (body: Body) => ({
  name: read.text(body, 'name'), activity: read.maybeText(body, 'activity'), status: read.maybeText(body, 'status'),
  notes: read.maybeText(body, 'notes'), due_on: read.maybeText(body, 'due_on'),
});

const lineFrom = (body: Body) => ({
  item_id: read.maybeWhole(body, 'item_id'), label: read.maybeText(body, 'label'), quantity: read.maybeNumber(body, 'quantity'),
  unit: read.maybeText(body, 'unit'), note: read.maybeText(body, 'note'),
});

const costFrom = (body: Body) => ({
  ...(sent(body, 'label') ? { label: read.maybeText(body, 'label') } : {}),
  ...(sent(body, 'planned_cents') ? { planned_cents: read.maybeNumber(body, 'planned_cents') } : {}),
  ...(sent(body, 'actual_cents') ? { actual_cents: read.maybeNumber(body, 'actual_cents') } : {}),
  ...(sent(body, 'note') ? { note: read.maybeText(body, 'note') } : {}),
});

/** An upkeep job as sent. Tools and supplies left out are left as they are. */
function jobFrom(body: Body): JobInput {
  const supplies = sent(body, 'supplies') ? body.supplies : undefined;
  if (supplies !== undefined && !(Array.isArray(supplies) && supplies.every((x) => x && typeof x === 'object' && !Array.isArray(x)))) throw notUnderstood('supplies');
  const tools = sent(body, 'tools') ? body.tools : undefined;
  if (tools !== undefined && !(Array.isArray(tools) && tools.every((id) => Number.isInteger(id) && (id as number) > 0))) throw notUnderstood('tools');
  const last = sent(body, 'last_done') && body.last_done !== null ? read.record(body, 'last_done') : null;
  return {
    name: read.text(body, 'name'), activity: read.maybeText(body, 'activity'), item_id: read.maybeWhole(body, 'item_id'),
    every_n: read.maybeWhole(body, 'every_n'), every_unit: read.maybeText(body, 'every_unit'),
    every_reading: read.maybeNumber(body, 'every_reading'), reading_unit: read.maybeText(body, 'reading_unit'),
    first_due: read.maybeText(body, 'first_due'), assigned_to: read.maybeWhole(body, 'assigned_to'),
    steps: read.maybeText(body, 'steps'), note: read.maybeText(body, 'note'),
    ...(sent(body, 'kind') ? { kind: read.maybeText(body, 'kind') } : {}),
    ...(sent(body, 'amount_cents') ? { amount_cents: read.maybeWhole(body, 'amount_cents') } : {}),
    ...(sent(body, 'points') ? { points: read.maybeWhole(body, 'points') } : {}),
    ...(sent(body, 'autopay') ? { autopay: read.yesNo(body, 'autopay') } : {}),
    ...(sent(body, 'landlord') ? { landlord: read.yesNo(body, 'landlord') } : {}),
    ...(sent(body, 'pet_id') ? { pet_id: read.maybeWhole(body, 'pet_id') } : {}),
    ...(sent(body, 'assigned_member') ? { assigned_member: read.maybeWhole(body, 'assigned_member') } : {}),
    ...(sent(body, 'turns') ? { turns: body.turns === null ? null : read.texts(body, 'turns') } : {}),
    ...(tools !== undefined ? { tools: tools as number[] } : {}),
    ...(supplies !== undefined ? { supplies: (supplies as Body[]).map((x) => ({ item_id: read.maybeWhole(x, 'item_id') ?? 0, quantity: read.maybeNumber(x, 'quantity'), unit: read.maybeText(x, 'unit') })) } : {}),
    ...(last ? { last_done: { day: read.text(last, 'day'), reading: read.maybeNumber(last, 'reading') } } : {}),
  };
}

/** Whether a field was sent at all: left out means "leave it as it is", where null means "clear it". */
const sent = (body: Body, name: string) => Object.hasOwn(body, name);

export function makingRoutes(db: Db, tools?: { fetcher: Fetcher; sealer: Sealer }): Route[] {
  const things = (c: Context) => inventory(db, c.user.id, c.clock);
  const maps = (c: Context) => roomMap(db, c.user.id, c.clock);
  const making = (c: Context) => projects(db, c.user.id, c.clock);
  const library = (c: Context) => photoLibrary(db, c.user.id, c.clock, tools);
  const jobs = (c: Context) => upkeep(db, c.user.id, c.clock);
  /**
   * A ready-made set added. Cleaning also takes the rooms (how many of each, by key), and `tidy`: add the Daily tidy
   * routine too, for everyone in the household, unless a routine of that name is kept already.
   */
  async function addSet(c: Context) {
    const slug = read.text(c.body, 'slug');
    const rooms = sent(c.body, 'rooms') && c.body.rooms !== null ? read.record(c.body, 'rooms') : null;
    const counts = rooms ? Object.fromEntries(Object.entries(rooms).map(([k, v]) => { if (!Number.isInteger(v)) throw notUnderstood('rooms'); return [k, v as number]; })) : null;
    const added = await jobs(c).addSet(slug, sent(c.body, 'only') && c.body.only !== null ? read.texts(c.body, 'only') : null, counts);
    let tidy = false;
    if (slug === 'cleaning' && sent(c.body, 'tidy') && read.yesNo(c.body, 'tidy')) {
      const mine = routines(db, c.user.id, c.clock);
      if (!(await mine.starters()).find((s) => s.slug === 'daily-tidy')?.have) {
        const s = ROUTINE_STARTERS.find((x) => x.slug === 'daily-tidy')!;
        await mine.create({ name: s.name, cycle_length: s.cycle_length, for_user: null, for_member: null, for_pet: null, times: s.times });
        tidy = true;
      }
    }
    return { ...added, tidy };
  }
  const parts = (c: Context) => piecesOf(db, c.user.id, c.clock);
  const links = (c: Context) => thingLinks(db, c.user.id, c.clock);
  const animals = (c: Context) => pets(db, c.user.id, c.clock);
  const boxes = (c: Context) => packing(db, c.user.id, c.clock);
  const petFrom = (body: Body) => ({
    name: read.text(body, 'name'), species: read.maybeText(body, 'species'), breed: read.maybeText(body, 'breed'), born_on: read.maybeText(body, 'born_on'),
    microchip: read.maybeText(body, 'microchip'), vet_name: read.maybeText(body, 'vet_name'), vet_phone: read.maybeText(body, 'vet_phone'),
    food: read.maybeText(body, 'food'), note: read.maybeText(body, 'note'),
  });

  return [
    // ==================== THE THINGS YOU KEEP ====================

    ['GET', at('things/kinds'), async (c) => ({ json: await things(c).listKinds() })],
    ['POST', at('things/kinds'), async (c) => ({
      status: 201,
      json: await things(c).createKind({
        name: read.text(c.body, 'name'), icon: read.maybeText(c.body, 'icon'), unit: read.maybeText(c.body, 'unit'),
        activity: read.maybeText(c.body, 'activity'),
        ...(sent(c.body, 'safe_for') ? { safe_for: read.yesNo(c.body, 'safe_for') } : {}),
        fields: read.records(c.body, 'fields').map(fieldFrom),
      }),
    })],
    ['PUT', at('things/kinds/:id'), async (c) => ({
      json: await things(c).updateKind(c.id, {
        name: read.maybeText(c.body, 'name'),
        ...(sent(c.body, 'icon') ? { icon: read.maybeText(c.body, 'icon') } : {}),
        ...(sent(c.body, 'unit') ? { unit: read.maybeText(c.body, 'unit') } : {}),
        ...(sent(c.body, 'activity') ? { activity: read.maybeText(c.body, 'activity') } : {}),
        ...(sent(c.body, 'safe_for') ? { safe_for: read.yesNo(c.body, 'safe_for') } : {}),
      }),
    })],
    ['POST', at('things/kinds/:id/activity'), async (c) => ({ json: await things(c).applyKindActivity(c.id) })],
    ['DELETE', at('things/kinds/:id'), async (c) => ({ json: await things(c).deleteKind(c.id) })],
    ['POST', at('things/kinds/:id/fields'), async (c) => ({ status: 201, json: await things(c).addField(c.id, fieldFrom(c.body)) })],
    ['PUT', at('things/fields/:id'), async (c) => ({
      json: await things(c).updateField(c.id, {
        name: read.maybeText(c.body, 'name'),
        ...(sent(c.body, 'unit') ? { unit: read.maybeText(c.body, 'unit') } : {}),
        ...(sent(c.body, 'choices') ? { choices: read.texts(c.body, 'choices') } : {}),
        sort_order: read.maybeWhole(c.body, 'sort_order'),
      }),
    })],
    ['DELETE', at('things/fields/:id'), async (c) => ({ json: await things(c).deleteField(c.id) })],

    // The shared list of ready-made kinds, in one answer for the picker: groups, sections, kinds, what shows for this person, their own
    // kinds, the kinds of project and (with ?q=) the kinds that match, shown or not. See core/'s catalog.ts and catalogView.ts.
    ['GET', at('things/catalog'), async (c) => {
      const q = c.query.get('q');
      if ((q?.length ?? 0) > 100) throw notUnderstood('q');
      return { json: await picker(db, c.user.id, c.clock, q) };
    }],
    // Makes the person's kind for a ready-made one the first time it is used; asking again makes nothing. 201 when it was made, 200 when it was there.
    ['POST', at('things/catalog/make'), async (c) => {
      const made = await things(c).makeReady(read.text(c.body, 'key'));
      return { status: made.made ? 201 : 200, json: made };
    }],

    // HomeBox's CSV, looked over and then brought in. Read here, sent nowhere. See core/'s homebox.ts.
    ['POST', at('things/homebox/read'), async (c) => ({ json: await lookOverHomebox(db, c.user.id, readHomebox(read.text(c.body, 'text'))) })],
    ['POST', at('things/homebox'), async (c) => ({ status: 201, json: await importHomebox(db, c.user.id, c.clock, readHomebox(read.text(c.body, 'text'))) })],

    ['GET', at('things/places'), async (c) => ({ json: await things(c).listPlaces() })],
    ['GET', at('things/places/stickers'), async (c) => ({ json: await things(c).stickers() })],
    ['GET', at('things/places/sticker'), async (c) => ({ json: await things(c).placeForSticker(c.query.get('code') ?? '') })],
    ['POST', at('things/places'), async (c) => ({ status: 201, json: await things(c).createPlace(placeFrom(c.body)) })],
    ['PUT', at('things/places/:id'), async (c) => ({ json: await things(c).updatePlace(c.id, placeFrom(c.body)) })],
    ['DELETE', at('things/places/:id'), async (c) => ({ json: await things(c).deletePlace(c.id) })],

    // A room's map: its grid, where each spot sits on it, what is kept in a spot, and which spots hold what was searched for. See core/'s roomMap.ts.
    ['GET', at('things/places/:id/map'), async (c) => ({ json: await maps(c).get(c.id) })],
    ['PUT', at('things/places/:id/map'), async (c) => ({ json: sent(c.body, 'cols') && c.body.cols === null ? await maps(c).removeGrid(c.id) : await maps(c).setGrid(c.id, read.maybeWhole(c.body, 'cols') ?? NaN, read.maybeWhole(c.body, 'rows') ?? NaN) })],
    ['PUT', at('things/places/:id/map/spot'), async (c) => {
      const spot = read.maybeWhole(c.body, 'spot_id') ?? (() => { throw notUnderstood('spot_id'); })();
      if (sent(c.body, 'x') && c.body.x === null) return { json: await maps(c).clearSpot(c.id, spot) };
      const box = { x: read.maybeWhole(c.body, 'x') ?? NaN, y: read.maybeWhole(c.body, 'y') ?? NaN, w: read.maybeWhole(c.body, 'w') ?? NaN, h: read.maybeWhole(c.body, 'h') ?? NaN };
      return { json: await maps(c).placeSpot(c.id, spot, box) };
    }],
    ['GET', at('things/places/:id/map/spot'), async (c) => ({ json: await maps(c).spotContents(c.id, queryNumber(c.query, 'spot') ?? (() => { throw notUnderstood('spot'); })()) })],
    ['GET', at('things/places/:id/map/find'), async (c) => {
      const q = c.query.get('q') ?? '';
      if (q.length > 100) throw notUnderstood('q');
      // A key with only the Things part never gets Collection titles back.
      return { json: await maps(c).find(c.id, q, !c.viaKey) };
    }],
    ['GET', at('things/maps'), async (c) => ({ json: await maps(c).list() })],

    ['GET', at('things/items'), async (c) => {
      const q = c.query.get('q');
      if ((q?.length ?? 0) > 100) throw notUnderstood('q');
      return {
        json: await things(c).listItems({
          kind_id: queryNumber(c.query, 'kind_id'), place_id: queryNumber(c.query, 'place_id'), q, low: c.query.get('low') === '1', tag: queryNumber(c.query, 'tag'),
          gone: c.query.get('gone') === '1', guarded: c.query.get('guarded') === '1', needs_name: c.query.get('needs_name') === '1',
        }),
      };
    }],
    // Guns and ammunition: private to the person, and shared only with the people they pick. See core/'s inventory.ts.
    ['GET', at('things/collection'), async (c) => ({ json: await things(c).collectionThings() })],
    ['GET', at('things/guns'), async (c) => ({ json: await things(c).guns() })],
    ['GET', at('things/shared'), async (c) => ({ json: await sharedWithMe(db, c.user.id, c.clock) })],
    ['GET', at('things/shared/:id/photo'), async (c) => {
      const photo = await sharedPhoto(db, c.user.id, c.id);
      if (!photo) return { status: 404, json: { detail: 'Not found' } };
      return { body: photo.bytes, headers: { 'Content-Type': photo.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } };
    }],
    ['GET', at('things/shared/:id'), async (c) => {
      const one = (await sharedWithMe(db, c.user.id, c.clock, c.id))[0];
      if (!one) return { status: 404, json: { detail: 'Not found' } };
      return { json: one };
    }],
    // What is already owned under this exact name (any case): "Fill this place" and packing move it instead of adding a copy.
    ['GET', at('things/same-name'), async (c) => {
      const name = c.query.get('name') ?? '';
      if (!name.trim() || name.length > 200) throw notUnderstood('name');
      return { json: await things(c).namedLike(name) };
    }],
    ['GET', at('things/items/:id/sharing'), async (c) => ({ json: await things(c).sharing(c.id) })],
    ['PUT', at('things/items/:id/sharing'), async (c) => ({ json: await things(c).shareWith(c.id, read.wholes(c.body, 'people')) })],
    ['POST', at('things/items'), async (c) => {
      const kind = read.maybeWhole(c.body, 'kind_id');
      if (kind === null) throw notUnderstood('kind_id');
      return { status: 201, json: await things(c).createItem({ kind_id: kind, ...itemFrom(c.body), code: read.maybeText(c.body, 'code') }) };
    }],
    // What a scan is: a place, a thing, copies in the collection, a blank sticker, or unknown. See core/'s whereabouts.ts.
    ['GET', at('things/scan'), async (c) => {
      const code = c.query.get('code') ?? '';
      if (code.length > 300) throw notUnderstood('code');
      return { json: await whatIsThis(db, c.user.id, code, c.clock) };
    }],
    ['GET', at('things/activities'), async (c) => ({ json: await things(c).listActivities() })],
    ['GET', at('things/activity'), async (c) => {
      const name = c.query.get('name') ?? '';
      if (!name.trim() || name.length > 60) throw notUnderstood('name');
      return { json: await things(c).activity(name) };
    }],
    ['POST', at('things/stickers'), async (c) => {
      const ids = Array.isArray(c.body.ids) ? c.body.ids : null;
      if (!ids || !ids.every((id) => Number.isInteger(id) && (id as number) > 0)) throw notUnderstood('ids');
      return { json: await things(c).thingStickers(ids as number[]) };
    }],
    ['GET', at('things/stickers/blank'), async (c) => ({ json: await things(c).blankCodes(queryNumber(c.query, 'count') ?? 30) })],
    // Putting more of something that is not food in a place, and setting how much of a thing is left (the scan in and out page).
    ['POST', at('things/items/stock'), async (c) => ({ json: await things(c).stock({ name: read.text(c.body, 'name'), quantity: read.maybeNumber(c.body, 'quantity'), unit: read.maybeText(c.body, 'unit'), place_id: read.maybeWhole(c.body, 'place_id') }) })],
    ['POST', at('things/items/:id/amount'), async (c) => ({ json: await things(c).setAmount(c.id, read.maybeNumber(c.body, 'quantity') ?? (() => { throw notUnderstood('quantity'); })()) })],
    ['POST', at('things/items/:id/move'), async (c) => ({ json: await things(c).moveItem(c.id, read.maybeWhole(c.body, 'place_id'), read.maybeText(c.body, 'note')) })],
    // "No longer have it" (sold, given away, thrown out, stolen), and taking that back.
    ['POST', at('things/items/:id/gone'), async (c) => ({
      json: await things(c).letGo(c.id, { how: read.text(c.body, 'how'), day: read.maybeText(c.body, 'day'), to: read.maybeText(c.body, 'to'), price_cents: read.maybeWhole(c.body, 'price_cents') }),
    })],
    ['DELETE', at('things/items/:id/gone'), async (c) => ({ json: await things(c).takeBack(c.id) })],
    // The donate pile: mark a thing to donate (it stays in Things), change where, take the mark off, drop it off, undo that.
    ['GET', at('things/donate'), async (c) => ({ json: await things(c).donatePile() })],
    ['GET', at('things/donated'), async (c) => ({ json: await things(c).donated() })],
    ['GET', at('things/donate/places'), async (c) => ({ json: await things(c).listDonatePlaces() })],
    ['PUT', at('things/donate/places/:id'), async (c) => ({ json: await things(c).updateDonatePlace(c.id, { name: read.text(c.body, 'name'), note: read.maybeText(c.body, 'note') }) })],
    ['DELETE', at('things/donate/places/:id'), async (c) => ({ json: await things(c).deleteDonatePlace(c.id) })],
    ['PUT', at('things/items/:id/donate'), async (c) => ({
      json: await things(c).markDonate(c.id, { place_id: read.maybeWhole(c.body, 'place_id'), place: read.maybeText(c.body, 'place'), ...(sent(c.body, 'note') ? { note: read.maybeText(c.body, 'note') } : {}) }),
    })],
    ['DELETE', at('things/items/:id/donate'), async (c) => ({ json: await things(c).clearDonate(c.id) })],
    ['POST', at('things/items/:id/dropped-off'), async (c) => ({ json: await things(c).dropOff(c.id, read.maybeText(c.body, 'day')) })],
    ['DELETE', at('things/items/:id/dropped-off'), async (c) => ({ json: await things(c).undoDropOff(c.id) })],
    ['GET', at('things/items/:id/history'), async (c) => ({ json: await things(c).itemHistory(c.id) })],
    ['GET', at('things/items/:id/projects'), async (c) => ({ json: await things(c).itemProjects(c.id) })],
    ['POST', at('things/items/:id/uses'), async (c) => ({
      status: 201,
      json: await things(c).logUse(c.id, { day: read.maybeText(c.body, 'day'), project_id: read.maybeWhole(c.body, 'project_id'), activity: read.maybeText(c.body, 'activity'), note: read.maybeText(c.body, 'note') }),
    })],
    ['DELETE', at('things/uses/:id'), async (c) => ({ json: await things(c).undoUse(c.id) })],
    // Home records: a thing's papers, and the whole home inventory.
    ['GET', at('things/report'), async (c) => ({ json: await things(c).homeReport(reportChoices(c.query)) })],
    // The same as a spreadsheet to keep off-site; made here, from this person's things only.
    ['GET', at('things/report\\.csv'), async (c) => {
      const file = await things(c).homeReportCsv(reportChoices(c.query));
      return { body: new TextEncoder().encode(file.text), headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="${file.filename}"` } };
    }],
    ['GET', at('things/items/:id/documents'), async (c) => ({ json: await things(c).documents(c.id) })],
    ['POST', at('things/items/:id/documents'), async (c) => ({
      status: 201,
      json: await things(c).addDocument(c.id, { kind: read.text(c.body, 'kind'), name: read.maybeText(c.body, 'name') ?? '', bytes: photoFrom(c.body, MAX_DOCUMENT) }),
    })],
    ['GET', at('things/documents/:id'), async (c) => {
      const paper = await things(c).document(c.id);
      if (!paper) return { status: 404, json: { detail: 'Not found' } };
      // Shown, not run: a PDF opens in the browser's own reader, and nothing in it can act as Life Is.
      return { body: paper.bytes, headers: { 'Content-Type': paper.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': `inline; filename="${paper.name.replace(/[^\w. -]/g, '_')}"` } };
    }],
    ['DELETE', at('things/documents/:id'), async (c) => (await things(c).removeDocument(c.id), { status: 204 })],
    ['PUT', at('things/items/:id/photo'), async (c) => ({ json: await things(c).setPhoto(c.id, photoFrom(c.body)) })],
    ['DELETE', at('things/items/:id/photo'), async (c) => ({ json: await things(c).removePhoto(c.id) })],
    ['GET', at('things/items/:id/photo'), async (c) => {
      const photo = await things(c).photo(c.id);
      if (!photo) return { status: 404, json: { detail: 'Not found' } };
      // The person's own picture: their browser may keep it for a while, nothing in between may.
      return { body: photo.bytes, headers: { 'Content-Type': photo.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } };
    }],
    // A thing's pieces: the small parts that go missing. Listed, checked, put on the shopping list. See core/'s pieces.ts.
    ['GET', at('things/items/:id/pieces'), async (c) => ({ json: await parts(c).list(c.id) })],
    ['POST', at('things/items/:id/pieces'), async (c) => ({ status: 201, json: await parts(c).add(c.id, pieceFrom(c.body)) })],
    ['POST', at('things/items/:id/pieces/check'), async (c) => ({ json: await parts(c).check(c.id, read.wholes(c.body, 'here')) })],
    ['PUT', at('things/pieces/:id'), async (c) => ({ json: await parts(c).update(c.id, pieceFrom(c.body)) })],
    ['DELETE', at('things/pieces/:id'), async (c) => ({ json: await parts(c).remove(c.id) })],
    ['POST', at('things/pieces/:id/shop'), async (c) => ({ json: await parts(c).shop(c.id) })],
    // A thing's links: what a charger or cable powers, and what charges a thing. See core/'s thingLinks.ts.
    ['GET', at('things/items/:id/links'), async (c) => ({ json: await links(c).list(c.id) })],
    ['POST', at('things/items/:id/links'), async (c) => {
      const other = c.body.other;
      if (typeof other !== 'number' || !Number.isInteger(other)) throw new Refusal(400, 'Pick a thing to link.');
      if (c.body.role !== 'powers' && c.body.role !== 'charged_by') throw new Refusal(400, 'Say whether it powers the thing or is charged by it.');
      return { status: 201, json: await links(c).add(c.id, other, c.body.role) };
    }],
    ['DELETE', at('things/items/:id/links/[0-9]{1,15}'), async (c) => ({ json: await links(c).remove(c.id, Number(/\/([0-9]{1,15})$/.exec(c.path)?.[1] ?? 0)) })],
    ['GET', at('things/items/:id'), async (c) => ({ json: await things(c).getItem(c.id) })],
    ['PUT', at('things/items/:id'), async (c) => ({ json: await things(c).updateItem(c.id, { ...itemFrom(c.body), ...(sent(c.body, 'kind_id') ? { kind_id: read.maybeWhole(c.body, 'kind_id') } : {}) }) })],
    ['DELETE', at('things/items/:id'), async (c) => (await things(c).deleteItem(c.id), { status: 204 })],

    // ==================== UPKEEP ====================
    // Jobs that come round again. See core/'s upkeep.ts.

    ['GET', at('things/upkeep'), async (c) => ({ json: await jobs(c).list({ tag: queryNumber(c.query, 'tag') }) })],
    ['GET', at('things/upkeep/people'), async (c) => ({ json: await jobs(c).people() })],
    // People in the household without a sign-in, who do chores, and what a point is worth.
    ['GET', at('things/upkeep/members'), async (c) => ({ json: await jobs(c).members() })],
    ['POST', at('things/upkeep/members'), async (c) => ({ status: 201, json: await jobs(c).addMember(read.text(c.body, 'name')) })],
    ['PUT', at('things/upkeep/members/:id'), async (c) => ({ json: await jobs(c).renameMember(c.id, read.text(c.body, 'name')) })],
    ['DELETE', at('things/upkeep/members/:id'), async (c) => ({ json: await jobs(c).removeMember(c.id) })],
    ['PUT', at('things/upkeep/points'), async (c) => (await jobs(c).setPointValue(read.maybeWhole(c.body, 'cents')), { json: await jobs(c).scores() })],
    ['GET', at('things/upkeep/scores'), async (c) => ({ json: await jobs(c).scores() })],
    // A week of chores for the fridge, and what each child has earned (and been paid) in a period.
    ['GET', at('things/upkeep/chart'), async (c) => ({ json: await jobs(c).chart(c.query.get('week'), c.query.get('start_on')) })],
    ['GET', at('things/upkeep/allowance'), async (c) => ({ json: await jobs(c).allowance({ period: c.query.get('period'), from: c.query.get('from'), to: c.query.get('to'), start_on: c.query.get('start_on') }) })],
    ['POST', at('things/upkeep/allowance/paid'), async (c) => {
      const member = read.maybeWhole(c.body, 'member_id');
      if (member === null) throw notUnderstood('member_id');
      return { status: 201, json: await jobs(c).markPaid(member, read.maybeText(c.body, 'through')) };
    }],
    ['DELETE', at('things/upkeep/allowance/paid/:id'), async (c) => ({ json: await jobs(c).undoPaid(c.id) })],
    ['GET', at('things/upkeep/starters'), async () => ({ json: STARTER_JOBS })],
    // Ready-made sets of jobs, with their dates counted from today; adding one skips the jobs already there.
    ['GET', at('things/upkeep/sets'), async (c) => ({ json: jobs(c).sets() })],
    ['POST', at('things/upkeep/sets'), async (c) => ({ status: 201, json: await addSet(c) })],
    ['POST', at('things/upkeep'), async (c) => ({ status: 201, json: await jobs(c).create(jobFrom(c.body)) })],
    // Other people's chores that take turns: the turn alone, for any adult to put right.
    ['GET', at('things/upkeep/turns'), async (c) => ({ json: await jobs(c).turnsOnly() })],
    ['GET', at('things/upkeep/:id'), async (c) => ({ json: await jobs(c).open(c.id) })],
    ['PUT', at('things/upkeep/:id'), async (c) => ({ json: await jobs(c).update(c.id, jobFrom(c.body)) })],
    ['DELETE', at('things/upkeep/:id'), async (c) => (await jobs(c).remove(c.id), { status: 204 })],
    ['POST', at('things/upkeep/:id/done'), async (c) => {
      const spend = sent(c.body, 'spend') && c.body.spend !== null ? read.record(c.body, 'spend') : null;
      return {
        status: 201,
        json: await jobs(c).done(c.id, {
          day: read.maybeText(c.body, 'day'), reading: read.maybeNumber(c.body, 'reading'), minutes: read.maybeWhole(c.body, 'minutes'),
          cost_cents: read.maybeWhole(c.body, 'cost_cents'), note: read.maybeText(c.body, 'note'), by_member: read.maybeWhole(c.body, 'by_member'), by_user: read.maybeWhole(c.body, 'by_user'),
          by_me: read.yesNo(c.body, 'by_me', false),
          spend: spend ? { category_id: read.maybeWhole(spend, 'category_id') } : null,
        }),
      };
    }],
    // Whose turn it is now, put right by hand, by any adult. The order stays.
    ['PUT', at('things/upkeep/:id/turn'), async (c) => ({ json: await jobs(c).setTurn(c.id, read.text(c.body, 'who')) })],
    ['POST', at('things/upkeep/:id/reading'), async (c) => {
      const value = read.maybeNumber(c.body, 'value');
      if (value === null) throw notUnderstood('value');
      return { json: await jobs(c).reading(c.id, value, read.maybeText(c.body, 'day')) };
    }],
    ['DELETE', at('things/upkeep/done/:id'), async (c) => ({ json: await jobs(c).undo(c.id) })],

    // ==================== PACKING ====================
    // Boxes for moving or putting away: places that say how far along they are. See core/'s packing.ts.

    ['GET', at('things/packing'), async (c) => ({ json: await boxes(c).list() })],
    ['POST', at('things/packing/boxes'), async (c) => {
      const count = read.maybeWhole(c.body, 'count');
      if (count === null) throw notUnderstood('count');
      return { status: 201, json: await boxes(c).makeBoxes({ count, destination: read.maybeText(c.body, 'destination'), parent_id: read.maybeWhole(c.body, 'parent_id') }) };
    }],
    ['PUT', at('things/packing/boxes/:id'), async (c) => ({
      json: await boxes(c).setBox(c.id, { state: read.maybeText(c.body, 'state'), ...(sent(c.body, 'destination') ? { destination: read.maybeText(c.body, 'destination') } : {}) }),
    })],
    ['DELETE', at('things/packing/boxes/:id'), async (c) => ({ json: await boxes(c).notABox(c.id) })],
    ['POST', at('things/packing/boxes/:id/unpack'), async (c) => {
      const to = read.maybeWhole(c.body, 'place_id');
      if (to === null) throw notUnderstood('place_id');
      return { json: await boxes(c).unpack(c.id, to) };
    }],

    // ==================== PETS ====================
    // Who they are, how their weight goes, and their care (upkeep that is theirs). See core/'s pets.ts.

    ['GET', at('things/pets'), async (c) => ({ json: await animals(c).list({ tag: queryNumber(c.query, 'tag') }) })],
    ['POST', at('things/pets'), async (c) => ({ status: 201, json: await animals(c).create(petFrom(c.body)) })],
    ['GET', at('things/pets/:id'), async (c) => ({ json: await animals(c).get(c.id) })],
    ['PUT', at('things/pets/:id'), async (c) => ({ json: await animals(c).update(c.id, petFrom(c.body)) })],
    ['DELETE', at('things/pets/:id'), async (c) => (await animals(c).remove(c.id), { status: 204 })],
    ['GET', at('things/pets/:id/care'), async (c) => ({ json: await animals(c).careOffered(c.id) })],
    ['POST', at('things/pets/:id/care'), async (c) => ({
      status: 201,
      json: await animals(c).addCare(c.id, {
        name: read.text(c.body, 'name'), every_n: read.maybeWhole(c.body, 'every_n'), every_unit: read.maybeText(c.body, 'every_unit'),
        kind: read.maybeText(c.body, 'kind'), last_done: read.maybeText(c.body, 'last_done'), first_due: read.maybeText(c.body, 'first_due'),
      }),
    })],
    ['POST', at('things/pets/:id/weights'), async (c) => {
      const value = read.maybeNumber(c.body, 'value');
      if (value === null) throw notUnderstood('value');
      return { status: 201, json: await animals(c).addWeight(c.id, { value, unit: read.text(c.body, 'unit'), day: read.maybeText(c.body, 'day') }) };
    }],
    ['DELETE', at('things/pets/weights/:id'), async (c) => (await animals(c).removeWeight(c.id), { status: 204 })],
    ['PUT', at('things/pets/:id/photo'), async (c) => ({ json: await animals(c).setPhoto(c.id, photoFrom(c.body, MAX_PET_PHOTO)) })],
    ['DELETE', at('things/pets/:id/photo'), async (c) => ({ json: await animals(c).removePhoto(c.id) })],
    ['GET', at('things/pets/:id/photo'), async (c) => {
      const photo = await animals(c).photo(c.id);
      if (!photo) return { status: 404, json: { detail: 'Not found' } };
      return { body: photo.bytes, headers: { 'Content-Type': photo.type, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } };
    }],

    // ==================== PROJECTS ====================

    ['GET', at('projects'), async (c) => ({ json: await making(c).listProjects({ status: c.query.get('status'), activity: c.query.get('activity'), tag: queryNumber(c.query, 'tag') }) })],
    ['POST', at('projects'), async (c) => ({ status: 201, json: await making(c).createProject(projectFrom(c.body)) })],
    ['GET', at('projects/activities'), async (c) => ({ json: await making(c).listActivities() })],
    ['GET', at('projects/sessions'), async (c) => {
      const start = c.query.get('start');
      const end = c.query.get('end');
      if (!start) throw notUnderstood('start');
      if (!end) throw notUnderstood('end');
      return { json: await making(c).sessionsBetween(start, end) };
    }],
    ['GET', at('projects/:id'), async (c) => ({ json: await making(c).getProject(c.id) })],
    ['PUT', at('projects/:id'), async (c) => ({ json: await making(c).updateProject(c.id, projectFrom(c.body)) })],
    ['DELETE', at('projects/:id'), async (c) => (await making(c).deleteProject(c.id), { status: 204 })],

    // A project's pictures: ideas to aim for and the person's own work. Kept here, or linked from their photo library.
    ['POST', at('projects/:id/pictures'), async (c) => ({ status: 201, json: await making(c).keepPicture(c.id, photoFrom(c.body, MAX_PHOTO_BYTES), read.text(c.body, 'kind'), read.maybeText(c.body, 'caption')) })],
    ['GET', at('projects/:id/library'), async (c) => {
      const whole = await making(c).getProject(c.id);
      const linked = new Set<string>();
      for (const one of whole.pictures) if (one.source === 'immich') { const p = await making(c).picture(one.id); if (p.source === 'immich') linked.add(p.asset_id); }
      return { json: (await library(c).taken(c.query.get('start') ?? '', c.query.get('end') ?? '')).map((photo) => ({ ...photo, linked: linked.has(photo.id) })) };
    }],
    ['POST', at('projects/:id/pictures/linked'), async (c) => {
      const ids = read.texts(c.body, 'ids');
      if (ids.length === 0 || ids.length > 80) throw notUnderstood('ids');
      const kind = read.text(c.body, 'kind');
      let project = await making(c).getProject(c.id);
      for (const id of ids) project = await making(c).linkPicture(c.id, id, kind);
      return { status: 201, json: project };
    }],
    ['GET', at('projects/pictures/:id'), async (c) => {
      const one = await making(c).picture(c.id);
      const found = one.source === 'kept' ? one : await library(c).picture(one.asset_id, 'preview');
      return { body: found.bytes, headers: { 'Content-Type': found.type, 'Cache-Control': `private, max-age=${one.source === 'kept' ? 604_800 : 86_400}`, 'X-Content-Type-Options': 'nosniff' } };
    }],
    ['PUT', at('projects/pictures/:id'), async (c) => ({
      json: await making(c).updatePicture(c.id, { ...(sent(c.body, 'caption') ? { caption: read.maybeText(c.body, 'caption') } : {}), ...(sent(c.body, 'kind') ? { kind: read.maybeText(c.body, 'kind') } : {}) }),
    })],
    ['DELETE', at('projects/pictures/:id'), async (c) => ({ json: await making(c).removePicture(c.id) })],

    ['POST', at('projects/:id/steps'), async (c) => ({ status: 201, json: await making(c).addStep(c.id, read.text(c.body, 'text'), read.maybeText(c.body, 'spec')) })],
    ['PUT', at('projects/steps/:id'), async (c) => {
      // Either or both: new words (and a spec, when one is sent), and checked or unchecked.
      if (sent(c.body, 'text')) await making(c).renameStep(c.id, read.text(c.body, 'text'), sent(c.body, 'spec') ? read.maybeText(c.body, 'spec') : undefined);
      return { json: sent(c.body, 'done') ? await making(c).checkStep(c.id, read.yesNo(c.body, 'done')) : await making(c).getProjectOfStep(c.id) };
    }],
    ['POST', at('projects/steps/:id/move'), async (c) => ({ json: await making(c).moveStep(c.id, read.text(c.body, 'direction') as 'up' | 'down') })],
    ['DELETE', at('projects/steps/:id'), async (c) => ({ json: await making(c).removeStep(c.id) })],
    // The job planner: the upkeep job a project does, finishing it there, and jobs saved as templates.
    ['PUT', at('projects/:id/job'), async (c) => ({ json: await making(c).setJob(c.id, read.maybeWhole(c.body, 'job_id')) })],
    ['POST', at('projects/:id/finish-job'), async (c) => ({ json: await making(c).finishJob(c.id, { day: read.maybeText(c.body, 'day'), reading: read.maybeNumber(c.body, 'reading'), minutes: read.maybeWhole(c.body, 'minutes') }) })],
    ['POST', at('projects/:id/template'), async (c) => ({ status: 201, json: await making(c).saveTemplate(c.id, read.maybeText(c.body, 'name')) })],
    ['GET', at('projects/templates'), async (c) => ({ json: await making(c).templates() })],
    ['POST', at('projects/templates/:id/use'), async (c) => ({ status: 201, json: await making(c).useTemplate(c.id, { name: read.maybeText(c.body, 'name'), due_on: read.maybeText(c.body, 'due_on'), job_id: read.maybeWhole(c.body, 'job_id') }) })],
    ['DELETE', at('projects/templates/:id'), async (c) => ({ json: await making(c).removeTemplate(c.id) })],
    ['POST', at('projects/:id/lines'), async (c) => ({ status: 201, json: await making(c).addLine(c.id, lineFrom(c.body)) })],
    ['PUT', at('projects/lines/:id'), async (c) => ({ json: await making(c).updateLine(c.id, lineFrom(c.body)) })],
    ['DELETE', at('projects/lines/:id'), async (c) => ({ json: await making(c).removeLine(c.id) })],
    // What it costs: planned, and once paid, what it came to.
    ['POST', at('projects/:id/costs'), async (c) => ({ status: 201, json: await making(c).addCost(c.id, costFrom(c.body)) })],
    ['PUT', at('projects/costs/:id'), async (c) => ({ json: await making(c).updateCost(c.id, costFrom(c.body)) })],
    ['DELETE', at('projects/costs/:id'), async (c) => ({ json: await making(c).removeCost(c.id) })],
    ['POST', at('projects/costs/:id/pay'), async (c) => ({ json: await making(c).payCost(c.id, read.maybeNumber(c.body, 'actual_cents'), read.yesNo(c.body, 'from_savings', false)) })],
    // Saving up for a project: a goal from the budget linked to it (a null goal unlinks).
    ['PUT', at('projects/:id/goal'), async (c) => ({ json: await making(c).linkGoal(c.id, read.maybeWhole(c.body, 'goal_id')) })],
    ['POST', at('projects/costs/:id/unpay'), async (c) => ({ json: await making(c).unpayCost(c.id) })],
    ['POST', at('projects/lines/:id/use'), async (c) => ({ json: await making(c).useLine(c.id) })],

    ['POST', at('projects/:id/sessions'), async (c) => ({
      status: 201,
      json: await making(c).addSession(c.id, {
        day: read.text(c.body, 'day'), minutes: read.maybeWhole(c.body, 'minutes'), note: read.maybeText(c.body, 'note'), media_ids: read.wholes(c.body, 'media_ids'),
      }),
    })],
    ['DELETE', at('projects/sessions/:id'), async (c) => (await making(c).deleteSession(c.id), { status: 204 })],
  ];
}
