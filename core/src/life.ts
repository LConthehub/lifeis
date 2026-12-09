/**
 * What a person wants Life Is to look after.
 *
 * Asked once, the first time they sign in, and theirs to change whenever they like. Their answer decides which
 * sections show ("eating", "planning", "keeping", "making", "enjoying", "spending"), and which kinds of things the
 * picker shows first (catalogView.ts). It makes nothing: a ready-made kind is made the first time it is used.
 *
 * Nothing is ever taken away by unticking: a section is only put out of sight, and what is in it stays.
 * Until the question is answered, and if it is skipped, everything shows.
 */
import type { Db } from './db.ts';
import { GROUPS } from './catalog.ts';
import { featureViews, featuresOff, type FeatureView } from './features.ts';
import { Problem } from './problem.ts';
import type { Clock } from './small.ts';

export const SECTIONS = ['eating', 'planning', 'keeping', 'making', 'enjoying', 'spending'] as const;
export type Section = (typeof SECTIONS)[number];

export type Area = {
  key: string;
  label: string;
  about: string;
  /** 'doing': things you make and do. 'car': the car, shown after them. */
  group: 'home' | 'doing' | 'car';
  /** The sections this area needs showing. */
  sections: Section[];
};

const doing = (key: string, label: string, about: string): Area => ({ key, label, about, group: key === 'car' ? 'car' : 'doing', sections: ['keeping', 'making'] });

export const AREAS: Area[] = [
  { key: 'eating', label: 'Food', about: 'Recipes, meals, pantry and grocery list.', group: 'home', sections: ['eating'] },
  { key: 'keeping', label: 'Our things', about: 'What you own, by room, shelf and bin.', group: 'home', sections: ['keeping'] },
  { key: 'making', label: 'Projects', about: 'What each one uses, and your time on it.', group: 'home', sections: ['making'] },
  { key: 'planning', label: 'Calendar', about: 'Your dates, meals and project time.', group: 'home', sections: ['planning'] },
  { key: 'enjoying', label: 'Media', about: 'Books, films, shows, music and games.', group: 'home', sections: ['enjoying'] },
  { key: 'spending', label: 'Money', about: 'Your plan and what is left. Private unless you share a category.', group: 'home', sections: ['spending'] },
  doing('sewing', 'Sewing', 'Fabric, thread and patterns.'),
  doing('knitting', 'Yarn', 'Knitting, crochet and macrame.'),
  doing('woodworking', 'Woodworking', 'Wood, hardware and plans.'),
  doing('gardening', 'Garden', 'Seeds, plants, soil and tools.'),
  doing('car', 'Car', 'Vehicles, fluids, parts and tools.'),
  doing('art', 'Art', 'Paint, paper and brushes.'),
  doing('music', 'Music', 'Instruments, sheet music and audio gear.'),
  doing('camping', 'Camping', 'Tents, sleeping gear and camp kitchen.'),
  doing('fishing', 'Fishing', 'Rods, lures and line.'),
  doing('sports', 'Sports and bikes', 'Sports gear and bikes.'),
  doing('hunting', 'Hunting and shooting', 'Guns, ammunition and gear. Guns and ammunition are private unless you share them.'),
  doing('writing', 'Writing and study', 'Notebooks, study materials and supplies.'),
];

/** Whether a key is an interest Life Is knows. */
export const isArea = (key: unknown): boolean => typeof key === 'string' && AREAS.some((area) => area.key === key);

/** What a list of saved or sent keys means: unknown keys dropped, each key once. */
export function readAreas(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const key of list) if (typeof key === 'string' && AREAS.some((area) => area.key === key) && !out.includes(key)) out.push(key);
  return out;
}

export type Line = {
  key: string; label: string; about: string; group: 'doing' | 'car';
  /** A plain check box for this interest. */
  area?: string;
  /** The choices inside an opening line. */
  choices?: { key: string; label: string; about: string }[];
};
const areaOf = (key: string) => AREAS.find((area) => area.key === key)!;
/**
 * The lines of "things you make and do" and the car, in the order people see them, from the shared list of kinds
 * (catalog.ts). A group with an interest of its own is one check box. A group whose sections have interests only opens and
 * closes the choices inside it: it is not saved and adds nothing itself.
 */
export const LINES: Line[] = GROUPS.flatMap((group): Line[] => {
  const group_: Line['group'] = group.key === 'car' ? 'car' : 'doing';
  if (group.area) return [{ key: group.key, group: group_, label: group.name, about: areaOf(group.area).about, area: group.area }];
  const opens = group.sections.filter((s) => s.area);
  if (opens.length === 0) return [];
  return [{ key: group.key, group: group_, label: group.name, about: group.about, choices: opens.map((s) => ({ key: s.area!, label: areaOf(s.area!).label, about: areaOf(s.area!).about })) }];
});
/** What the guided setup asks under Projects: the interests of the "things you make and do" lines. */
export const SETUP_HOBBIES: string[] = LINES.filter((line) => line.group === 'doing').flatMap((line) => (line.choices ? line.choices.map((c) => c.key) : [line.area!]));

/** The headings the pages put over each group of interests. */
export const GROUP_TITLES: Record<'home' | 'doing' | 'car', string> = { home: 'Around the home', doing: 'Things you make and do', car: 'Car' };

export type LifeProfile = {
  /** What the person ticked. Null: they haven't been asked yet. */
  areas: string[] | null;
  /** The sections to show, in order. */
  sections: Section[];
  options: Pick<Area, 'key' | 'label' | 'about' | 'group'>[];
  /** The lines of the "things you make and do" and car groups, in order, for the pages to show as they are. */
  lines: Line[];
  /** The heading for each group of interests: home, doing and car. */
  group_titles: typeof GROUP_TITLES;
  /** The sections the household can turn off, and whether each is on (features.ts). */
  features: FeatureView[];
};

const SETTING = 'life_areas';

/** The sections a set of ticks shows. Nothing ticked (not asked, or skipped) shows everything. */
export function sectionsFor(areas: string[] | null): Section[] {
  if (!areas || areas.length === 0) return [...SECTIONS];
  const wanted = new Set(AREAS.filter((area) => areas.includes(area.key)).flatMap((area) => area.sections));
  return SECTIONS.filter((section) => wanted.has(section));
}

export function life(db: Db, owner: number, _clock: Clock = () => new Date()) {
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

  const profile = async (areas: string[] | null): Promise<LifeProfile> => ({
    areas, sections: sectionsFor(areas), options: AREAS.map(({ key, label, about, group }) => ({ key, label, about, group })), lines: LINES, group_titles: GROUP_TITLES,
    features: featureViews(await featuresOff(db)),
  });

  return {
    async getProfile(): Promise<LifeProfile> {
      return profile(await stored());
    },

    /**
     * Save what the person ticked (an empty list: "skip, show me everything"). This makes no kinds of things: choosing
     * a hobby only decides what the picker shows first. `added` is kept for older pages and is always empty.
     */
    async saveProfile(ticked: string[]): Promise<LifeProfile & { added: string[] }> {
      const unknown = ticked.find((key) => !isArea(key));
      if (unknown !== undefined) throw new Problem(400, "One of those isn't something Life Is looks after");
      const wanted = readAreas(ticked);
      const keys = AREAS.filter((area) => wanted.includes(area.key)).map((area) => area.key);
      await db.run(
        `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
         ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, [owner, SETTING, JSON.stringify(keys)]);
      return { ...(await profile(keys)), added: [] };
    },
  };
}

export type Life = ReturnType<typeof life>;
