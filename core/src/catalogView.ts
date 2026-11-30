/**
 * Everything the kind picker needs in one answer: the shared list (catalog.ts) as groups, sections and kinds, which of
 * them show for this person, their own kinds (with ids, ready-made ones they already have included), and what the
 * kinds of project are.
 *
 * What shows, for each group or section that has an interest of its own (life.ts):
 *   - Kitchen and Home always show.
 *   - It shows if the person chose its interest, or if they already have a kind in it (a ready-made kind they made, or
 *     one of their own with the same name).
 *   - Car also shows if they said in setup that they have a car.
 *   - Someone who has not been asked, or skipped (nothing chosen), sees everything except Hunting and shooting. That one
 *     shows only if it was chosen or they already have those kinds.
 * Search runs over the whole list, shown or not.
 */
import { GROUPS, PROJECT_KINDS, READY_KINDS, groupNamed, searchReady, sectionOf, type ReadyKind } from './catalog.ts';
import type { Db } from './db.ts';
import { inventory, type Kind } from './inventory.ts';
import { life } from './life.ts';
import { SAFE_USES, STOVES } from './safeFor.ts';
import { hasCarSaid } from './start.ts';
import type { Clock } from './small.ts';

export type PickerKind = { key: string; label: string; name: string; search: string[]; safe_for: boolean; private: boolean; kind_id: number | null };
export type PickerSection = { key: string; name: string; shown: boolean; kinds: PickerKind[] };
export type PickerGroup = { key: string; name: string; about: string; shown: boolean; sections: PickerSection[]; kinds: PickerKind[] };
export type PickerMatch = { key: string; label: string; name: string; group: string; section: string | null; shown: boolean; kind_id: number | null };
export type Picker = {
  groups: PickerGroup[];
  /** All the person's own kinds, ready-made ones they have made included (`ready` is then the key). */
  mine: Kind[];
  /** The kinds of project: sections and groups with no sections, then the ones only projects have. */
  project_kinds: string[];
  safe_uses: readonly string[];
  stoves: readonly string[];
  /** Only when a search was asked for: the kinds that match, in the order of the list, shown or not. */
  matches?: PickerMatch[];
};

export async function picker(db: Db, owner: number, clock: Clock, search?: string | null): Promise<Picker> {
  const mine = await inventory(db, owner, clock).listKinds();
  const areas = (await life(db, owner, clock).getProfile()).areas;
  const unasked = !areas || areas.length === 0;
  const hasCar = await hasCarSaid(db, owner);

  // The kind the person has for each ready-made kind: by its key, or by its name when it is one of their own.
  const have = new Map<string, Kind>();
  for (const ready of READY_KINDS) {
    const found = mine.find((k) => k.ready === ready.key) ?? mine.find((k) => k.ready === null && k.name.trim().toLowerCase().replace(/\s+/g, ' ') === ready.name.toLowerCase());
    if (found) have.set(ready.key, found);
  }
  const chosen = (area: string | null): boolean => area !== null && areas !== null && areas.includes(area);
  const shows = (area: string | null, kinds: ReadyKind[]): boolean => {
    if (area === null) return true;
    if (chosen(area) || kinds.some((k) => have.has(k.key))) return true;
    if (area === 'car' && hasCar === true) return true;
    return unasked && area !== 'hunting';
  };
  const pick = (k: ReadyKind): PickerKind => ({ key: k.key, label: k.label, name: k.name, search: k.search, safe_for: k.safe_for, private: k.guard !== null, kind_id: have.get(k.key)?.id ?? null });

  const groups = GROUPS.map((g): PickerGroup => {
    const sections = g.sections.map((s): PickerSection => ({ key: s.key, name: s.name, shown: g.always || shows(s.area, s.kinds), kinds: s.kinds.map(pick) }));
    return {
      key: g.key, name: g.name, about: g.about,
      shown: g.always || (g.sections.length > 0 ? sections.some((s) => s.shown) : shows(g.area, g.kinds)),
      sections, kinds: g.kinds.map(pick),
    };
  });

  const out: Picker = { groups, mine, project_kinds: PROJECT_KINDS, safe_uses: SAFE_USES, stoves: STOVES };
  if (search !== undefined && search !== null) {
    out.matches = searchReady(search).map((k) => ({
      key: k.key, label: k.label, name: k.name, group: groupNamed(k.group)!.name, section: sectionOf(k)?.name ?? null,
      shown: groups.find((g) => g.key === k.group)!.shown && (k.section === null || groups.find((g) => g.key === k.group)!.sections.find((s) => s.key === k.section)!.shown),
      kind_id: have.get(k.key)?.id ?? null,
    }));
  }
  return out;
}
