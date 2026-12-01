/** Small things every section needs: the time, days, and tidying what was typed. */
import { Problem } from './problem.ts';
import { cut } from './recipeText.ts';

/**
 * What time it is. The tests give their own.
 *
 * A clock may also say what day it is where the person is (`today`). The server needs that: it keeps time in
 * UTC, and at nine in the evening in Chicago its own date is already tomorrow.
 */
export type Clock = (() => Date) & { today?: () => string; dayOf?: (at: Date) => string };

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** The moment, as the database keeps it: 2046-03-05T18:30:00+00:00. */
export const stamp = (at: Date) => at.toISOString().slice(0, 19) + '+00:00';

/** The day where the person is, as 2046-03-05. */
export const localDay = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** Today where the person is: what the clock says if it knows, otherwise the day on this computer. */
export const todayOf = (clock: Clock) => clock.today?.() ?? localDay(clock());

/** Time zones that were asked about, kept so one is built once. Capped, so made-up names can't fill memory. */
const ZONES = new Map<string, Intl.DateTimeFormat>();
const MAX_ZONES = 64;
function zoneFormat(zone: string): Intl.DateTimeFormat {
  let f = ZONES.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (ZONES.size >= MAX_ZONES) ZONES.delete(ZONES.keys().next().value!);
    ZONES.set(zone, f);
  }
  return f;
}
/** How many zones are kept (for a test of the cap). */
export const zonesKept = () => ZONES.size;

/** The day and time it is now in a time zone (or here, without one). Throws for a zone this computer doesn't know. */
export function zoneNow(now: Date, zone: string | null): { day: string; time: string } {
  if (!zone) return { day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
  const parts = Object.fromEntries(zoneFormat(zone).formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Whether a name is a time zone this computer knows (plain, short names only). */
export function zoneKnown(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !/^[A-Za-z0-9_+\-/]{1,64}$/.test(zone)) return false;
  try { zoneFormat(zone); return true; } catch { return false; }
}

/** A clock's own, given the time zone the person is in: `today` and `dayOf` both follow it. */
export function clockInZone(clock: Clock, zone: string): Clock {
  return Object.assign(() => clock(), { today: () => zoneNow(clock(), zone).day, dayOf: (at: Date) => zoneNow(at, zone).day });
}

/**
 * The person's own day for a moment that was saved in UTC (a stamp). With a clock that knows the zone, that day
 * is in the zone; otherwise it is the day on this computer, which is right for a phone keeping its own data.
 * A day with no time stays as it is. Anything that isn't a moment gives its first ten characters, as before.
 */
export function dayOfStamp(clock: Clock, saved: string | null | undefined): string {
  const text = String(saved ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(text);
  if (!m) return text.slice(0, 10);
  const at = new Date(`${m[1]}T${m[2]!.length === 5 ? `${m[2]}:00` : m[2]}${m[3] ? (m[3].length === 5 ? `${m[3].slice(0, 3)}:${m[3].slice(3)}` : m[3]) : 'Z'}`);
  if (Number.isNaN(at.getTime())) return text.slice(0, 10);
  try { return clock.dayOf ? clock.dayOf(at) : localDay(at); } catch { return text.slice(0, 10); }
}

/** The person's own month (2046-03) for a saved moment. */
export const monthOfStamp = (clock: Clock, saved: string | null | undefined) => dayOfStamp(clock, saved).slice(0, 7);

/** A day as a count of days, so two can be taken apart. Refuses anything that isn't a real day. */
export function dayNumber(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const at = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) throw new Problem(400, 'A day is written like 2046-03-05');
  return at / DAY;
}

export const addDays = (day: string, days: number) => new Date((dayNumber(day) + days) * DAY).toISOString().slice(0, 10);

/** A day that was given, checked; or null when none was. */
export function dayOrNull(day: string | null | undefined): string | null {
  if (!day) return null;
  dayNumber(day);
  return day;
}

/** What was typed, without the space around it and no longer than `limit`; null when nothing is left. */
export const clean = (text: string | null | undefined, limit = 2000) => cut((text ?? '').trim(), limit) || null;

export const rounded = (n: number, places: number) => Number(n.toFixed(places));
export const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The form of a name used to tell whether two are the same: "Fabric", " fabric " and "FABRIC" are. Unlike an
 * ingredient's key, this keeps every alphabet as it is.
 */
export const labelKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** What kind of picture these bytes are, going by how they begin; null when they aren't one Life Is keeps. */
export function pictureType(bytes: Uint8Array): string | null {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}
