/**
 * The addresses for the home's meters (/api/meters): the power, water and gas readings and the use between them. What they do is
 * core/'s meters.ts. Adults only (kinds.ts); every adult has the same meters. Deletes go to the trash (trashRoutes.ts). They are
 * in no part an API key or a webhook reaches.
 *
 * Logging or correcting a reading that doesn't follow on saves nothing and answers { saved: false, question }: the page asks what
 * happened and sends it again with `happened`.
 */
import { meters, type Db } from '../../core/src/index.ts';
import { notUnderstood, read, type Body, type Context, type Route } from './http.ts';

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

export function meterRoutes(db: Db): Route[] {
  const mine = (c: Context) => meters(db, c.user.id, c.clock);
  const meter = (b: Body) => ({ kind: read.text(b, 'kind'), name: read.text(b, 'name'), unit: read.text(b, 'unit') });
  const reading = (b: Body) => {
    const value = read.maybeNumber(b, 'value');
    if (value === null) throw notUnderstood('value');
    return { value, day: read.maybeText(b, 'day'), happened: read.maybeText(b, 'happened'), highest: read.maybeNumber(b, 'highest') };
  };
  return [
    ['GET', at('meters'), async (c) => ({ json: await mine(c).list() })],
    ['POST', at('meters'), async (c) => ({ status: 201, json: await mine(c).create(meter(c.body)) })],
    ['GET', at('meters/:id'), async (c) => ({ json: await mine(c).get(c.id) })],
    ['PUT', at('meters/:id'), async (c) => ({ json: await mine(c).update(c.id, meter(c.body)) })],
    ['DELETE', at('meters/:id'), async (c) => (await mine(c).remove(c.id), { status: 204 })],
    ['POST', at('meters/:id/readings'), async (c) => { const done = await mine(c).log(c.id, reading(c.body)); return { status: done.saved ? 201 : 200, json: done }; }],
    ['POST', at('meters/:id/seen'), async (c) => ({ json: await mine(c).seen(c.id) })],
    ['PUT', at('meters/readings/:id'), async (c) => ({ json: await mine(c).changeReading(c.id, reading(c.body)) })],
    ['DELETE', at('meters/readings/:id'), async (c) => ({ json: await mine(c).removeReading(c.id) })],
  ];
}
