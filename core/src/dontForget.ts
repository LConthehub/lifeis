/**
 * "Don't forget": at most three quiet things on the front page for one person.
 *
 * Nothing about the things themselves is kept here. Each line is read from where it lives (the pantry, projects,
 * bills, chores and meters) and links back there. All that is saved is what the person pushed away: "Later" hides a line
 * for a week, "Not now" hides it until the thing changes (or 30 days). The card never counts what is late and
 * says nothing when nothing qualifies.
 */
import type { Db } from './db.ts';
import { kitchen } from './kitchen.ts';
import { shown as shownName } from './displayName.ts';
import { meterJumps, meters, roundUse, UNIT_WORDS } from './meters.ts';
import { Problem } from './problem.ts';
import { addDays, dayNumber, todayOf, type Clock } from './small.ts';
import { upkeep, type EveryUnit } from './upkeep.ts';

export const MOST_LINES = 3;
const LATER_DAYS = 7;
const NOT_NOW_DAYS = 30;
const AI_REMOVED_DAYS = 7;
const GAP_DAYS: Record<EveryUnit, number> = { day: 1, week: 7, month: 30, year: 365 };

export type Line = {
  /** pantry-12, project-3, job-5, bill-8, meter-2: what the person's Later and Not now are kept against. */
  key: string;
  text: string;
  /** The same words in two parts, for showing the name over what there is to say about it. */
  name: string;
  note: string;
  /** The page the line opens. */
  to: string;
  /** A chore or job can be done right from the line; its id, else null. */
  job_id: number | null;
};

type Candidate = Omit<Line, 'text'> & { score: number; sig: string; on: string[] };

/** The Home cards that already say a line, so the card does not say it twice. */
const pantryCards = ['pantry'];
const dueCards = ['days', 'upkeep'];

/** "12 days", "3 weeks", "4 months". */
export function span(days: number): string {
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 60) return `${Math.floor(days / 7)} weeks`;
  return `${Math.floor(days / 30)} months`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 3", with the year only when it is not this one. */
const shortDay = (day: string, today: string) =>
  `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}${day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${day.slice(0, 4)}`}`;

export function dontForget(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  async function candidates(): Promise<Candidate[]> {
    const day = today();
    const now = dayNumber(day);
    const found: Candidate[] = [];

    // For a person in charge: an AI app (or the in-app assistant) moved something to the trash in the last week.
    // Only who it was for, which AI, the part of Life Is and how many are kept, never what the things were.
    // One question: it finds nothing for anyone not in charge.
    {
      const removed = await db.all<{ id: number; by_name: string; area: string; count: number; who: string }>(
        `SELECT r.id, r.by_name, r.area, r.count, ${shownName('u')} AS who FROM ai_removals r JOIN users u ON u.id = r.owner_id
         WHERE r.at >= ? AND EXISTS (SELECT 1 FROM users me WHERE me.id = ? AND me.in_charge = 1) ORDER BY r.id DESC`, [addDays(day, -AI_REMOVED_DAYS), owner]);
      if (removed.length > 0) {
        const last = removed[0]!;
        const more = removed.length - 1;
        const note = `${last.by_name} moved ${last.count} from ${last.area} to the trash for ${last.who}` + (more > 0 ? `, and ${more} more time${more === 1 ? '' : 's'} this week` : '');
        found.push({ key: `aitrash-1`, name: 'AI removals', note, to: '/settings/ai#ai-apps', job_id: null, score: -10, sig: String(last.id), on: [] });
      }
    }

    // Food near or past its use-by date.
    for (const item of await kitchen(db, owner, clock).listPantry().then((p) => p.items)) {
      if (item.days_left === null || item.days_left > 2) continue;
      const left = item.days_left;
      const when = left < 0 ? 'past its use-by date' : left === 0 ? 'use by today' : left === 1 ? 'use by tomorrow' : `use within ${left} days`;
      found.push({ key: `pantry-${item.id}`, name: item.name, note: when, to: '/pantry', job_id: null, score: left, sig: item.expires_on ?? '', on: pantryCards });
    }

    // A meter whose use has jumped (the rule is in meters.ts). One question, however many meters there are.
    for (const { id, name, unit, jump } of await meterJumps(db, owner, day)) {
      const note = `about ${roundUse(jump.per_day)} ${UNIT_WORDS[unit]} a day since ${shortDay(jump.since, day)}, usually ${roundUse(jump.usual)}`;
      found.push({ key: `meter-${id}`, name, note, to: `/manual/meters/${id}`, job_id: null, score: 1.5, sig: jump.since, on: [] });
    }

    // A project of theirs left alone for two weeks or more.
    const projects = await db.all<{ id: number; name: string; updated_at: string; last_session: string | null }>(
      `SELECT p.id, p.name, p.updated_at, (SELECT MAX(s.day) FROM project_sessions s WHERE s.project_id = p.id) AS last_session
       FROM projects p WHERE p.owner_id = ? AND p.status IN ('active', 'planned')`, [owner]);
    for (const project of projects) {
      const touched = [project.updated_at.slice(0, 10), project.last_session ?? ''].sort().pop()!;
      const idle = now - dayNumber(touched);
      if (idle < 14) continue;
      found.push({ key: `project-${project.id}`, name: project.name, note: `untouched for ${span(idle)}`, to: `/projects/${project.id}`, job_id: null, score: 6, sig: touched, on: [] });
    }

    for (const job of await upkeep(db, owner, clock).list()) {
      // A bill or renewal that is due soon or late (one that pays itself is left out).
      if ((job.kind === 'bill' || job.kind === 'renewal') && !job.autopay && job.due.days_left !== null && job.due.days_left <= 7 && !job.due.needs_date) {
        const left = job.due.days_left;
        const when = left < 0 ? `due ${span(-left)} ago` : left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `due in ${left} days`;
        found.push({ key: `bill-${job.id}`, name: job.name, note: when, to: `/things/upkeep/${job.id}`, job_id: null, score: left + 0.5, sig: `${job.last_done?.day ?? ''}|${job.due.next_day ?? ''}`, on: left <= 2 ? dueCards : ['upkeep'] });
        continue;
      }
      // It's been a while: a chore or job of theirs, long past how often it is usually done.
      if ((job.kind === 'chore' || job.kind === 'job') && job.every && job.last_done && !job.pet && !job.member && (!job.assigned_to || job.assigned_to.id === owner)) {
        const gap = job.every.n * GAP_DAYS[job.every.unit];
        const since = now - dayNumber(job.last_done.day);
        if (since < Math.max(gap * 2, gap + 5)) continue;
        found.push({ key: `job-${job.id}`, name: job.name, note: `it's been a while (${span(since)})`, to: `/things/upkeep/${job.id}`, job_id: job.id, score: 4, sig: job.last_done.day, on: dueCards });
      }
    }
    return found.sort((a, b) => a.score - b.score || (`${a.name}: ${a.note}` < `${b.name}: ${b.note}` ? -1 : 1));
  }

  async function pushedAway(): Promise<Map<string, { until: string; sig: string | null }>> {
    const rows = await db.all<{ key: string; until: string; sig: string | null }>('SELECT key, until, sig FROM dont_forget_hidden WHERE user_id = ?', [owner]);
    return new Map(rows.map((r) => [r.key, r]));
  }

  return {
    /**
     * Up to three lines, the most pressing first; none when nothing qualifies. `shown` is the Home cards on screen:
     * what one of them already lists (food going off, a bill or chore due in the next three days) is left out.
     */
    async lines(shown: string[] = []): Promise<Line[]> {
      const day = today();
      const away = await pushedAway();
      return (await candidates())
        .filter((c) => {
          const hidden = away.get(c.key);
          return !(hidden && hidden.until > day && (hidden.sig === null || hidden.sig === c.sig)) && !c.on.some((card) => shown.includes(card));
        })
        .slice(0, MOST_LINES)
        .map(({ score: _score, sig: _sig, on: _on, ...line }) => ({ ...line, text: `${line.name}: ${line.note}` }));
    },

    /** Later: out of sight for a week. Not now: out of sight until the thing changes, or 30 days. */
    async push(key: string, action: string, shown: string[] = []): Promise<Line[]> {
      if (action !== 'later' && action !== 'notnow') throw new Problem(400, 'Choose Later or Not now');
      const found = (await candidates()).find((c) => c.key === key);
      if (!found) throw new Problem(404, "That reminder isn't here anymore. It may have been deleted.");
      // A jump in use that was seen stays away for as long as it lasts, here and on the meter's page.
      if (action === 'notnow' && key.startsWith('meter-')) {
        await meters(db, owner, clock).seen(Number(key.slice('meter-'.length)));
        return this.lines(shown);
      }
      await db.run(
        `INSERT INTO dont_forget_hidden (user_id, key, until, sig) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, key) DO UPDATE SET until = excluded.until, sig = excluded.sig`,
        [owner, key, addDays(today(), action === 'later' ? LATER_DAYS : NOT_NOW_DAYS), action === 'later' ? null : found.sig]);
      // Old rows are cleared as they lapse, so the table stays small.
      await db.run('DELETE FROM dont_forget_hidden WHERE user_id = ? AND until <= ?', [owner, today()]);
      return this.lines(shown);
    },
  };
}

export type DontForget = ReturnType<typeof dontForget>;
