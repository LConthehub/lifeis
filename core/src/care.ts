/**
 * Caring for a parent: a person you look after. They are a household member with no sign-in, like a child, and everything about
 * them is filed under their name and kept out of your own lists: their visits (appointments and rides, with who is driving),
 * their contacts, their papers (the name and the date only, never the numbers on them) and a short dated care log.
 *
 * Their medicines are the ordinary medicines (medicines.ts) kept for that household member. This part only reads them.
 *
 * Whose: the person who keeps them (`owner_id`) sees and changes everything. The keeper can share them with chosen people in
 * Life Is (`care_shares`), say a sibling who helps: adults only, never a kid or helper sign-in. Someone it is shared with can look at everything, and can add to the care log
 * (and take away their own notes), and cannot change anything else. Nobody else sees any of it, the person in charge of the
 * house included. Sharing a person also shares their medicines, the way one medicine is shared.
 *
 * Life Is only keeps what is typed here and reminds. It never gives medical advice and never says anything about a medicine, a
 * visit or a note. Nothing here leaves the device. A visit is on the keeper's calendar (and on the calendar of those it is shared
 * with) as its own kind of entry, which no reminder, search, voice answer or AI app reads.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { shown } from './displayName.ts';
import { medicines, shareMedicineWithCare, type Medicine } from './medicines.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber, dayOrNull, labelKey, stamp, todayOf, type Clock } from './small.ts';
import { leaveTurns } from './turnKeys.ts';

export const MAX_CARE_PEOPLE = 10;
export const MAX_VISITS = 500;
export const MAX_CONTACTS = 100;
export const MAX_PAPERS = 100;
export const MAX_LOG = 2000;
export const VISIT_KINDS = ['appointment', 'ride'] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

export type CareInput = { name: string; relation?: string | null; emergency?: string | null; note?: string | null };
export type Visit = { id: number; kind: VisitKind; title: string; day: string; time: string | null; place: string | null; driver: string | null; note: string | null };
export type VisitInput = { kind: string; title: string; day: string; time?: string | null; place?: string | null; driver?: string | null; note?: string | null };
export type Contact = { id: number; name: string; role: string | null; phone: string | null; note: string | null };
export type ContactInput = { name: string; role?: string | null; phone?: string | null; note?: string | null };
export type Paper = { id: number; name: string; held_on: string | null; where_kept: string | null; note: string | null };
export type PaperInput = { name: string; held_on?: string | null; where_kept?: string | null; note?: string | null };
export type LogNote = { id: number; day: string; words: string; written_at: string; by: string | null; mine: boolean };
export type CareSummary = {
  id: number; member_id: number; name: string; relation: string | null; mine: boolean; keeper: string | null;
  next_visit: { title: string; day: string; time: string | null; kind: VisitKind } | null;
};
export type CareMedicine = Pick<Medicine, 'id' | 'name' | 'dose' | 'when_taken' | 'left' | 'days_left' | 'refill_soon' | 'reason' | 'note'
  | 'prescriber_name' | 'prescriber_phone' | 'pharmacy_name' | 'pharmacy_phone' | 'mine' | 'keeper'>;
export type CareRoutine = { name: string; times: { name: string; at: string | null; steps: string[] }[] };
export type Care = CareSummary & {
  emergency: string | null; note: string | null;
  /** Whom they are shared with (user ids): only the keeper sees this. */
  people: number[];
  /** The people they could be shared with: only for the keeper. */
  people_list: { id: number; name: string }[];
  visits: Visit[]; past_visits: Visit[]; contacts: Contact[]; papers: Paper[]; log: LogNote[]; medicines: CareMedicine[]; routines: CareRoutine[];
};
export type CareList = { mine: CareSummary[]; shared: CareSummary[] };
/** One visit on the calendar. */
export type CareCalendarVisit = { care_id: number; person: string; kind: VisitKind; title: string; day: string; time: string | null; place: string | null; driver: string | null };

type Row = { id: number; owner_id: number; member_id: number; name: string; relation: string | null; emergency: string | null; note: string | null; keeper: string | null };
const SELECT = `SELECT c.id, c.owner_id, c.member_id, hm.name, c.relation, c.emergency, c.note, ${shown('k')} AS keeper
  FROM care_people c JOIN household_members hm ON hm.id = c.member_id JOIN users k ON k.id = c.owner_id`;
/** What a person may see: their own, and the ones shared with them, if they are an adult. Needs the viewer twice. */
const SEEN = '(c.owner_id = ? OR EXISTS (SELECT 1 FROM care_shares x JOIN users xu ON xu.id = x.user_id AND xu.kind = \'adult\' WHERE x.care_id = c.id AND x.user_id = ?))';

const NOT_HERE = "That person isn't here anymore. They may have been taken out of Caring for.";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const phoneOk = (text: string | null) => text === null || /^[0-9 ()+\-.,x#]{3,40}$/i.test(text);

/**
 * Papers are kept by name and date only. A run of eight digits or more (an account, a policy, an ID or a Social Security number,
 * with or without spaces and dashes) is refused, so the numbers on them are never kept here. A date is not a number on a paper.
 */
export function hasPaperNumber(text: string | null): boolean {
  if (!text) return false;
  const bare = text.replace(/\d{4}-\d{2}-\d{2}/g, ' ').replace(/\d{1,2}[/.]\d{1,2}[/.]\d{2,4}/g, ' ').replace(/\b\d{1,2}:\d{2}\b/g, ' ');
  return /(?:\d[ -]?){8,}/.test(bare);
}
const NO_NUMBERS = "There's a long number in this. Take out any account, policy, ID or Social Security number, then save again.";

/** The visits on the calendar of one person between two days (both included): those they keep, and those shared with them. */
export async function careVisitsBetween(db: Db, viewer: number, start: string, end: string): Promise<CareCalendarVisit[]> {
  return db.all<CareCalendarVisit>(
    `SELECT c.id AS care_id, hm.name AS person, v.kind, v.title, v.day, v.time, v.place, v.driver
     FROM care_visits v JOIN care_people c ON c.id = v.care_id JOIN household_members hm ON hm.id = c.member_id
     WHERE v.day >= ? AND v.day <= ? AND ${SEEN} ORDER BY v.day, v.time, v.id`, [start, end, viewer, viewer]);
}

export type Restored = {
  name: string; relation: string | null; emergency: string | null; note: string | null; people: number[];
};

export function care(db: Db, viewer: number, clock: Clock = () => new Date()) {
  const now = () => stamp(clock());
  const today = () => todayOf(clock);

  async function seen(q: Queries, id: number): Promise<Row> {
    const row = await q.get<Row>(`${SELECT} WHERE c.id = ? AND ${SEEN}`, [id, viewer, viewer]);
    if (!row) throw new Problem(404, NOT_HERE);
    return row;
  }
  async function owned(q: Queries, id: number): Promise<Row> {
    const row = await q.get<Row>(`${SELECT} WHERE c.id = ? AND c.owner_id = ?`, [id, viewer]);
    if (!row) throw new Problem(404, NOT_HERE);
    return row;
  }

  async function summary(q: Queries, r: Row): Promise<CareSummary> {
    const next = await q.get<{ title: string; day: string; time: string | null; kind: VisitKind }>(
      'SELECT title, day, time, kind FROM care_visits WHERE care_id = ? AND day >= ? ORDER BY day, time, id LIMIT 1', [r.id, today()]);
    const mine = r.owner_id === viewer;
    return { id: r.id, member_id: r.member_id, name: r.name, relation: r.relation, mine, keeper: mine ? null : r.keeper, next_visit: next ?? null };
  }

  function tidyPerson(input: CareInput) {
    const name = clean(input.name, 60);
    if (!name) throw new Problem(400, 'Say their name');
    return { name, relation: clean(input.relation, 60), emergency: clean(input.emergency, 3000), note: clean(input.note, 3000) };
  }

  function tidyVisit(input: VisitInput) {
    const title = clean(input.title, 120);
    if (!title) throw new Problem(400, 'Say what it is: the dentist, a ride to the clinic');
    if (!(VISIT_KINDS as readonly string[]).includes(input.kind)) throw new Problem(400, 'A visit is an appointment or a ride');
    if (!input.day) throw new Problem(400, 'Pick the day');
    dayNumber(input.day);
    const time = clean(input.time, 5);
    if (time !== null && !TIME.test(time)) throw new Problem(400, 'A time is written like 14:30');
    return { kind: input.kind as VisitKind, title, day: input.day, time, place: clean(input.place, 200), driver: clean(input.driver, 80), note: clean(input.note, 1000) };
  }

  function tidyContact(input: ContactInput) {
    const name = clean(input.name, 100);
    if (!name) throw new Problem(400, 'Give them a name');
    const phone = clean(input.phone, 40);
    if (!phoneOk(phone)) throw new Problem(400, 'A phone number is digits, with spaces, dashes or brackets');
    return { name, role: clean(input.role, 100), phone, note: clean(input.note, 1000) };
  }

  function tidyPaper(input: PaperInput) {
    const name = clean(input.name, 120);
    if (!name) throw new Problem(400, 'Give the paper a name');
    const held = dayOrNull(input.held_on);
    const where = clean(input.where_kept, 200);
    const note = clean(input.note, 500);
    if (hasPaperNumber(name) || hasPaperNumber(where) || hasPaperNumber(note)) throw new Problem(400, NO_NUMBERS);
    return { name, held_on: held, where_kept: where, note };
  }

  async function count(q: Queries, table: string, id: number): Promise<number> {
    return (await q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE care_id = ?`, [id]))?.n ?? 0;
  }

  async function routinesOf(q: Queries, member: number): Promise<CareRoutine[]> {
    const rows = await q.all<{ routine: string; routine_id: number; time: string; time_id: number; at: string | null; words: string | null }>(
      `SELECT r.name AS routine, r.id AS routine_id, t.name AS time, t.id AS time_id, t.at_time AS at, s.words
       FROM routines r JOIN routine_times t ON t.routine_id = r.id LEFT JOIN routine_steps s ON s.time_id = t.id AND s.medicine_id IS NULL
       WHERE r.for_member = ? AND r.kind = 'plain' ORDER BY r.sort_order, r.id, t.sort_order, t.id, s.sort_order, s.id`, [member]);
    const out: CareRoutine[] = [];
    for (const row of rows) {
      if (!row.words) continue;
      let routine = out.find((r) => r.name === row.routine);
      if (!routine) { routine = { name: row.routine, times: [] }; out.push(routine); }
      let time = routine.times.find((t) => t.name === row.time);
      if (!time) { time = { name: row.time, at: row.at, steps: [] }; routine.times.push(time); }
      time.steps.push(row.words);
    }
    return out;
  }

  async function whole(q: Queries, r: Row): Promise<Care> {
    const base = await summary(q, r);
    const mine = base.mine;
    const day = today();
    const visits = await q.all<Visit>('SELECT id, kind, title, day, time, place, driver, note FROM care_visits WHERE care_id = ? AND day >= ? ORDER BY day, time, id', [r.id, day]);
    const past = await q.all<Visit>('SELECT id, kind, title, day, time, place, driver, note FROM care_visits WHERE care_id = ? AND day < ? ORDER BY day DESC, time DESC, id DESC LIMIT 20', [r.id, day]);
    const contacts = await q.all<Contact>('SELECT id, name, role, phone, note FROM care_contacts WHERE care_id = ? ORDER BY name COLLATE NOCASE, id', [r.id]);
    const papers = await q.all<Paper>('SELECT id, name, held_on, where_kept, note FROM care_papers WHERE care_id = ? ORDER BY held_on DESC, name COLLATE NOCASE, id', [r.id]);
    const log = (await q.all<{ id: number; day: string; words: string; written_at: string; author_id: number | null; by: string | null }>(
      `SELECT l.id, l.day, l.words, l.written_at, l.author_id, ${shown('u')} AS by FROM care_log l LEFT JOIN users u ON u.id = l.author_id
       WHERE l.care_id = ? ORDER BY l.day DESC, l.written_at DESC, l.id DESC LIMIT 200`, [r.id]))
      .map((l): LogNote => ({ id: l.id, day: l.day, words: l.words, written_at: l.written_at, by: l.author_id === viewer ? 'you' : l.by, mine: l.author_id === viewer }));
    const list = await medicines(db, viewer, clock).list();
    const meds = [...list.mine, ...list.shared].filter((m) => m.for_kind === 'member' && m.for_id === r.member_id).map((m): CareMedicine => ({
      id: m.id, name: m.name, dose: m.dose, when_taken: m.when_taken, left: m.left, days_left: m.days_left, refill_soon: m.refill_soon, reason: m.reason, note: m.note,
      prescriber_name: m.prescriber_name, prescriber_phone: m.prescriber_phone, pharmacy_name: m.pharmacy_name, pharmacy_phone: m.pharmacy_phone, mine: m.mine, keeper: m.keeper,
    }));
    return {
      ...base, emergency: r.emergency, note: r.note,
      people: mine ? (await q.all<{ user_id: number }>("SELECT s.user_id FROM care_shares s JOIN users u ON u.id = s.user_id AND u.kind = 'adult' WHERE s.care_id = ? ORDER BY s.user_id", [r.id])).map((x) => x.user_id) : [],
      people_list: mine ? await q.all<{ id: number; name: string }>(`SELECT u.id, ${shown('u')} AS name FROM users u WHERE u.id != ? AND u.kind = 'adult' ORDER BY name COLLATE NOCASE, u.id`, [viewer]) : [],
      visits, past_visits: past, contacts, papers, log, medicines: meds, routines: await routinesOf(q, r.member_id),
    };
  }

  return {
    /** The people the viewer looks after, and those shared with them. */
    async list(): Promise<CareList> {
      const rows = await db.all<Row>(`${SELECT} WHERE ${SEEN} ORDER BY hm.name COLLATE NOCASE, c.id`, [viewer, viewer]);
      const all: CareSummary[] = [];
      for (const r of rows) all.push(await summary(db, r));
      return { mine: all.filter((c) => c.mine), shared: all.filter((c) => !c.mine) };
    },

    async get(id: number): Promise<Care> {
      return whole(db, await seen(db, id));
    },

    /** Takes someone into Caring for. They become a household member with no sign-in (or the one of that name already there). */
    async create(input: CareInput): Promise<Care> {
      const t = tidyPerson(input);
      const id = await atomic(db, async (tx) => {
        if (((await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM care_people WHERE owner_id = ?', [viewer]))?.n ?? 0) >= MAX_CARE_PEOPLE) throw new Problem(400, `Life Is keeps ${MAX_CARE_PEOPLE} people in Caring for at most`);
        const members = await tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE owner_id = ? AND shared = 0', [viewer]);
        const same = members.find((m) => labelKey(m.name) === labelKey(t.name));
        if (same && (await tx.get('SELECT 1 AS one FROM care_people WHERE member_id = ?', [same.id]))) throw new Problem(409, `${t.name} is already in Caring for`);
        if (!same && members.length >= 30) throw new Problem(400, 'A household holds 30 people at most');
        const member = same?.id ?? (await tx.run('INSERT INTO household_members (owner_id, name, created_at) VALUES (?, ?, ?)', [viewer, t.name, now()])).lastId;
        return (await tx.run('INSERT INTO care_people (owner_id, member_id, relation, emergency, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [viewer, member, t.relation, t.emergency, t.note, now()])).lastId;
      });
      return whole(db, await seen(db, id));
    },

    async update(id: number, input: CareInput): Promise<Care> {
      const t = tidyPerson(input);
      await atomic(db, async (tx) => {
        const row = await owned(tx, id);
        const members = await tx.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE owner_id = ? AND id != ?', [viewer, row.member_id]);
        if (members.some((m) => labelKey(m.name) === labelKey(t.name))) throw new Problem(409, `${t.name} is already in your household`);
        await tx.run('UPDATE household_members SET name = ? WHERE id = ?', [t.name, row.member_id]);
        await tx.run('UPDATE care_people SET relation = ?, emergency = ?, note = ? WHERE id = ?', [t.relation, t.emergency, t.note, id]);
      });
      return whole(db, await seen(db, id));
    },

    /** Takes them out of Caring for, with everything filed under their name, their medicines and their routines. */
    async remove(id: number): Promise<void> {
      await atomic(db, async (tx) => {
        const row = await owned(tx, id);
        // A medicine is a step in a routine: the steps go first, then the household member, who takes the rest with them.
        await tx.run('DELETE FROM routine_steps WHERE medicine_id IN (SELECT id FROM medicines WHERE for_member = ?)', [row.member_id]);
        await leaveTurns(tx, `m${row.member_id}`, todayOf(clock));
        await tx.run('DELETE FROM household_members WHERE id = ? AND owner_id = ?', [row.member_id, viewer]);
      });
    },

    /** Share them with exactly these people (an empty list: with nobody). Their medicines are shared with the same people. Only the keeper. */
    async shareWith(id: number, people: number[]): Promise<{ people: number[] }> {
      return atomic(db, async (tx) => {
        const row = await owned(tx, id);
        const wanted = [...new Set(people)];
        if (wanted.length > 50 || !wanted.every((p) => Number.isInteger(p) && p > 0)) throw new Problem(400, 'Pick people from the list');
        for (const person of wanted) {
          if (person === viewer || !(await tx.get("SELECT id FROM users WHERE id = ? AND kind = 'adult'", [person]))) throw new Problem(400, 'Pick people from the list');
        }
        const before = (await tx.all<{ user_id: number }>('SELECT user_id FROM care_shares WHERE care_id = ?', [id])).map((x) => x.user_id);
        await tx.run('DELETE FROM care_shares WHERE care_id = ?', [id]);
        for (const person of wanted) await tx.run('INSERT INTO care_shares (care_id, user_id, created_at) VALUES (?, ?, ?)', [id, person, now()]);
        for (const gone of before.filter((p) => !wanted.includes(p))) {
          await tx.run('DELETE FROM medicine_shares WHERE user_id = ? AND medicine_id IN (SELECT id FROM medicines WHERE for_member = ? AND owner_id = ?)', [gone, row.member_id, viewer]);
        }
        for (const m of await tx.all<{ id: number }>('SELECT id FROM medicines WHERE for_member = ? AND owner_id = ?', [row.member_id, viewer])) await shareMedicineWithCare(tx, m.id, now());
        return { people: wanted.sort((a, b) => a - b) };
      });
    },

    // ---------- visits: appointments and rides ----------
    async addVisit(id: number, input: VisitInput): Promise<Care> {
      await owned(db, id);
      const t = tidyVisit(input);
      if ((await count(db, 'care_visits', id)) >= MAX_VISITS) throw new Problem(400, `Life Is keeps ${MAX_VISITS} visits for one person at most`);
      await db.run('INSERT INTO care_visits (care_id, kind, title, day, time, place, driver, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, t.kind, t.title, t.day, t.time, t.place, t.driver, t.note, now()]);
      return this.get(id);
    },
    async updateVisit(id: number, visit: number, input: VisitInput): Promise<Care> {
      await owned(db, id);
      const t = tidyVisit(input);
      const done = await db.run('UPDATE care_visits SET kind = ?, title = ?, day = ?, time = ?, place = ?, driver = ?, note = ? WHERE id = ? AND care_id = ?',
        [t.kind, t.title, t.day, t.time, t.place, t.driver, t.note, visit, id]);
      if (done.changes === 0) throw new Problem(404, "That visit isn't here anymore.");
      return this.get(id);
    },
    async removeVisit(id: number, visit: number): Promise<Care> {
      await owned(db, id);
      await db.run('DELETE FROM care_visits WHERE id = ? AND care_id = ?', [visit, id]);
      return this.get(id);
    },

    // ---------- contacts ----------
    async addContact(id: number, input: ContactInput): Promise<Care> {
      await owned(db, id);
      const t = tidyContact(input);
      if ((await count(db, 'care_contacts', id)) >= MAX_CONTACTS) throw new Problem(400, `Life Is keeps ${MAX_CONTACTS} contacts for one person at most`);
      await db.run('INSERT INTO care_contacts (care_id, name, role, phone, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, t.name, t.role, t.phone, t.note, now()]);
      return this.get(id);
    },
    async updateContact(id: number, contact: number, input: ContactInput): Promise<Care> {
      await owned(db, id);
      const t = tidyContact(input);
      const done = await db.run('UPDATE care_contacts SET name = ?, role = ?, phone = ?, note = ? WHERE id = ? AND care_id = ?', [t.name, t.role, t.phone, t.note, contact, id]);
      if (done.changes === 0) throw new Problem(404, "That contact isn't here anymore.");
      return this.get(id);
    },
    async removeContact(id: number, contact: number): Promise<Care> {
      await owned(db, id);
      await db.run('DELETE FROM care_contacts WHERE id = ? AND care_id = ?', [contact, id]);
      return this.get(id);
    },

    // ---------- papers: the name and the date, never the numbers ----------
    async addPaper(id: number, input: PaperInput): Promise<Care> {
      await owned(db, id);
      const t = tidyPaper(input);
      if ((await count(db, 'care_papers', id)) >= MAX_PAPERS) throw new Problem(400, `Life Is keeps ${MAX_PAPERS} papers for one person at most`);
      await db.run('INSERT INTO care_papers (care_id, name, held_on, where_kept, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, t.name, t.held_on, t.where_kept, t.note, now()]);
      return this.get(id);
    },
    async updatePaper(id: number, paper: number, input: PaperInput): Promise<Care> {
      await owned(db, id);
      const t = tidyPaper(input);
      const done = await db.run('UPDATE care_papers SET name = ?, held_on = ?, where_kept = ?, note = ? WHERE id = ? AND care_id = ?', [t.name, t.held_on, t.where_kept, t.note, paper, id]);
      if (done.changes === 0) throw new Problem(404, "That paper isn't here anymore.");
      return this.get(id);
    },
    async removePaper(id: number, paper: number): Promise<Care> {
      await owned(db, id);
      await db.run('DELETE FROM care_papers WHERE id = ? AND care_id = ?', [paper, id]);
      return this.get(id);
    },

    // ---------- the care log: short dated notes ----------
    /** Adds a note, by the keeper or by someone it is shared with. The day is today unless given, and not a day to come. */
    async addNote(id: number, words: string, day?: string | null): Promise<Care> {
      await seen(db, id);
      const text = clean(words, 600);
      if (!text) throw new Problem(400, 'Write the note');
      const on = dayOrNull(day) ?? today();
      if (on > addDays(today(), 1)) throw new Problem(400, "A note can't be for a day that hasn't come yet");
      if ((await count(db, 'care_log', id)) >= MAX_LOG) throw new Problem(400, `The care log holds ${MAX_LOG} notes at most`);
      await db.run('INSERT INTO care_log (care_id, author_id, day, words, written_at) VALUES (?, ?, ?, ?, ?)', [id, viewer, on, text, now()]);
      return this.get(id);
    },
    /** Takes a note away: its writer can, and so can the keeper. */
    async removeNote(id: number, note: number): Promise<Care> {
      const row = await seen(db, id);
      const found = await db.get<{ author_id: number | null }>('SELECT author_id FROM care_log WHERE id = ? AND care_id = ?', [note, id]);
      if (!found) throw new Problem(404, "That note isn't here anymore.");
      if (row.owner_id !== viewer && found.author_id !== viewer) throw new Problem(403, 'Only whoever wrote a note, or whoever keeps this person, can take it away');
      await db.run('DELETE FROM care_log WHERE id = ?', [note]);
      return this.get(id);
    },

    /** The coming visits for the calendar, of the people the viewer keeps or has been shared. */
    async visitsBetween(start: string, end: string): Promise<CareCalendarVisit[]> {
      return careVisitsBetween(db, viewer, start, end);
    },
  };
}

export type CareOf = ReturnType<typeof care>;

/** Puts a person from a download back for their keeper, with what was filed under their name. Gives the household member's id. */
export async function restoreCare(q: Queries, owner: number, r: Restored, at: string): Promise<{ id: number; member: number; fresh: boolean }> {
  const members = await q.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE owner_id = ? AND shared = 0', [owner]);
  const same = members.find((m) => labelKey(m.name) === labelKey(r.name));
  const member = same?.id ?? (await q.run('INSERT INTO household_members (owner_id, name, created_at) VALUES (?, ?, ?)', [owner, r.name, at])).lastId;
  const have = await q.get<{ id: number }>('SELECT id FROM care_people WHERE member_id = ?', [member]);
  let id = have?.id;
  let fresh = false;
  if (id === undefined) {
    id = (await q.run('INSERT INTO care_people (owner_id, member_id, relation, emergency, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', [owner, member, r.relation, r.emergency, r.note, at])).lastId;
    fresh = true;
  }
  for (const person of [...new Set(r.people)]) {
    if (person !== owner) await q.run("INSERT OR IGNORE INTO care_shares (care_id, user_id, created_at) SELECT ?, id, ? FROM users WHERE id = ? AND kind = 'adult'", [id, at, person]);
  }
  return { id, member, fresh };
}
