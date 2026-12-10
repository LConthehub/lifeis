/**
 * Sections on and off, for the whole household.
 *
 * Not everyone wants everything: a household may not want to keep an inventory, or a pantry. A person in charge turns
 * a section off, and it is tucked away: out of the bottom bar, the menus, search and the cards on Home. Nothing in it
 * is deleted, and turning it back on brings it all back.
 *
 * Everything is on unless it was turned off, so a household that never chose keeps everything. The list of what is off
 * is kept as one household-wide setting (the `settings` table), so there is nothing to migrate. Meals, groceries and
 * the calendar never need the pantry: they work the same with it off and with nothing in it.
 */
import type { Queries } from './db.ts';
import { isInCharge } from './household.ts';
import { Problem } from './problem.ts';

/** The sections that can be turned off, in the app's own words, and what is in each. */
export const FEATURES = [
  { key: 'things', label: 'Things and Places', about: 'What you own, and the places it is kept.' },
  { key: 'pantry', label: 'Pantry', about: 'The food you have on hand.' },
  { key: 'meals', label: 'Meals', about: 'Recipes and the week’s dinners.' },
  { key: 'calendar', label: 'Calendar', about: 'Appointments, birthdays and plans.' },
  { key: 'manual', label: 'House Manual', about: 'How your home works, for you and anyone who helps.' },
] as const;
export type FeatureKey = (typeof FEATURES)[number]['key'];
export type FeatureView = { key: FeatureKey; label: string; about: string; on: boolean };

const SETTING = 'features_off';

/** Whether a key is a section that can be turned off. */
export const isFeature = (key: unknown): key is FeatureKey => FEATURES.some((f) => f.key === key);

/** The sections that are off right now. A broken setting is no setting: everything is on. */
export async function featuresOff(q: Queries): Promise<FeatureKey[]> {
  const text = (await q.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [SETTING]))?.value;
  try {
    const list: unknown = text ? JSON.parse(text) : [];
    return Array.isArray(list) ? FEATURES.map((f) => f.key).filter((key) => list.includes(key)) : [];
  } catch {
    return [];
  }
}

export function featureViews(off: FeatureKey[]): FeatureView[] {
  return FEATURES.map((f) => ({ ...f, on: !off.includes(f.key) }));
}

/** Only a person in charge changes these. A copy with nobody marked in charge (made before there was one) is not locked. */
export async function mayChangeFeatures(q: Queries, user: number): Promise<boolean> {
  return (await isInCharge(q, user)) || !(await q.get('SELECT 1 AS one FROM users WHERE in_charge = 1'));
}

export function features(db: Queries, viewer: number) {
  return {
    async list(): Promise<FeatureView[]> {
      return featureViews(await featuresOff(db));
    },

    /** Save which sections are off (`off`: the ones to turn off; the rest are on). */
    async save(off: unknown): Promise<FeatureView[]> {
      if (!Array.isArray(off) || off.some((key) => !isFeature(key))) throw new Problem(400, "One of those isn't a section that can be turned off");
      if (!(await mayChangeFeatures(db, viewer))) throw new Problem(403, 'Only a person in charge can turn sections on or off. Ask one of them.');
      const chosen = FEATURES.map((f) => f.key).filter((key) => off.includes(key));
      await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [SETTING, JSON.stringify(chosen)]);
      return featureViews(chosen);
    },
  };
}
