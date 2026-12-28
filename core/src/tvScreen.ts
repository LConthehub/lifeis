/**
 * The TV screen: a copy of what a shared screen may show (the family screen's list), made by a signed-in adult and sent
 * to a TV the person paired. The TV keeps the copy and shows how old it is. This file only picks what goes in the copy;
 * tvCrypto (frontend/src/tvScreen.js) locks it and the phone or page sends it.
 *
 * What goes in: household events and plans with their title and time (never a note, never one marked just me), meals,
 * chores and home jobs by name, food to use up, the grocery list. Never a bill, a renewal, an amount, a medicine or a
 * note. Same list as the family screen (familyScreen.ts).
 */
import { calendar, type EntryKind } from './calendar.ts';
import type { Db } from './db.ts';
import { kitchen } from './kitchen.ts';
import { addDays, todayOf, type Clock } from './small.ts';
import { lateWords, upkeep } from './upkeep.ts';
import type { FamilyGrocery, FamilyLine } from './familyScreen.ts';

/** What the TV screen setting says is sent, after "What is sent:". */
export const TV_SCREEN_SENDS =
  "This week's events, plans, meals, chores and grocery list (titles and times only, nothing marked just for you), the colors of your look and, only if you choose it, smaller copies of pictures from the Immich albums you pick, locked with a key only this phone and the TV have, to the TV you paired on your home Wi-Fi. Nothing goes to the internet.";

export type TvSnapshot = { today: string; sent_at: string; lines: FamilyLine[]; groceries: FamilyGrocery[] };

const SHOWN_KINDS: EntryKind[] = ['event', 'plan', 'meal', 'use_by'];

export async function tvSnapshot(db: Db, user: number, clock: Clock = () => new Date(), days = 7): Promise<TvSnapshot> {
  const today = todayOf(clock);
  const entries = await calendar(db, user, clock).between(today, days);
  // Rows marked just me are the viewer's own, so the calendar shows them to the viewer. A TV is shared: leave them out.
  const justMeEvents = new Set((await db.all<{ id: number }>('SELECT id FROM events WHERE just_me = 1')).map((r) => r.id));
  const justMePlans = new Set((await db.all<{ name: string; start_day: string; end_day: string }>('SELECT name, start_day, end_day FROM plans WHERE just_me = 1')).map((p) => p.name));
  const lines: FamilyLine[] = [];
  for (const e of entries) {
    if (!SHOWN_KINDS.includes(e.kind)) continue;
    if (e.kind === 'event' && e.id !== null && justMeEvents.has(e.id)) continue;
    if (e.kind === 'plan' && justMePlans.has(e.title)) continue;
    lines.push({ kind: e.kind as FamilyLine['kind'], day: e.day, time: e.time, title: e.title, detail: e.kind === 'meal' ? e.detail : null });
  }
  for (const { day, job } of await upkeep(db, user, clock).dueBetween(today, days)) {
    if (job.kind !== 'chore' && job.kind !== 'job') continue;
    const who = job.member?.name ?? job.assigned_to?.name ?? null;
    lines.push({ kind: job.kind, day, time: null, title: job.name, detail: [lateWords(job, today), who].filter(Boolean).join(' · ') || null });
  }
  const order: FamilyLine['kind'][] = ['event', 'plan', 'meal', 'chore', 'job', 'use_by'];
  lines.sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '99').localeCompare(b.time ?? '99') || order.indexOf(a.kind) - order.indexOf(b.kind) || a.title.localeCompare(b.title));
  const groceries = (await kitchen(db, user, clock).listGrocery()).filter((g) => !g.done).map((g) => ({ id: g.id, label: g.label, amount: g.amount, done: false }));
  return { today, sent_at: clock().toISOString(), lines: lines.filter((l) => l.day <= addDays(today, days - 1)).slice(0, 120), groceries: groceries.slice(0, 80) };
}
