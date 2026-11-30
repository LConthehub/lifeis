/**
 * What a person wants Life Is to look after.
 *
 * Asked once, the first time they sign in, and theirs to change whenever they like. Their answer does two
 * things: it decides which sections show ("eating", "planning", "keeping", "making", "enjoying", "spending"), and for the
 * things they make and do
 * (sewing, the garden) it adds the ready-made kinds of things to start from.
 *
 * Nothing is ever taken away by unticking: a section is only put out of sight, and what is in it stays.
 * Until the question is answered, and if it is skipped, everything shows.
 */
import type { Db } from './db.ts';
import { inventory } from './inventory.ts';
import { Problem } from './problem.ts';
import type { Clock } from './small.ts';
import { STARTERS } from './starters.ts';

export const SECTIONS = ['eating', 'planning', 'keeping', 'making', 'enjoying', 'spending'] as const;
export type Section = (typeof SECTIONS)[number];

export type Area = {
  key: string;
  label: string;
  about: string;
  /** 'doing': things you make and do. 'tech': the house and tech lines, shown after them. */
  group: 'home' | 'doing' | 'tech';
  /** The sections this area needs showing. */
  sections: Section[];
  /** The ready-made set of kinds it adds (starters.ts), if any. */
  starter?: string;
};

const TECH = ['home', 'car', 'electronics'];
const doing = (slug: string): Area => {
  const starter = STARTERS.find((one) => one.slug === slug)!;
  return { key: slug, label: starter.name, about: starter.about, group: TECH.includes(slug) ? 'tech' : 'doing', sections: ['keeping', 'making'], starter: slug };
};

export const AREAS: Area[] = [
  { key: 'eating', label: 'Cooking and groceries', about: 'Recipes, the week’s meals, the pantry and the grocery list.', group: 'home', sections: ['eating'] },
  { key: 'keeping', label: 'What we own and where it is', about: 'Anything you keep, in kinds of your own, by room, shelf and bin.', group: 'home', sections: ['keeping'] },
  { key: 'making', label: 'Projects', about: 'Anything made or done over more than a day, what it uses, and the time on it.', group: 'home', sections: ['making'] },
  { key: 'planning', label: 'The calendar', about: 'Your own dates, with the week’s meals and the time on projects alongside.', group: 'home', sections: ['planning'] },
  { key: 'enjoying', label: 'Films, shows, music, books and games', about: 'What you own on every format, where it is, and what you’ve watched, read or heard.', group: 'home', sections: ['enjoying'] },
  { key: 'spending', label: 'Money: the month’s plan and what was spent', about: 'An amount for each kind of spending each month, and what is left. Private unless you share a category.', group: 'home', sections: ['spending'] },
  { key: 'cookware', label: 'Cookware and kitchen gear', about: 'Cast iron, pans and baking dishes, so a recipe can say what it is cooked in.', group: 'home', sections: ['eating', 'keeping'], starter: 'cookware' },
  { key: 'clothing', label: 'Clothes, shoes and linens', about: 'What everyone wears and in what size, and the sheets that fit each bed.', group: 'home', sections: ['keeping'], starter: 'clothing' },
  ...['sewing', 'knitting', 'woodworking', 'gardening', 'home', 'car', 'art', 'electronics', 'music', 'camping', 'fishing', 'sports', 'hunting', 'writing'].map(doing),
];

/**
 * Older saves (and older clients) say "outdoors", which was one tick for camping, fishing, sports and bikes. It is read as
 * those three. It is never read as hunting: that is its own tick, and brings the private gun kinds.
 */
const OLDER_AREAS: Record<string, string[]> = { outdoors: ['camping', 'fishing', 'sports'] };

/** Whether a key is an interest Life Is knows, now or in an older version. */
export const isArea = (key: unknown): boolean => typeof key === 'string' && (AREAS.some((area) => area.key === key) || Object.hasOwn(OLDER_AREAS, key));

/** What a list of saved or sent keys means: older keys read as what they became, unknown keys dropped, each key once. */
export function readAreas(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const key of list) {
    if (typeof key !== 'string') continue;
    for (const one of Object.hasOwn(OLDER_AREAS, key) ? OLDER_AREAS[key]! : [key]) if (AREAS.some((area) => area.key === one) && !out.includes(one)) out.push(one);
  }
  return out;
}

/**
 * The lines of "things you make and do" and "house and tech", in the order people see them. A line with `area` is one
 * check box. A line with `opens` only opens and closes the choices inside it: it is not saved and adds nothing itself.
 */
type LineDef = { key: string; group: 'doing' | 'tech'; area?: string; label?: string; about?: string; opens?: string[] };
const LINE_DEFS: LineDef[] = [
  { key: 'crafts', group: 'doing', label: 'Crafts', about: 'Sewing, yarn crafts, and art and craft supplies.', opens: ['sewing', 'knitting', 'art'] },
  { key: 'gardening', group: 'doing', area: 'gardening' },
  { key: 'outdoors', group: 'doing', label: 'Outdoors', about: 'Camping, fishing, hunting and shooting, sports and bikes.', opens: ['camping', 'fishing', 'hunting', 'sports'] },
  { key: 'woodworking', group: 'doing', area: 'woodworking' },
  { key: 'music', group: 'doing', area: 'music' },
  { key: 'writing', group: 'doing', area: 'writing' },
  { key: 'home', group: 'tech', area: 'home' },
  { key: 'car', group: 'tech', area: 'car' },
  { key: 'electronics', group: 'tech', area: 'electronics' },
];
export type Line = {
  key: string; label: string; about: string; group: 'doing' | 'tech';
  /** A plain check box for this interest. */
  area?: string;
  /** The choices inside an opening line. */
  choices?: { key: string; label: string; about: string }[];
};
const areaOf = (key: string) => AREAS.find((area) => area.key === key)!;
export const LINES: Line[] = LINE_DEFS.map((def) => {
  const own = def.area ? areaOf(def.area) : null;
  return {
    key: def.key, group: def.group, label: def.label ?? own!.label, about: def.about ?? own!.about,
    ...(def.area ? { area: def.area } : {}),
    ...(def.opens ? { choices: def.opens.map((key) => ({ key, label: areaOf(key).label, about: areaOf(key).about })) } : {}),
  };
});
/** What the guided setup asks under Projects: the interests of the "things you make and do" lines. */
export const SETUP_HOBBIES: string[] = LINES.filter((line) => line.group === 'doing').flatMap((line) => (line.choices ? line.choices.map((c) => c.key) : [line.area!]));

export type LifeProfile = {
  /** What the person ticked. Null: they haven't been asked yet. */
  areas: string[] | null;
  /** The sections to show, in order. */
  sections: Section[];
  options: Pick<Area, 'key' | 'label' | 'about' | 'group'>[];
  /** The lines of the "things you make and do" and "house and tech" groups, in order, for the pages to show as they are. */
  lines: Line[];
};

const SETTING = 'life_areas';

/** The sections a set of ticks shows. Nothing ticked (not asked, or skipped) shows everything. */
export function sectionsFor(areas: string[] | null): Section[] {
  if (!areas || areas.length === 0) return [...SECTIONS];
  const wanted = new Set(AREAS.filter((area) => areas.includes(area.key)).flatMap((area) => area.sections));
  return SECTIONS.filter((section) => wanted.has(section));
}

export function life(db: Db, owner: number, clock: Clock = () => new Date()) {
  async function stored(): Promise<string[] | null> {
    const row = await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, SETTING]);
    if (!row?.value) return null;
    try {
      const areas: unknown = JSON.parse(row.value);
      return Array.isArray(areas) ? readAreas(areas) : null;
    } catch {
      return null;
    }
  }

  const profile = (areas: string[] | null): LifeProfile => ({
    areas, sections: sectionsFor(areas), options: AREAS.map(({ key, label, about, group }) => ({ key, label, about, group })), lines: LINES,
  });

  return {
    async getProfile(): Promise<LifeProfile> {
      return profile(await stored());
    },

    /**
     * Save what the person ticked (an empty list: "skip, show me everything"). Adds the ready-made kinds for
     * each thing they make and do, leaving alone any kind they already have, and says which kinds were added.
     */
    async saveProfile(ticked: string[]): Promise<LifeProfile & { added: string[] }> {
      const unknown = ticked.find((key) => !isArea(key));
      if (unknown !== undefined) throw new Problem(400, "One of those isn't something Life Is looks after");
      const wanted = readAreas(ticked);
      const areas = AREAS.filter((area) => wanted.includes(area.key));
      const things = inventory(db, owner, clock);
      const before = new Set((await things.listKinds()).map((kind) => kind.id));
      let kinds = null;
      for (const area of areas) if (area.starter) kinds = await things.addStarter(area.starter);
      const keys = areas.map((area) => area.key);
      await db.run(
        `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
         ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, [owner, SETTING, JSON.stringify(keys)]);
      return { ...profile(keys), added: (kinds ?? []).filter((kind) => !before.has(kind.id)).map((kind) => kind.name) };
    },
  };
}

export type Life = ReturnType<typeof life>;
