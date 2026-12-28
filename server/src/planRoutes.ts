/**
 * The addresses for plans and their photos (/api/plans). What they do is core/'s plans.ts; this reads what
 * was sent and passes it on.
 */
import { photoLibrary, planList, plans, planStarts, shopping, MAX_PHOTO_BYTES, PHOTO_SERVICE, type Db, type Fetcher, type Sealer } from '../../core/src/index.ts';
import { notUnderstood, queryNumber, read, Refusal, type Body, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/plans${path.replaceAll(':id', ID)}$`);

const planFrom = (body: Body) => ({
  name: read.text(body, 'name'), start_day: read.text(body, 'start_day'), end_day: read.maybeText(body, 'end_day'),
  note: read.maybeText(body, 'note'), story: read.maybeText(body, 'story'),
  // Left out: shared with the household (a new one) or as it was (a change).
  ...(Object.hasOwn(body, 'just_me') ? { just_me: read.yesNo(body, 'just_me', false) } : {}),
});
/** Whether a field was sent at all: left out means "leave it as it is". */
const sent = (body: Body, name: string) => Object.hasOwn(body, name);

/** A picture sent as base64 text inside the request, turned back into its bytes. */
export function pictureFrom(body: Body): Uint8Array {
  const text = read.text(body, 'data');
  if (text.length > MAX_PHOTO_BYTES * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Refusal(400, 'That photo is too large to keep, or was damaged on the way');
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
}

export type PhotoTools = { fetcher: Fetcher; sealer: Sealer };
const picture = (found: { type: string; bytes: Uint8Array }, keepFor: number) =>
  ({ body: found.bytes, headers: { 'Content-Type': found.type, 'Cache-Control': `private, max-age=${keepFor}`, 'X-Content-Type-Options': 'nosniff' } });

export function planRoutes(db: Db, tools?: PhotoTools): Route[] {
  const mine = (c: Context) => plans(db, c.user.id, c.clock);
  const library = (c: Context) => photoLibrary(db, c.user.id, c.clock, tools);
  const described = async (c: Context) => ({ ...await library(c).status(), service: PHOTO_SERVICE });
  return [
    // ---------- a photo library of your own (Immich): off until connected ----------
    ['GET', /^\/api\/photos$/, async (c) => ({ json: await described(c) })],
    ['PUT', /^\/api\/photos$/, async (c) => (await library(c).connect({ url: read.text(c.body, 'url'), key: read.text(c.body, 'key') }), { json: await described(c) })],
    ['DELETE', /^\/api\/photos$/, async (c) => (await library(c).disconnect(), { json: await described(c) })],
    // The photos taken on a plan's days, to choose from, and each one's small picture.
    ['GET', at('/:id/library'), async (c) => {
      const plan = await mine(c).get(c.id);
      const linked = new Set<string>();
      for (const photo of plan.photos_list) if (photo.source === 'immich') { const p = await mine(c).photo(photo.id); if (p.source === 'immich') linked.add(p.asset_id); }
      return { json: (await library(c).taken(plan.start_day, plan.end_day)).map((photo) => ({ ...photo, linked: linked.has(photo.id) })) };
    }],
    // Albums the person marks to show on the TV (needs the key's album.read), and a mix of their pictures. Only chosen albums are ever used.
    ['GET', /^\/api\/photos\/albums$/, async (c) => ({ json: { albums: await library(c).albums(), chosen: await library(c).tvAlbums() } })],
    ['PUT', /^\/api\/photos\/tv-albums$/, async (c) => ({ json: { chosen: await library(c).chooseTvAlbums(read.texts(c.body, 'ids')) } })],
    ['GET', /^\/api\/tv-screen\/photos$/, async (c) => ({ json: { ids: await library(c).tvPhotos(10) } })],
    ['GET', /^\/api\/photos\/preview$/, async (c) => picture(await library(c).picture(c.query.get('id') ?? '', 'preview'), 3_600)],
    ['GET', /^\/api\/photos\/thumb$/, async (c) => picture(await library(c).picture(c.query.get('id') ?? '', 'thumbnail'), 86_400)],
    ['POST', at('/:id/photos/linked'), async (c) => {
      const ids = read.texts(c.body, 'ids');
      if (ids.length === 0 || ids.length > 80) throw notUnderstood('ids');
      let plan = await mine(c).get(c.id);
      for (const id of ids) plan = await mine(c).linkPhoto(c.id, 'immich', id);
      return { status: 201, json: plan };
    }],

    // Every plan in one list by date: one-time plans, holidays and trips by year, and unplanned birthdays.
    ['GET', at('/all'), async (c) => ({ json: await planList(db, c.user.id, c.clock).list() })],
    ['GET', at(''), async (c) => ({ json: await mine(c).list({ tag: queryNumber(c.query, 'tag') }) })],
    // The starting points a new plan can pick from, with the parts each checks.
    ['GET', at('/starts'), async () => ({ json: planStarts() })],
    ['POST', at(''), async (c) => ({ status: 201, json: await mine(c).create({ ...planFrom(c.body), parts: sent(c.body, 'parts') ? read.texts(c.body, 'parts') : null, start: read.maybeText(c.body, 'start') }) })],
    ['PUT', at('/:id/parts'), async (c) => ({ json: await mine(c).setParts(c.id, read.texts(c.body, 'parts')) })],
    ['GET', at('/:id'), async (c) => ({ json: await mine(c).get(c.id) })],
    ['PUT', at('/:id'), async (c) => ({ json: await mine(c).update(c.id, planFrom(c.body)) })],
    ['DELETE', at('/:id'), async (c) => (await mine(c).remove(c.id), { status: 204 })],
    ['GET', at('/:id/cost'), async (c) => ({ json: await shopping(db, c.user.id, c.clock).planCost(c.id) })],
    ['POST', at('/:id/copy'), async (c) => ({ status: 201, json: await mine(c).copy(c.id, { name: read.maybeText(c.body, 'name'), start_day: read.text(c.body, 'start_day') }) })],

    ['POST', at('/:id/items'), async (c) => ({
      status: 201,
      json: await mine(c).addItem(c.id, { kind: read.text(c.body, 'kind'), ref_id: read.maybeWhole(c.body, 'ref_id'), job_id: read.maybeWhole(c.body, 'job_id'), label: read.maybeText(c.body, 'label'),
        quantity: read.maybeNumber(c.body, 'quantity'), note: read.maybeText(c.body, 'note'), day: read.maybeText(c.body, 'day'), meal: read.maybeText(c.body, 'meal'), servings: read.maybeNumber(c.body, 'servings'),
        thaw_pounds: read.maybeNumber(c.body, 'thaw_pounds') }),
    })],
    // When and where: a start time, an end time and a place, in the person's own words.
    ['PUT', at('/:id/when-where'), async (c) => ({
      json: await mine(c).setWhenWhere(c.id, {
        ...(sent(c.body, 'start_time') ? { start_time: read.maybeText(c.body, 'start_time') } : {}), ...(sent(c.body, 'end_time') ? { end_time: read.maybeText(c.body, 'end_time') } : {}),
        ...(sent(c.body, 'place') ? { place: read.maybeText(c.body, 'place') } : {}),
      }),
    })],
    // Food: when it is served and whether it is a meal or refreshments, and food that is bought or brought.
    ['PUT', at('/:id/food'), async (c) => ({
      json: await mine(c).setFood(c.id, {
        ...(sent(c.body, 'served_at') ? { served_at: read.maybeText(c.body, 'served_at') } : {}), ...(sent(c.body, 'food_kind') ? { food_kind: read.maybeText(c.body, 'food_kind') } : {}),
      }),
    })],
    ['POST', at('/:id/food-lines'), async (c) => ({
      status: 201,
      json: await mine(c).addFood(c.id, { label: read.maybeText(c.body, 'label'), brought_by: read.maybeText(c.body, 'brought_by'), thaw_pounds: read.maybeNumber(c.body, 'thaw_pounds') }),
    })],
    ['PUT', at('/food-lines/:id'), async (c) => ({
      json: await mine(c).updateFood(c.id, {
        ...(sent(c.body, 'label') ? { label: read.maybeText(c.body, 'label') } : {}), ...(sent(c.body, 'brought_by') ? { brought_by: read.maybeText(c.body, 'brought_by') } : {}),
        ...(sent(c.body, 'thaw_pounds') ? { thaw_pounds: read.maybeNumber(c.body, 'thaw_pounds') } : {}), ...(sent(c.body, 'done') ? { done: read.yesNo(c.body, 'done') } : {}),
      }),
    })],
    ['DELETE', at('/food-lines/:id'), async (c) => ({ json: await mine(c).removeFood(c.id) })],
    // Traditions: short lines of what is always done.
    ['POST', at('/:id/traditions'), async (c) => ({ status: 201, json: await mine(c).addTradition(c.id, read.text(c.body, 'words')) })],
    ['PUT', at('/traditions/:id'), async (c) => ({
      json: await mine(c).updateTradition(c.id, { ...(sent(c.body, 'words') ? { words: read.maybeText(c.body, 'words') } : {}), ...(sent(c.body, 'done') ? { done: read.yesNo(c.body, 'done') } : {}) }),
    })],
    ['POST', at('/traditions/:id/move'), async (c) => ({ json: await mine(c).moveTradition(c.id, read.text(c.body, 'direction')) })],
    ['DELETE', at('/traditions/:id'), async (c) => ({ json: await mine(c).removeTradition(c.id) })],
    ['PUT', at('/items/:id'), async (c) => ({
      json: await mine(c).updateItem(c.id, {
        ...(sent(c.body, 'label') ? { label: read.maybeText(c.body, 'label') } : {}), ...(sent(c.body, 'quantity') ? { quantity: read.maybeNumber(c.body, 'quantity') } : {}),
        ...(sent(c.body, 'note') ? { note: read.maybeText(c.body, 'note') } : {}), ...(sent(c.body, 'done') ? { done: read.yesNo(c.body, 'done') } : {}),
        ...(sent(c.body, 'thaw_pounds') ? { thaw_pounds: read.maybeNumber(c.body, 'thaw_pounds') } : {}),
        ...(sent(c.body, 'day') ? { day: read.maybeText(c.body, 'day'), meal: read.maybeText(c.body, 'meal'), servings: read.maybeNumber(c.body, 'servings') } : {}),
      }),
    })],
    ['DELETE', at('/items/:id'), async (c) => ({ json: await mine(c).removeItem(c.id) })],

    ['POST', at('/:id/photos'), async (c) => ({ status: 201, json: await mine(c).keepPhoto(c.id, pictureFrom(c.body), read.maybeText(c.body, 'caption')) })],
    ['GET', at('/photos/:id'), async (c) => {
      const photo = await mine(c).photo(c.id);
      // A kept photo is served from here; a linked one is fetched from its library now and passed straight on.
      return photo.source === 'kept' ? picture(photo, 604_800) : picture(await library(c).picture(photo.asset_id, 'preview'), 86_400);
    }],
    ['PUT', at('/photos/:id'), async (c) => ({ json: await mine(c).captionPhoto(c.id, read.maybeText(c.body, 'caption')) })],
    ['DELETE', at('/photos/:id'), async (c) => ({ json: await mine(c).removePhoto(c.id) })],
  ];
}
