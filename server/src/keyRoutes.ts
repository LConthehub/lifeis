/**
 * The addresses for personal keys (/api/keys, for the person signed in) and for the voice shortcuts a key opens
 * (/api/voice, for a key and nothing else). What a voice says and does is core/'s voice.ts; this reads what was
 * sent and passes it on. A key never opens any other address, and a session cookie never opens these.
 */
import { KEY_ACTIONS, readPut, voice, type Db, type KeyAction } from '../../core/src/index.ts';
import * as auth from './auth.ts';
import { read, Refusal, type Context, type Reply, type Route } from './http.ts';
import { deleteKey, listKeys, makeKey, MOST_KEYS, REFUSED, turnKey } from './personalKeys.ts';
import { changeApiKey, deleteApiKey, listApiKeys, makeApiKey, MOST_API_KEYS } from './apiKeys.ts';

const ID = '(\\d{1,15})';

export function keyRoutes(db: Db, tools: { clock: auth.Clock; demo: boolean }): Route[] {
  const refuseWait = (wait: number) => { if (wait) throw new Refusal(429, `Too many failed attempts. Try again in ${wait} seconds.`); };
  /** Making a key needs the password again: a key outlives the session that made it. A wrong one is counted like one at sign-in. */
  async function confirmPassword(c: Context, password: string): Promise<void> {
    const counted = auth.countedFor(c.user.username, c.ip, c.shared);
    refuseWait(await auth.secondsToWait(db, counted, tools.clock));
    const found = await auth.checkLogin(db, c.user.username, password);
    if (!found || found.id !== c.user.id) {
      await auth.countFailure(db, counted, tools.clock);
      throw new Refusal(400, 'That password is wrong');
    }
  }
  const state = async (c: Context) => ({ actions: KEY_ACTIONS, most: MOST_KEYS, keys: await listKeys(db, c.user.id) });
  const notDemo = () => { if (tools.demo) throw new Refusal(403, "Keys can't be made in the demo: everyone shares it"); };
  return [
    ['GET', /^\/api\/keys$/, async (c) => ({ json: await state(c) })],
    ['POST', /^\/api\/keys$/, async (c) => {
      notDemo();
      await confirmPassword(c, read.text(c.body, 'password'));
      const made = await makeKey(db, c.user.id, { name: read.text(c.body, 'name'), can: read.texts(c.body, 'can') }, tools.clock);
      // The only time the key is shown: it is not kept, only a scrambled form of it.
      return { status: 201, json: { key: made.key, made: made.info, ...await state(c) } };
    }],
    ['PUT', new RegExp(`^/api/keys/${ID}$`), async (c) => {
      await turnKey(db, c.user.id, c.id, read.yesNo(c.body, 'on'));
      return { json: await state(c) };
    }],
    ['DELETE', new RegExp(`^/api/keys/${ID}$`), async (c) => {
      await deleteKey(db, c.user.id, c.id);
      return { json: await state(c) };
    }],

    // API keys, for a person's own scripts and tools (apiKeys.ts). A hosted Life Is only: the phone app has none of these.
    ['GET', /^\/api\/api-keys$/, async (c) => ({ json: { ...await listApiKeys(db, c.user.id), most: MOST_API_KEYS } })],
    ['POST', /^\/api\/api-keys$/, async (c) => {
      if (tools.demo) throw new Refusal(403, "API keys can't be made in the demo: everyone shares it");
      await confirmPassword(c, read.text(c.body, 'password'));
      const made = await makeApiKey(db, c.user.id, { name: read.text(c.body, 'name'), grants: c.body.grants, kid: read.maybeWhole(c.body, 'for_kid') }, tools.clock);
      // The only time the key is shown: it is not kept, only a scrambled form of it.
      return { status: 201, json: { key: made.key, made: made.info, ...await listApiKeys(db, c.user.id), most: MOST_API_KEYS } };
    }],
    ['PUT', new RegExp(`^/api/api-keys/${ID}$`), async (c) => {
      await changeApiKey(db, c.user.id, c.id, {
        ...(Object.hasOwn(c.body, 'on') ? { on: read.yesNo(c.body, 'on') } : {}),
        ...(Object.hasOwn(c.body, 'grants') ? { grants: c.body.grants } : {}),
      });
      return { json: { ...await listApiKeys(db, c.user.id), most: MOST_API_KEYS } };
    }],
    ['DELETE', new RegExp(`^/api/api-keys/${ID}$`), async (c) => {
      await deleteApiKey(db, c.user.id, c.id);
      return { json: { ...await listApiKeys(db, c.user.id), most: MOST_API_KEYS } };
    }],
  ];
}

const plain = (text: string): Reply => ({ body: Buffer.from(text, 'utf8'), headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export function voiceRoutes(db: Db): Route[] {
  /** Runs `work` only if the key may do `action`. The words that come back are the answer, spoken as they are. */
  const only = (action: KeyAction, work: (c: Context, say: ReturnType<typeof voice>) => Promise<string>) => async (c: Context): Promise<Reply> => {
    if (!c.key) throw new Refusal(401, REFUSED);
    if (!c.key.can.includes(action)) throw new Refusal(403, "That key isn't allowed to do that.");
    return plain(await work(c, voice(db, c.key.owner, c.clock)));
  };
  return [
    ['GET', /^\/api\/voice\/groceries$/, only('groceries_read', (c, say) => say.whatToBuy(c.query.get('store')))],
    ['POST', /^\/api\/voice\/groceries$/, only('groceries_add', (c, say) => say.addGroceries(read.text(c.body, 'text')))],
    ['GET', /^\/api\/voice\/dinner$/, only('meals_read', (_c, say) => say.dinner())],
    ['GET', /^\/api\/voice\/week$/, only('meals_read', (_c, say) => say.week())],
    ['GET', /^\/api\/voice\/today$/, only('today_read', (c, say) => say.today(Boolean(c.key?.can.includes('meals_read'))))],
    ['POST', /^\/api\/voice\/jottings$/, only('jotting_add', (c, say) => say.addJotting(read.text(c.body, 'text')))],
    ['POST', /^\/api\/voice\/put$/, only('thing_put', (c, say) => {
      // "I put the egg cooker in the hall closet" whole, or the thing and the place sent apart.
      const apart = read.maybeText(c.body, 'thing') !== null && read.maybeText(c.body, 'place') !== null;
      const said = apart ? { thing: read.text(c.body, 'thing'), place: read.text(c.body, 'place') } : readPut(read.text(c.body, 'text'));
      return say.putThing(said.thing, said.place);
    })],
    ['GET', /^\/api\/voice\/where$/, only('thing_where', (c, say) => say.whereIs(c.query.get('thing') ?? c.query.get('text') ?? ''))],
    ['POST', /^\/api\/voice\/where$/, only('thing_where', (c, say) => say.whereIs(read.maybeText(c.body, 'thing') ?? read.text(c.body, 'text')))],
    ['POST', /^\/api\/voice\/reminders$/, only('reminder_add', (c, say) => say.addReminder(read.text(c.body, 'text'), read.maybeText(c.body, 'when') ?? read.maybeText(c.body, 'time')))],
  ];
}
