/**
 * The addresses for caring for a parent: the people a person looks after, and what is filed under each name. What they do is
 * core/'s care.ts; this only reads what was sent and passes it on. The phone app answers the same addresses on the device,
 * through everydayRoutes.
 *
 * Their medicines are the ordinary medicines (/api/medicines, with `for_member`). Nothing about a person cared for is in search,
 * the assistant or the AI connection, and no address here opens to a personal key.
 */
import { care, type Db } from '../../core/src/index.ts';
import { read, type Body, type Context, type Route } from './http.ts';

const ID = '([0-9]{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID).replaceAll(':n', '[0-9]{1,15}')}$`);
/** The second number in an address, like the visit in /api/care/3/visits/7. */
const second = (c: Context) => Number(/\/([0-9]{1,15})$/.exec(c.path)?.[1] ?? 0);

const person = (body: Body) => ({ name: read.text(body, 'name'), relation: read.maybeText(body, 'relation'), emergency: read.maybeText(body, 'emergency'), note: read.maybeText(body, 'note') });
const visit = (body: Body) => ({
  kind: read.text(body, 'kind'), title: read.text(body, 'title'), day: read.text(body, 'day'), time: read.maybeText(body, 'time'),
  place: read.maybeText(body, 'place'), driver: read.maybeText(body, 'driver'), note: read.maybeText(body, 'note'),
});
const contact = (body: Body) => ({ name: read.text(body, 'name'), role: read.maybeText(body, 'role'), phone: read.maybeText(body, 'phone'), note: read.maybeText(body, 'note') });
const paper = (body: Body) => ({ name: read.text(body, 'name'), held_on: read.maybeText(body, 'held_on'), where_kept: read.maybeText(body, 'where_kept'), note: read.maybeText(body, 'note') });

export function careRoutes(db: Db): Route[] {
  const mine = (c: Context) => care(db, c.user.id, c.clock);
  return [
    ['GET', at('care'), async (c) => ({ json: await mine(c).list() })],
    ['POST', at('care'), async (c) => ({ status: 201, json: await mine(c).create(person(c.body)) })],
    ['GET', at('care/:id'), async (c) => ({ json: await mine(c).get(c.id) })],
    ['PUT', at('care/:id'), async (c) => ({ json: await mine(c).update(c.id, person(c.body)) })],
    ['DELETE', at('care/:id'), async (c) => (await mine(c).remove(c.id), { status: 204 })],
    ['PUT', at('care/:id/sharing'), async (c) => ({ json: await mine(c).shareWith(c.id, read.wholes(c.body, 'people')) })],

    ['POST', at('care/:id/visits'), async (c) => ({ status: 201, json: await mine(c).addVisit(c.id, visit(c.body)) })],
    ['PUT', at('care/:id/visits/:n'), async (c) => ({ json: await mine(c).updateVisit(c.id, second(c), visit(c.body)) })],
    ['DELETE', at('care/:id/visits/:n'), async (c) => ({ json: await mine(c).removeVisit(c.id, second(c)) })],

    ['POST', at('care/:id/contacts'), async (c) => ({ status: 201, json: await mine(c).addContact(c.id, contact(c.body)) })],
    ['PUT', at('care/:id/contacts/:n'), async (c) => ({ json: await mine(c).updateContact(c.id, second(c), contact(c.body)) })],
    ['DELETE', at('care/:id/contacts/:n'), async (c) => ({ json: await mine(c).removeContact(c.id, second(c)) })],

    ['POST', at('care/:id/papers'), async (c) => ({ status: 201, json: await mine(c).addPaper(c.id, paper(c.body)) })],
    ['PUT', at('care/:id/papers/:n'), async (c) => ({ json: await mine(c).updatePaper(c.id, second(c), paper(c.body)) })],
    ['DELETE', at('care/:id/papers/:n'), async (c) => ({ json: await mine(c).removePaper(c.id, second(c)) })],

    ['POST', at('care/:id/notes'), async (c) => ({ status: 201, json: await mine(c).addNote(c.id, read.text(c.body, 'words'), read.maybeText(c.body, 'day')) })],
    ['DELETE', at('care/:id/notes/:n'), async (c) => ({ json: await mine(c).removeNote(c.id, second(c)) })],
  ];
}
