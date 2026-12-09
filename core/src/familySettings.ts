/**
 * A family screen's settings (see familyScreen.ts), kept on its own sign-in in user_settings. Its own file, so
 * signins.ts can list them without reading the rest of the family screen.
 */
import type { Queries } from './db.ts';

export const FAMILY_SCREEN_SETTING = 'family_screen';

/** What the screen says about the weather switch, before it is turned on. */
export const FAMILY_WEATHER_SENDS =
  'Shows the forecast from your own weather setting. Open-Meteo gets your place\'s rough position about every 30 minutes, as it already does for you.';

export type FamilyScreenSettings = {
  /** Places (and everything in them) the screen never names. */
  hidden_places: number[];
  /** Show the forecast. Off to begin with, and only works while the adult who made the screen has weather on. */
  weather: boolean;
};

/** The settings kept on a family screen's sign-in, read safely: anything odd reads as the defaults. */
export async function familySettings(q: Queries, screen: number): Promise<FamilyScreenSettings> {
  const row = await q.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [screen, FAMILY_SCREEN_SETTING]);
  let kept: unknown = null;
  try { kept = row?.value ? JSON.parse(row.value) : null; } catch { kept = null; }
  const k = (kept ?? {}) as { hidden_places?: unknown; weather?: unknown };
  const hidden = Array.isArray(k.hidden_places) ? k.hidden_places.filter((n): n is number => Number.isInteger(n)) : [];
  return { hidden_places: [...new Set(hidden)].slice(0, 500), weather: k.weather === true };
}


/** Saves a family screen's settings. signins.ts checks who may (a person in charge) and that it is a family screen. */
export async function saveFamilySettings(q: Queries, screen: number, next: FamilyScreenSettings): Promise<void> {
  const kept: FamilyScreenSettings = { hidden_places: [...new Set(next.hidden_places.filter((n) => Number.isInteger(n)))].slice(0, 500), weather: next.weather === true };
  await q.run(
    'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value',
    [screen, FAMILY_SCREEN_SETTING, JSON.stringify(kept)]);
}
