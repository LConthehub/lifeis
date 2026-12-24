/**
 * The addresses for "Ask my AI app" (/api/assistant/app). What they do is core/'s askApp.ts. They sit under the
 * assistant's address, so the same people may use them (adults) and the same trial and unlock cover them.
 * Life Is reaches nothing outside here: the person carries the request to their AI app and the answer back.
 */
import { askApp, type Db } from '../../core/src/index.ts';
import { queryNumber, read, type Body, type Context, type Route } from './http.ts';

const some = (body: Body, name: string) => Object.hasOwn(body, name) && body[name] !== null;

export function askAppRoutes(db: Db): Route[] {
  const helper = (c: Context) => askApp(db, c.user.id, c.clock);
  return [
    ['GET', /^\/api\/assistant\/app\/dinners$/, async (c) => ({ json: await helper(c).facts(c.query.get('start'), queryNumber(c.query, 'days')) })],
    // The pasted answer looked over. Nothing is saved.
    ['POST', /^\/api\/assistant\/app\/read$/, async (c) => ({ json: await helper(c).look(c.body.kind, read.text(c.body, 'text')) })],
    ['POST', /^\/api\/assistant\/app\/add$/, async (c) => ({
      status: 201,
      json: await helper(c).add({
        dinners: some(c.body, 'dinners') ? read.records(c.body, 'dinners').map((d) => ({ day: read.text(d, 'day'), recipe_id: read.maybeWhole(d, 'recipe_id'), title: read.maybeText(d, 'title') })) : [],
        groceries: some(c.body, 'groceries') ? read.texts(c.body, 'groceries') : [],
        things: some(c.body, 'things') ? read.texts(c.body, 'things') : [],
        kind_id: read.maybeWhole(c.body, 'kind_id'), place_id: read.maybeWhole(c.body, 'place_id'),
      }),
    })],
    ['POST', /^\/api\/assistant\/app\/undo$/, async (c) => ({
      json: await helper(c).undo({
        meals: some(c.body, 'meals') ? read.wholes(c.body, 'meals') : [],
        groceries: some(c.body, 'groceries') ? read.wholes(c.body, 'groceries') : [],
        things: some(c.body, 'things') ? read.wholes(c.body, 'things') : [],
      }),
    })],
  ];
}
