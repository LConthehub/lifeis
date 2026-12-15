/**
 * The addresses for the household's people: the adults who sign in (and which are in charge), the children and pets they
 * share, and the offer to join two copies of the same child or pet. What they do is core/'s household.ts; this only reads
 * what was sent and passes it on. Adding and removing a child is /api/things/upkeep/members, and a pet /api/things/pets.
 */
import { choicesFor, FAMILY_WEATHER_SENDS, household, pets, signins, turnOffAdult, turnOnAdult, upkeep, type Db } from '../../core/src/index.ts';
import { Refusal, read, type Context, type Route } from './http.ts';
import { HELPER_PARTS, HELPER_SHARES, KID_SERVICES } from './kinds.ts';

const ID = '([0-9]{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

function whole(c: Context, name: string): number {
  const n = read.maybeWhole(c.body, name);
  if (n === null) throw new Refusal(400, `Say which (${name})`);
  return n;
}

function kindOf(c: Context): 'person' | 'pet' {
  const kind = read.text(c.body, 'kind');
  if (kind !== 'person' && kind !== 'pet') throw new Refusal(400, 'Say whether it is a child or a pet');
  return kind;
}

/** True when, in the last week, requests arrived with forwarding headers from a sender Life Is was not told to trust (app.ts: sharedAddress). */
async function forwardedWithoutProxy(db: Db, clock: Context['clock']): Promise<boolean> {
  const row = await db.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', ['forwarded_without_proxy']);
  if (!row?.value || !/^\d{4}-\d{2}-\d{2}$/.test(row.value)) return false;
  return (clock().getTime() - new Date(row.value + 'T00:00:00Z').getTime()) / 86_400_000 <= 7;
}

export function householdRoutes(db: Db): Route[] {
  const mine = (c: Context) => household(db, c.user.id);
  return [
    ['GET', at('household'), async (c) => {
      const h = mine(c);
      const adults = await h.adults();
      const people = await h.people();
      const made = await signins(db, c.user.id, c.clock).list();
      // The children a kid sign-in can be made for: in the household, and without one yet.
      const free = people.filter((p) => p.kind === 'person' && !made.some((s) => s.child_id === p.id)).map((p) => ({ id: p.id, name: p.name }));
      return { json: { adults, you_in_charge: adults.some((a) => a.you && a.in_charge), you_admin: Boolean(c.user.is_admin), proxy_warning: c.user.is_admin ? await forwardedWithoutProxy(db, c.clock) : false, people, offers: await h.joinOffers(), signins: made, children_free: free, helper_parts: HELPER_PARTS, helper_shares: HELPER_SHARES, give_choices: await choicesFor(db), kid_services: KID_SERVICES, family_weather_sends: FAMILY_WEATHER_SENDS } };
    }],
    // The admin turns an adult off (every way in ends, their records stay) or back on (core/'s turnOff.ts).
    ['PUT', at('household/turned-off/:id'), async (c) => {
      let change_passwords: string[] = [];
      if (read.yesNo(c.body, 'off')) change_passwords = (await turnOffAdult(db, c.user.id, c.id, c.clock)).change_passwords;
      else await turnOnAdult(db, c.user.id, c.id);
      return { json: { adults: await mine(c).adults(), change_passwords } };
    }],
    ['PUT', at('household/in-charge/:id'), async (c) => ({ json: await mine(c).setInCharge(c.id, read.yesNo(c.body, 'in_charge')) })],
    // A child or pet is renamed by any adult.
    ['PUT', at('household/people/:id'), async (c) => {
      const name = read.text(c.body, 'name');
      if (kindOf(c) === 'person') await upkeep(db, c.user.id, c.clock).renameMember(c.id, name);
      else {
        const animals = pets(db, c.user.id, c.clock);
        const { id: _id, photo: _photo, care_due: _due, next: _next, tag_list: _tags, care: _care, weights: _weights, ...own } = await animals.get(c.id);
        await animals.update(c.id, { ...own, name });
      }
      return { json: await mine(c).people() };
    }],
    ['POST', at('household/join'), async (c) => {
      await mine(c).join(kindOf(c), whole(c, 'keep'), whole(c, 'drop'));
      return { json: { people: await mine(c).people(), offers: await mine(c).joinOffers() } };
    }],
    ['POST', at('household/apart'), async (c) => {
      await mine(c).keepApart(kindOf(c), whole(c, 'keep'), whole(c, 'drop'));
      return { json: { offers: await mine(c).joinOffers() } };
    }],
  ];
}
