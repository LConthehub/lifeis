/**
 * "Say what each thing is": off by default, for browser notifications and the phone as for ntfy. Off, no title, body
 * or hidden data a lock screen could show names a thing, a medicine, a checkup, a recipe or a pet, for every kind of
 * notification and every way that carries one. On, the real words come back.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Answer, Fetcher } from '../src/connections.ts';
import { checkups } from '../src/checkups.ts';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { medicines } from '../src/medicines.ts';
import { pets } from '../src/pets.ts';
import { prep, prepDue } from '../src/prep.ts';
import { countWords, reminders, type Digest, type PushSender } from '../src/reminders.ts';
import { routines, routinesDue } from '../src/routines.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let partner: number;
// 2046-03-05 is a Monday.
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });

/** Every name in the sample household. None may be read on a lock screen unless the person chose to say what each thing is. */
const NAMES = /alarms|Thaw the chicken|Roast chicken|Heart pill|George|Dentist|Morrison|Feed the dog|Hank/i;

let seen: { way: string; title: string; body: string; url: string }[];
const push: PushSender = async (_to, message) => { seen.push({ way: 'push', ...message }); return 'sent'; };
let posted: { url: string; headers: Record<string, string>; body: string }[];
const fetcher: Fetcher = async (url, headers, send) => {
  posted.push({ url, headers, body: send?.body ?? '' });
  return { status: 200, type: 'text/plain', json: async () => ({}), bytes: async () => new Uint8Array() } as Answer;
};
const tools = { fetcher, push };

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
const browser = (who: number) => reminders(db, who, clock, tools).addBrowser({ endpoint: `https://push.example/${who}/abcdefghijk`, p256dh: 'B'.repeat(40), auth: 'a'.repeat(16), label: 'Laptop' });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
  partner = await person('partner');
  seen = []; posted = [];
  // A household full of names.
  await upkeep(db, owner, clock).create({ name: 'Test the alarms', every_n: 1, every_unit: 'month' });
  await checkups(db, owner, clock).create({ name: 'Dentist with Dr Morrison', every_n: 6, every_unit: 'month', last_on: '2045-09-05' });
  const dog = await pets(db, owner, clock).create({ name: 'George', species: 'dog' });
  await medicines(db, owner, clock).create({ name: 'Heart pill', for_pet: dog.id, left: 14, make: ['Morning', 'Evening'] });
  await medicines(db, owner, clock).setShowNames(true); // the medicine switch is on: still no name while "say what each thing is" is off
  await upkeep(db, owner, clock).addMember('Hank');
});

it('is off by default, for browser notifications and the phone, and is each person\'s own', async () => {
  const mine = reminders(db, owner, clock, tools);
  expect((await mine.settings()).say).toEqual({ push: false, phone: false });
  await mine.save({ say: { phone: true } });
  expect((await mine.settings()).say).toEqual({ push: false, phone: true });
  await mine.save({ say: { push: true } });
  expect((await mine.settings()).say).toEqual({ push: true, phone: true });
  await mine.save({ say: { phone: false } });
  expect((await mine.settings()).say).toEqual({ push: true, phone: false });
  // Another person starts private and is not changed by it.
  expect((await reminders(db, partner, clock, tools).settings()).say).toEqual({ push: false, phone: false });
  // Anything but a plain yes in what was kept is private.
  await db.run("UPDATE user_settings SET value = ? WHERE user_id = ? AND key = 'reminders'", [JSON.stringify({ say: { push: 'yes', phone: 1 } }), owner]);
  expect((await mine.settings()).say).toEqual({ push: false, phone: false });
});

it('the morning reminder by browser says only how many while "say what each thing is" is off, and the real words when it is on', async () => {
  const mine = reminders(db, owner, clock, tools);
  await mine.save({ push: true }); await browser(owner);
  const d = await mine.digest();
  expect(d.lines.length).toBeGreaterThan(2);
  expect(JSON.stringify(d)).toMatch(NAMES); // the digest itself, on the person's own page, still has them
  expect((await mine.send(d, 'push')).sent).toEqual(['push']);
  expect(seen).toEqual([{ way: 'push', ...countWords(d.lines.length), url: '/' }]);
  expect(JSON.stringify(seen)).not.toMatch(NAMES);
  expect(seen[0]!.body).toBe(`${d.lines.length} things need you today. Open Life Is to see what.`);

  seen = [];
  await mine.save({ say: { push: true } });
  await mine.send(d, 'push');
  expect(seen[0]!.title).toBe(`Life Is: ${d.title}`);
  expect(seen[0]!.body).toContain('Test the alarms');
});

it('a quiet day and a single line say how many, never the name, and a single line still opens its page', async () => {
  const lonely = reminders(db, partner, clock, tools);
  await lonely.save({ push: true }); await browser(partner);
  const one: Digest = { day: '2046-03-05', lines: [{ kind: 'upkeep', icon: '', title: 'Secret thing', detail: 'due today', link: '/things/upkeep/4', urgent: true }], title: 'Secret thing', text: '' };
  await lonely.send(one, 'push');
  expect(seen[0]).toEqual({ way: 'push', title: 'Life Is: 1 thing today', body: '1 thing needs you today. Open Life Is to see what.', url: '/things/upkeep/4' });
  seen = [];
  await lonely.send({ day: '2046-03-05', lines: [], title: 'Nothing needs you today', text: '' }, 'push');
  expect([seen[0]!.title, seen[0]!.body]).toEqual(['Life Is: nothing today', 'Nothing needs you today.']);
});

it('a finished cooking timer says only that a timer is done unless chosen, by browser and by ntfy', async () => {
  const mine = reminders(db, owner, clock, tools);
  await mine.save({ push: true, ntfy: { server: 'https://ntfy.example.org', topic: 'abcdef123456', detail: 'count' } }); await browser(owner);
  const note: Digest = { day: '', lines: [], title: 'Timer done: Simmer the secret sauce', text: 'Your cooking timer has ended.',
    single: { title: 'Timer done: Simmer the secret sauce', body: 'Your cooking timer has ended.', link: '/recipes/7', hidden: { title: 'Timer done', body: 'A timer is done.' } } };
  await mine.send(note);
  expect(seen).toEqual([{ way: 'push', title: 'Timer done', body: 'A timer is done.', url: '/recipes/7' }]);
  expect([posted[0]!.headers.Title, posted[0]!.body]).toEqual(['Timer done', 'A timer is done.']);
  expect(JSON.stringify([seen, posted])).not.toMatch(/secret|Simmer/i);
  seen = []; posted = [];
  await mine.save({ say: { push: true }, ntfy: { server: 'https://ntfy.example.org', topic: 'abcdef123456', detail: 'full' } });
  await mine.send(note);
  expect(seen[0]!.title).toBe('Timer done: Simmer the secret sauce');
  expect(posted[0]!.headers.Title).toBe('Timer done: Simmer the secret sauce');
});

it('prep steps and routine times, by browser and by ntfy, name nothing while it is off', async () => {
  const k = kitchen(db, owner, clock);
  const r = (await k.createRecipe({ title: 'Roast chicken', ingredients_text: '1 chicken' })).id;
  await prep(db, owner, clock).setRecipeSteps(r, [{ words: 'Thaw the chicken', rule: 'night_before', at: '20:00' }]);
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: r });
  await routines(db, owner, clock).create({ name: 'Feed the dog', for_user: owner, times: [{ name: 'Feed the dog', at: '21:00', steps: [{ words: 'Fill the bowl' }] }] });
  const mine = reminders(db, owner, clock, tools);
  await mine.save({ push: true, zone: 'UTC', say: { push: false }, ntfy: { server: 'https://ntfy.example.org', topic: 'abcdef123456', detail: 'count' } }); await browser(owner);
  const prepped = await prepDue(db, new Date(Date.UTC(2046, 2, 5, 20, 0)), tools);
  const routined = await routinesDue(db, new Date(Date.UTC(2046, 2, 5, 21, 0)), tools);
  expect([prepped[0]?.sent, routined[0]?.sent]).toEqual([['ntfy', 'push'], ['ntfy', 'push']]);
  expect(seen).toHaveLength(2);
  expect(JSON.stringify([seen, posted])).not.toMatch(NAMES);
  expect(JSON.stringify([seen, posted])).not.toMatch(/Fill the bowl|chicken/i);
  expect(seen.map((s) => s.body)).toEqual(['1 thing needs you today. Open Life Is to see what.', '1 thing needs you today. Open Life Is to see what.']);
  expect(posted.map((p) => p.headers.Title)).toEqual(['Life Is: 1 thing today', 'Life Is: 1 thing today']);

  // Chosen on, the step and the routine are named again (a new day, so each goes once more).
  await mine.save({ say: { push: true } });
  await db.run('DELETE FROM prep_sent'); await db.run('DELETE FROM routine_sent');
  seen = [];
  await prepDue(db, new Date(Date.UTC(2046, 2, 5, 20, 0)), tools);
  await routinesDue(db, new Date(Date.UTC(2046, 2, 5, 21, 0)), tools);
  expect(seen.map((s) => s.title)).toEqual(['Life Is: Thaw the chicken', 'Life Is: Feed the dog']);
});

it('medicine refills, checkups and things never reach a notification by name while it is off, whatever the medicine switch says', async () => {
  const mine = reminders(db, owner, clock, tools);
  await mine.save({ push: true, ntfy: { server: 'https://ntfy.example.org', topic: 'abcdef123456', detail: 'count' } }); await browser(owner);
  const d = await mine.digest();
  const text = JSON.stringify(d.lines);
  expect(text).toMatch(/Refill: Heart pill/); // the switch is on, so the person's own page names it
  expect(text).toMatch(/Checkup: Dentist/);
  await mine.send(d);
  expect(JSON.stringify([seen, posted])).not.toMatch(NAMES);
  // Chosen on for the browser, the switch for names still decides about the medicine.
  await medicines(db, owner, clock).setShowNames(false);
  await mine.save({ say: { push: true } });
  seen = [];
  const quiet = await mine.digest();
  await mine.send(quiet, 'push');
  expect(seen[0]!.body).toContain('A refill is coming up');
  expect(seen[0]!.body).not.toMatch(/Heart pill|George/);
  expect(seen[0]!.body).toContain('Checkup: Dentist with Dr Morrison');
});

it('email is the person\'s own inbox and keeps its words', async () => {
  const d = await reminders(db, owner, clock, tools).digest();
  expect(d.text).toContain('Test the alarms');
});

it('countWords is the same sentence the phone says (frontend/src/device/phoneWords.js)', async () => {
  const file = new URL('../../frontend/src/device/phoneWords.js', import.meta.url).href;
  const phone = await import(/* @vite-ignore */ file) as { countWords: (n: number) => { title: string; body: string } };
  for (const n of [0, 1, 2, 9]) expect(phone.countWords(n)).toEqual(countWords(n));
}, 30_000);   // reads in every Spanish word file first, which is slow on a busy computer
