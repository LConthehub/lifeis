/** Caring for a parent: a person you look after, filed under their name, private to you, shared with chosen people, and in the download. */
import { beforeEach, expect, it } from 'vitest';
import { calendar } from '../src/calendar.ts';
import { callTool, type Live, type SectionId } from '../src/connector.ts';
import { care, hasPaperNumber, restoreCare } from '../src/care.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { medicines } from '../src/medicines.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { reminders } from '../src/reminders.ts';
import { search } from '../src/search.ts';
import { upkeep } from '../src/upkeep.ts';
import { voice } from '../src/voice.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let hank: number;
let loretta: number;
let charlie: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const cared = (who: number) => care(db, who, clock);
const meds = (who: number) => medicines(db, who, clock);

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  hank = await person('hank');
  loretta = await person('loretta');
  charlie = await person('charlie');
});

/** Hank looks after Loretta's mother, "Mom Quillfeather", with a bit of everything filed. */
async function fill() {
  const mom = await cared(hank).create({ name: 'Mom Quillfeather', relation: 'my mother', emergency: 'Call 911, then Dr. Ames', note: 'Likes the window seat' });
  await cared(hank).addVisit(mom.id, { kind: 'appointment', title: 'Heart clinic', day: '2046-03-08', time: '09:30', place: 'Oak Clinic', driver: 'Hank' });
  await cared(hank).addVisit(mom.id, { kind: 'ride', title: 'Ride to the pharmacy', day: '2046-03-06', driver: 'Loretta' });
  await cared(hank).addVisit(mom.id, { kind: 'appointment', title: 'Eyes', day: '2046-02-20', time: '14:00' });
  await cared(hank).addContact(mom.id, { name: 'Dr. Ames', role: 'Heart doctor', phone: '555-0100', note: 'Ask for Dana' });
  await cared(hank).addPaper(mom.id, { name: 'Power of attorney', held_on: '2044-06-01', where_kept: 'Gray folder in the desk', note: 'Signed copy' });
  await cared(hank).addNote(mom.id, 'Ate well, a good day', '2046-03-04');
  await meds(hank).create({ name: 'Lisinopril', dose: '10 mg', when_taken: 'with breakfast', left: 20, for_member: mom.member_id, make: ['Morning'] });
  return mom;
}

it('files a person under their name as a household member, kept out of the chores', async () => {
  const mom = await fill();
  const full = await cared(hank).get(mom.id);
  expect([full.name, full.relation, full.mine, full.emergency]).toEqual(['Mom Quillfeather', 'my mother', true, 'Call 911, then Dr. Ames']);
  expect(full.visits.map((v) => v.title)).toEqual(['Ride to the pharmacy', 'Heart clinic']);
  expect(full.past_visits.map((v) => v.title)).toEqual(['Eyes']);
  expect(full.contacts.map((c) => c.name)).toEqual(['Dr. Ames']);
  expect(full.papers.map((p) => [p.name, p.held_on])).toEqual([['Power of attorney', '2044-06-01']]);
  expect(full.log.map((n) => [n.day, n.words, n.by])).toEqual([['2046-03-04', 'Ate well, a good day', 'you']]);
  // Their medicines are the ordinary ones, kept for that household member.
  expect(full.medicines.map((m) => [m.name, m.dose])).toEqual([['Lisinopril', '10 mg']]);
  expect((await meds(hank).list()).subjects.map((s) => s.name)).toContain('Mom Quillfeather');
  // They are not in the chores, and cannot be taken out of the household from there.
  expect(await upkeep(db, hank, clock).members()).toEqual([]);
  expect(await upkeep(db, hank, clock).removeMember(mom.member_id)).toEqual([]);
  expect((await cared(hank).get(mom.id)).name).toBe('Mom Quillfeather');
  await expect(cared(hank).create({ name: 'mom quillfeather' })).rejects.toEqual(problem(409));
  await expect(cared(hank).create({ name: ' ' })).rejects.toEqual(problem(400));
});

it('puts the visits on the calendar under their name, in a kind nothing else reads', async () => {
  await fill();
  const days = await calendar(db, hank, clock).between('2046-03-05', 7);
  const care_ = days.filter((e) => e.kind === 'care');
  expect(care_.map((e) => [e.day, e.time, e.title, e.detail])).toEqual([
    ['2046-03-06', null, 'Mom Quillfeather: Ride to the pharmacy', 'Ride · Loretta is driving'],
    ['2046-03-08', '09:30', 'Mom Quillfeather: Heart clinic', 'Appointment · Hank is driving · Oak Clinic'],
  ]);
  expect(care_[0]!.link).toMatch(/^\/care\/\d+$/);
  // The reminders' own look at the calendar takes only dates and outside events: no care visit is among them.
  expect(JSON.stringify((await reminders(db, hank, clock).digest()).lines)).not.toContain('Quillfeather');
  expect(await calendar(db, loretta, clock).between('2046-03-05', 7)).toEqual([]);
});

it('is private to the keeper, and shared only with the people chosen, who can look and add to the log', async () => {
  const mom = await fill();
  for (const other of [loretta, charlie]) {
    expect(await cared(other).list()).toEqual({ mine: [], shared: [] });
    await expect(cared(other).get(mom.id)).rejects.toEqual(problem(404));
    await expect(cared(other).addNote(mom.id, 'Mine')).rejects.toEqual(problem(404));
    await expect(cared(other).shareWith(mom.id, [charlie])).rejects.toEqual(problem(404));
    expect(await search(db, other, 'Quillfeather')).toEqual([]);
    expect(await search(db, other, 'Lisinopril')).toEqual([]);
  }
  await expect(cared(hank).shareWith(mom.id, [hank])).rejects.toEqual(problem(400));
  await expect(cared(hank).shareWith(mom.id, [99999])).rejects.toEqual(problem(400));
  expect(await cared(hank).shareWith(mom.id, [loretta])).toEqual({ people: [loretta] });

  const theirs = await cared(loretta).list();
  expect(theirs.mine).toEqual([]);
  expect(theirs.shared.map((c) => [c.name, c.keeper])).toEqual([['Mom Quillfeather', 'hank']]);
  const seen = await cared(loretta).get(mom.id);
  expect([seen.mine, seen.people, seen.people_list]).toEqual([false, [], []]);
  expect(seen.visits).toHaveLength(2);
  // The medicines are shared with them too, to look at only: and one made later is shared as well.
  expect(seen.medicines.map((m) => [m.name, m.mine])).toEqual([['Lisinopril', false]]);
  await meds(hank).create({ name: 'Vitamin D', for_member: mom.member_id });
  expect((await cared(loretta).get(mom.id)).medicines.map((m) => m.name)).toEqual(['Lisinopril', 'Vitamin D']);
  await expect(meds(loretta).update((await meds(loretta).list()).shared[0]!.id, { name: 'Changed' })).rejects.toEqual(problem(404));
  // Their calendar shows the visits too.
  expect((await calendar(db, loretta, clock).between('2046-03-05', 7)).filter((e) => e.kind === 'care')).toHaveLength(2);

  // They can add a note and take their own away; nothing else is theirs to change.
  const afterNote = await cared(loretta).addNote(mom.id, 'Called at noon, sounded tired', '2046-03-05');
  expect(afterNote.log.map((n) => [n.words, n.by, n.mine])).toEqual([['Called at noon, sounded tired', 'you', true], ['Ate well, a good day', 'hank', false]]);
  const theirNote = afterNote.log[0]!;
  await expect(cared(loretta).removeNote(mom.id, afterNote.log[1]!.id)).rejects.toEqual(problem(403));
  await expect(cared(loretta).addVisit(mom.id, { kind: 'ride', title: 'x', day: '2046-03-09' })).rejects.toEqual(problem(404));
  await expect(cared(loretta).addContact(mom.id, { name: 'x' })).rejects.toEqual(problem(404));
  await expect(cared(loretta).update(mom.id, { name: 'x' })).rejects.toEqual(problem(404));
  await expect(cared(loretta).remove(mom.id)).rejects.toEqual(problem(404));
  expect((await cared(hank).get(mom.id)).log.map((n) => n.by)).toEqual(['loretta', 'you']);
  // The keeper can take away any note.
  expect((await cared(hank).removeNote(mom.id, theirNote.id)).log).toHaveLength(1);

  // Unsharing takes it, and the medicines, away from them again.
  await cared(hank).shareWith(mom.id, []);
  expect(await cared(loretta).list()).toEqual({ mine: [], shared: [] });
  expect((await meds(loretta).list()).shared).toEqual([]);
  expect(await calendar(db, loretta, clock).between('2046-03-05', 7)).toEqual([]);
});

it('keeps papers by name and date only: a number on one is refused, a date is not', async () => {
  const mom = await cared(hank).create({ name: 'Mom' });
  for (const bad of [{ name: 'Insurance 123-45-6789' }, { name: 'Passport', note: 'No. 1234567 8' }, { name: 'Bank', where_kept: 'Account 99887766' }]) {
    await expect(cared(hank).addPaper(mom.id, bad)).rejects.toEqual(problem(400));
  }
  const ok = await cared(hank).addPaper(mom.id, { name: 'Will', held_on: '2040-01-02', note: 'Renewed 2044-06-01, see page 3' });
  expect(ok.papers).toHaveLength(1);
  expect(hasPaperNumber('Call 555-0100')).toBe(false);
  expect(hasPaperNumber('ID 123456789')).toBe(true);
  await expect(cared(hank).addPaper(mom.id, { name: 'Will', held_on: '2040-13-45' })).rejects.toEqual(problem(400));
});

it('checks what it is given', async () => {
  const mom = await cared(hank).create({ name: 'Mom' });
  await expect(cared(hank).addVisit(mom.id, { kind: 'party', title: 'x', day: '2046-03-09' })).rejects.toEqual(problem(400));
  await expect(cared(hank).addVisit(mom.id, { kind: 'ride', title: ' ', day: '2046-03-09' })).rejects.toEqual(problem(400));
  await expect(cared(hank).addVisit(mom.id, { kind: 'ride', title: 'x', day: '2046-03-09', time: '25:00' })).rejects.toEqual(problem(400));
  await expect(cared(hank).addContact(mom.id, { name: 'x', phone: 'call me' })).rejects.toEqual(problem(400));
  await expect(cared(hank).addNote(mom.id, '  ')).rejects.toEqual(problem(400));
  await expect(cared(hank).addNote(mom.id, 'x', '2046-05-01')).rejects.toEqual(problem(400));
  await expect(cared(hank).updateVisit(mom.id, 9999, { kind: 'ride', title: 'x', day: '2046-03-09' })).rejects.toEqual(problem(404));
});

it('taking them out of Caring for takes everything filed under their name, their medicines too', async () => {
  const mom = await fill();
  await cared(hank).remove(mom.id);
  expect(await cared(hank).list()).toEqual({ mine: [], shared: [] });
  expect((await meds(hank).list()).mine).toEqual([]);
  expect(await db.get('SELECT COUNT(*) AS n FROM care_visits')).toEqual({ n: 0 });
  expect(await db.get('SELECT COUNT(*) AS n FROM care_log')).toEqual({ n: 0 });
  expect(await db.get('SELECT COUNT(*) AS n FROM household_members')).toEqual({ n: 0 });
});

it('is in the download, and comes back whole for the same person, with who it was shared with and who wrote each note', async () => {
  const mom = await fill();
  await cared(hank).shareWith(mom.id, [loretta]);
  await cared(loretta).addNote(mom.id, 'Called at noon', '2046-03-05');
  await cared(hank).addPaper(mom.id, { name: 'Medicare card', held_on: '2043-02-01', where_kept: 'Wallet' });
  const files = (await splitDownload((await exportEverything(db, hank, clock)).bytes)).files;
  expect(Object.keys(files)).toContain('caring.csv');
  expect(files['README.txt']).toContain('caring.csv');
  expect(files['caring.csv']).toContain('Heart clinic');
  expect(files['caring.csv']).toContain('Gray folder in the desk');
  expect(files['caring.csv']).toContain('loretta');
  // They are not among the chores' household, so the household file does not carry them.
  expect(files['household.csv']).not.toContain('Quillfeather');
  // And nobody else's download carries them.
  for (const other of [loretta, charlie]) {
    const theirs = (await splitDownload((await exportEverything(db, other, clock)).bytes)).files;
    expect(Object.values(theirs).some((t) => t.includes('Quillfeather'))).toBe(false);
  }

  // Back into a fresh Life Is, for the same person.
  const fresh = memoryDb();
  expect(await migrate(fresh)).toBe(LATEST);
  for (const name of ['hank', 'loretta']) await fresh.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name]);
  const hank2 = 1;
  const loretta2 = 2;
  const done = await bringInDownload(fresh, hank2, files, ['household', 'care', 'medicines'], clock);
  expect(done.kinds.find((k) => k.key === 'care')).toMatchObject({ ok: true, found: 1, fresh: 1 });
  const back = await care(fresh, hank2, clock).list();
  expect(back.mine.map((c) => [c.name, c.relation])).toEqual([['Mom Quillfeather', 'my mother']]);
  const whole = await care(fresh, hank2, clock).get(back.mine[0]!.id);
  expect(whole.emergency).toBe('Call 911, then Dr. Ames');
  expect(whole.note).toBe('Likes the window seat');
  expect(whole.visits.map((v) => [v.title, v.kind, v.day, v.time, v.place, v.driver])).toEqual([
    ['Ride to the pharmacy', 'ride', '2046-03-06', null, null, 'Loretta'], ['Heart clinic', 'appointment', '2046-03-08', '09:30', 'Oak Clinic', 'Hank']]);
  expect(whole.past_visits.map((v) => v.title)).toEqual(['Eyes']);
  expect(whole.contacts.map((c) => [c.name, c.role, c.phone, c.note])).toEqual([['Dr. Ames', 'Heart doctor', '555-0100', 'Ask for Dana']]);
  expect(whole.papers.map((p) => [p.name, p.held_on, p.where_kept])).toEqual([['Power of attorney', '2044-06-01', 'Gray folder in the desk'], ['Medicare card', '2043-02-01', 'Wallet']]);
  expect(whole.log.map((n) => [n.day, n.words, n.by])).toEqual([['2046-03-05', 'Called at noon', 'loretta'], ['2046-03-04', 'Ate well, a good day', 'you']]);
  expect(whole.people).toEqual([loretta2]);
  // The medicines came back for the same person, and are shared with the same people.
  expect(whole.medicines.map((m) => m.name)).toEqual(['Lisinopril']);
  expect((await medicines(fresh, loretta2, clock).list()).shared.map((m) => m.name)).toEqual(['Lisinopril']);
  expect((await upkeep(fresh, hank2, clock).members())).toEqual([]);

  // Again: nothing is doubled.
  const again = await bringInDownload(fresh, hank2, files, ['household', 'care', 'medicines'], clock);
  expect(again.kinds.find((k) => k.key === 'care')).toMatchObject({ found: 1, fresh: 0, already: 1 });
  const twice = await care(fresh, hank2, clock).get(back.mine[0]!.id);
  expect([twice.visits.length, twice.past_visits.length, twice.contacts.length, twice.papers.length, twice.log.length, twice.medicines.length]).toEqual([2, 1, 1, 2, 2, 1]);
});

it('an older download, without the file, still comes back in', async () => {
  await fill();
  const files = (await splitDownload((await exportEverything(db, hank, clock)).bytes)).files;
  delete files['caring.csv'];
  const done = await bringInDownload(db, charlie, files, ['care'], clock);
  expect(done.kinds.map((k) => [k.key, k.ok, k.found])).toEqual([['care', true, 0]]);
  expect(await cared(charlie).list()).toEqual({ mine: [], shared: [] });
});

it('refuses a paper that carries a number when it comes back from a download', async () => {
  await cared(hank).create({ name: 'Mom' });
  const files = (await splitDownload((await exportEverything(db, hank, clock)).bytes)).files;
  files['caring.csv'] = `${files['caring.csv']!.trimEnd()}\r\nMom,paper,Insurance 123-45-6789,,,,,,,,,,\r\nMom,paper,Will,2040-01-02,,,,,Desk,,,,\r\n`;
  const done = await bringInDownload(db, charlie, files, ['care'], clock);
  expect(done.kinds[0]!.skipped.length).toBe(1);
  const mom = (await cared(charlie).list()).mine[0]!;
  expect((await cared(charlie).get(mom.id)).papers.map((p) => p.name)).toEqual(['Will']);
});

it('keeps the visits of a person you look after out of the reminders, the voice answers and the AI connector', async () => {
  const mom = await cared(hank).create({ name: 'Mom Quillfeather' });
  // One today and one tomorrow, so the reminders and the spoken day would take them if they looked at care visits at all.
  await cared(hank).addVisit(mom.id, { kind: 'appointment', title: 'Heart clinic', day: '2046-03-05', time: '09:30', place: 'Oak Clinic' });
  await cared(hank).addVisit(mom.id, { kind: 'ride', title: 'Ride to the pharmacy', day: '2046-03-06' });
  const seen = (await calendar(db, hank, clock).between('2046-03-05', 3)).filter((e) => e.kind === 'care');
  expect(seen).toHaveLength(2); // the visits are there for the person themselves
  const words = ['Quillfeather', 'Heart clinic', 'pharmacy', 'Oak Clinic'];
  const clean = (what: string, text: string) => { for (const w of words) expect([what, w, text.includes(w)]).toEqual([what, w, false]); };

  clean('reminders', JSON.stringify(await reminders(db, hank, clock).digest()));
  const say = voice(db, hank, clock);
  clean('voice today', await say.today(true));
  clean('voice week', await say.week());
  clean('voice dinner', await say.dinner());

  const sections: SectionId[] = ['kitchen', 'calendar', 'things', 'projects', 'lists', 'money', 'jottings'];
  const made = await db.run(
    "INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude on my iPad', ?, 0, 'aaa', 'bbb', '2046-03-01T10:00:00+00:00')",
    [hank, sections.join(',')]);
  const live: Live = { id: made.lastId, owner: hank, name: 'Claude on my iPad', sections, may_add: false };
  for (const tool of ['get_calendar', 'get_meals', 'get_projects', 'get_lists', 'get_spending', 'find_things']) clean('connector ' + tool, await callTool(db, clock, live, tool, {}));
});

it('a share kept for a kid, from before only adults could be picked, shares no medicine and does not come back from a download', async () => {
  const mom = await fill();
  const kid = (await db.run("INSERT INTO users (username, password_hash, created_at, kind) VALUES ('george', 'x', 'now', 'kid')")).lastId;
  await db.run("INSERT INTO care_shares (care_id, user_id, created_at) VALUES (?, ?, 'now')", [mom.id, kid]);
  await meds(hank).create({ name: 'Added later', for_member: mom.member_id });
  expect(await db.all('SELECT medicine_id FROM medicine_shares WHERE user_id = ?', [kid])).toEqual([]);
  expect((await cared(kid).list()).shared).toEqual([]);
  await db.run('DELETE FROM care_shares');
  await restoreCare(db, hank, { name: 'Mom Quillfeather', relation: null, emergency: null, note: null, people: [kid, loretta] }, 'now');
  expect((await db.all<{ user_id: number }>('SELECT user_id FROM care_shares')).map((s) => s.user_id)).toEqual([loretta]);
});
