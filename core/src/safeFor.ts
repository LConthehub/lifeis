/**
 * "Safe for": whether a kitchen thing can go in the oven, the microwave, on the stove, in the dishwasher, in the freezer
 * or under the broiler.
 *
 * A missing answer is "unsure", and that is the only way it is said: there is no row for it. An answer is never
 * guessed, never worked out from the material or anything else, and never filled in for someone. Life Is keeps what the
 * person types and does not decide that something is safe.
 */
import type { Queries } from './db.ts';
import { Problem } from './problem.ts';
import { clean } from './small.ts';

export const SAFE_USES = ['oven', 'microwave', 'stovetop', 'dishwasher', 'freezer', 'broiler'] as const;
export type SafeUse = (typeof SAFE_USES)[number];
export const STOVES = ['gas', 'electric', 'induction'] as const;
export type Stove = (typeof STOVES)[number];
export const MIN_TEMP_F = 100;
export const MAX_TEMP_F = 1000;
export const MAX_SAFE_NOTE = 200;

export type SafeAnswer = {
  use: SafeUse;
  answer: 'yes' | 'no' | 'unsure';
  /** The highest temperature in °F. Only for the oven or broiler, and only with a yes. */
  max_temp_f: number | null;
  /** Which stoves. Only for the stovetop, and only with a yes. Empty: not said. */
  stoves: Stove[];
  note: string | null;
};
/** What is sent to say or change an answer. 'unsure' takes the answer back. */
export type SafeForInput = { use: string; answer: string; max_temp_f?: number | null; stoves?: string[] | null; note?: string | null };

type Checked = { use: SafeUse; answer: 'yes' | 'no' | 'unsure'; max_temp_f: number | null; stoves: Stove[]; note: string | null };

const isUse = (use: unknown): use is SafeUse => typeof use === 'string' && (SAFE_USES as readonly string[]).includes(use);

/** A list of answers, checked. Says what is wrong in plain words. A use left out is left as it is. */
export function checkedSafeFor(list: unknown): Checked[] {
  if (!Array.isArray(list)) throw new Problem(400, 'Safe for is a list: one answer for each use');
  const out: Checked[] = [];
  for (const one of list as SafeForInput[]) {
    if (!one || typeof one !== 'object' || !isUse(one.use)) throw new Problem(400, `Pick the use: ${SAFE_USES.join(', ')}`);
    const use = one.use;
    if (out.some((o) => o.use === use)) throw new Problem(400, `The ${use} is in the list twice`);
    if (one.answer !== 'yes' && one.answer !== 'no' && one.answer !== 'unsure') throw new Problem(400, `For the ${use}, say yes, no or not sure`);
    const answer = one.answer;
    const temp = one.max_temp_f ?? null;
    if (temp !== null) {
      if (!(use === 'oven' || use === 'broiler') || answer !== 'yes') throw new Problem(400, 'A highest temperature goes only with a yes for the oven or the broiler');
      if (!Number.isInteger(temp) || temp < MIN_TEMP_F || temp > MAX_TEMP_F) throw new Problem(400, `The highest temperature is a whole number from ${MIN_TEMP_F} to ${MAX_TEMP_F} degrees F`);
    }
    let stoves: Stove[] = [];
    if (one.stoves !== undefined && one.stoves !== null) {
      if (!Array.isArray(one.stoves) || one.stoves.some((s) => !(STOVES as readonly string[]).includes(s))) throw new Problem(400, `Stoves can be ${STOVES.join(', ')}`);
      if (one.stoves.length > 0 && (use !== 'stovetop' || answer !== 'yes')) throw new Problem(400, 'Stoves go only with a yes for the stovetop');
      stoves = STOVES.filter((s) => (one.stoves as string[]).includes(s));
    }
    let note: string | null = null;
    if (one.note !== undefined && one.note !== null) {
      if (typeof one.note !== 'string') throw new Problem(400, 'A note is words');
      const said = one.note.trim();
      if (said.length > MAX_SAFE_NOTE) throw new Problem(400, `A note can be ${MAX_SAFE_NOTE} characters at most`);
      if (said && answer === 'unsure') throw new Problem(400, 'A note goes with a yes or a no');
      note = clean(said, MAX_SAFE_NOTE);
    }
    out.push({ use, answer, max_temp_f: temp, stoves, note });
  }
  return out;
}

/** Keep these answers for a thing. A yes or a no is kept; "unsure" takes the row away. Uses not in the list are left alone. */
export async function saveSafeFor(q: Queries, itemId: number, list: Checked[]): Promise<void> {
  for (const one of list) {
    if (one.answer === 'unsure') {
      await q.run('DELETE FROM item_safe_for WHERE item_id = ? AND use = ?', [itemId, one.use]);
      continue;
    }
    await q.run(
      `INSERT INTO item_safe_for (item_id, use, answer, max_temp_f, stoves, note) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id, use) DO UPDATE SET answer = excluded.answer, max_temp_f = excluded.max_temp_f, stoves = excluded.stoves, note = excluded.note`,
      [itemId, one.use, one.answer, one.max_temp_f, one.stoves.length ? one.stoves.join(',') : null, one.note]);
  }
}

type Row = { item_id: number; use: SafeUse; answer: 'yes' | 'no'; max_temp_f: number | null; stoves: string | null; note: string | null };

/** All six uses, in order, from the rows kept: a use with no row is "unsure". */
export function allSix(rows: Row[]): SafeAnswer[] {
  return SAFE_USES.map((use) => {
    const row = rows.find((r) => r.use === use);
    if (!row) return { use, answer: 'unsure' as const, max_temp_f: null, stoves: [], note: null };
    return {
      use, answer: row.answer === 'yes' ? 'yes' as const : 'no' as const,
      max_temp_f: row.answer === 'yes' && (use === 'oven' || use === 'broiler') ? row.max_temp_f : null,
      stoves: row.answer === 'yes' && use === 'stovetop' && row.stoves ? STOVES.filter((s) => row.stoves!.split(',').includes(s)) : [],
      note: row.note,
    };
  });
}

/** Every answer kept for a person's things, by thing. */
export async function safeForByItem(q: Queries, owner: number): Promise<Map<number, Row[]>> {
  const out = new Map<number, Row[]>();
  for (const row of await q.all<Row>(
    'SELECT s.item_id, s.use, s.answer, s.max_temp_f, s.stoves, s.note FROM item_safe_for s JOIN items i ON i.id = s.item_id WHERE i.owner_id = ?', [owner])) {
    out.set(row.item_id, [...(out.get(row.item_id) ?? []), row]);
  }
  return out;
}

/**
 * "microwave safe", "Oven-safe", "not dishwasher safe": what was asked, or null when the words are something else.
 * A plain "X safe" wants the things answered yes. "not X safe" wants the things answered no: it never returns the yes list.
 */
export function readSafeQuestion(text: string): { use: SafeUse; answer: 'yes' | 'no' } | null {
  const m = /^(not\s+|non[-\s]?)?(oven|microwave|stovetop|dishwasher|freezer|broiler)[-\s]+safe$/i.exec(text.trim().replace(/\s+/g, ' '));
  if (!m) return null;
  return { use: m[2]!.toLowerCase() as SafeUse, answer: m[1] ? 'no' : 'yes' };
}

/** A short plain line about an answer, for a search result: "Oven safe up to 450°F. No lid." */
export function safeLine(a: SafeAnswer): string {
  const words = a.answer === 'yes' ? `${a.use[0]!.toUpperCase()}${a.use.slice(1)} safe` : `Not ${a.use} safe`;
  const more = [a.max_temp_f !== null ? `up to ${a.max_temp_f}°F` : '', a.stoves.length ? `on ${a.stoves.join(', ')}` : ''].filter(Boolean).join(' ');
  return [more ? `${words} ${more}` : words, a.note].filter(Boolean).join('. ');
}
