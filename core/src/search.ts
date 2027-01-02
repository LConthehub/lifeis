/**
 * One search across everything a person keeps in Life Is: recipes, the pantry, the grocery list, things and the places they're
 * in, books, films and music, projects (their steps and the notes on time spent too), upkeep, plans and their traditions, the
 * calendar, the house manual, and the person's own jottings. Each answer says what it is and leads to its own page.
 *
 * Jottings are private: only the person who wrote one ever finds it here, and no API key reaches this search.
 *
 * Only ever the person's own, plus the upkeep jobs given to them. Every word typed has to be found
 * somewhere in an answer, in any order ("blue linen" finds "Linen, blue"). AND, OR, NOT, + and -, and "quotes"
 * for words that go together, work as `searchQuery.ts` says; a plain search reads as it always did.
 */
import type { Db, Value } from './db.ts';
import { featuresOff, type FeatureKey } from './features.ts';
import { servicesSeenBy } from './homeServices.ts';
import { MANUAL_SECTIONS } from './manual.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { placePaths } from './inventory.ts';
import { SAFE_USES, allSix, readSafeQuestion, safeLine, type SafeAnswer } from './safeFor.ts';
import { Problem } from './problem.ts';
import { foldText, matchesSearch, neverWhere, readSearch, searchWhere } from './searchQuery.ts';
import { idsWithAny, tagsMatching, tagsOnto, type TagKind } from './tags.ts';
import { REPEAT_WORDS, type Repeats } from './repeats.ts';
import { amount } from './units.ts';

export const SEARCH_KINDS = ['tag', 'recipe', 'pantry', 'grocery', 'thing', 'place', 'title', 'list', 'service', 'project', 'job', 'pet', 'license', 'plan', 'event', 'routine', 'manual', 'jotting'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export type SearchResult = { kind: SearchKind; id: number; icon: string; title: string; detail: string | null; link: string; /** The full place path, "Kitchen › Junk drawer", for something kept in a place. */ place?: string; /** For a thing kept in a spot on a room that has a map: the room and the spot, so the map can light it. */ map?: { room: number; spot: number }; /** For "microwave safe" and the like: what was answered, with its note, highest temperature and stoves. */ safe_for?: SafeAnswer };

const PER_KIND = 8;
const MEDIA_ICONS: Record<string, string> = { film: '🎬', show: '📺', music: '🎵', book: '📚', game: '🎮', other: '🗃' };

export async function search(db: Db, owner: number, query: string, only?: SearchKind | null): Promise<SearchResult[]> {
  const asked = readSearch(query);
  const words = asked.words;
  if (!asked.clauses.length) return [];
  if (query.length > 100) throw new Problem(400, 'Search for something shorter');
  if (only != null && !SEARCH_KINDS.includes(only)) throw new Problem(400, "That isn't something Life Is can search for");
  // A section the household turned off is tucked away: nothing from it is found (features.ts). Its data is untouched.
  const off = await featuresOff(db);
  const IN: Partial<Record<SearchKind, FeatureKey>> = { recipe: 'meals', pantry: 'pantry', thing: 'things', place: 'things', service: 'manual', manual: 'manual', event: 'calendar', license: 'things' };
  const wants = (kind: SearchKind) => (!only || only === kind) && !off.includes(IN[kind] as FeatureKey);
  // The kitchen and the calendar are the household's: an adult finds what any adult added, except another's just-me events and plans.
  const reach = await reachOf(db, owner);

  /** What carries a tag whose name (with where it sits) answers the search: found along with the tag itself. */
  const named = await tagsMatching(db, owner, (path) => matchesSearch(asked, path));
  /** Tags holding a word the search leaves out ("-tomato"): what carries one stays out, even when another tag brought it in. */
  const unwanted = asked.never.length ? await tagsMatching(db, owner, (path) => asked.never.some((w) => foldText(path).includes(foldText(w)))) : null;
  /**
   * A WHERE clause: every word is in at least one of the columns, and no word the search leaves out is in any.
   * With a kind of thing tags go on, a tag that answers the search brings its things in too, and a word left out
   * keeps out what has it in its columns or its tags, however it was found.
   */
  const every = async (columns: string[], kind?: TagKind, column = 'id'): Promise<{ sql: string; args: Value[] }> => {
    const w = searchWhere(asked, columns);
    if (!kind) return w;
    const ids = await idsWithAny(db, owner, kind, named.inside);
    const tags = ids.length ? ` OR ${column} IN (${ids.join(',')})` : '';
    if (!asked.never.length) return { sql: `(${w.sql}${tags})`, args: w.args };
    const away = neverWhere(asked, columns);
    const awayIds = unwanted ? await idsWithAny(db, owner, kind, unwanted.inside) : [];
    return { sql: `((${w.sql}${tags})${away.sql}${awayIds.length ? ` AND ${column} NOT IN (${awayIds.join(',')})` : ''})`, args: [...w.args, ...away.args] };
  };
  const out: SearchResult[] = [];
  const join = (...parts: (string | number | null | undefined | false)[]) => parts.filter(Boolean).join(' · ') || null;

  if (wants('tag')) {
    for (const t of named.matches.slice(0, PER_KIND)) out.push({ kind: 'tag', id: t.id, icon: '🏷', title: t.path, detail: 'Tag', link: `/tags/${t.id}` });
  }
  if (wants('recipe')) {
    const w = await every(['title', 'description', 'notes'], 'recipe');
    const found = await db.all<{ id: number; title: string }>(
      `SELECT id, title FROM recipes WHERE ${within('owner_id', reach)} AND ${w.sql} ORDER BY title COLLATE NOCASE LIMIT ${PER_KIND}`, w.args);
    const on = await tagsOnto(db, owner, 'recipe', found.map((r) => r.id));
    for (const r of found) {
      out.push({ kind: 'recipe', id: r.id, icon: '🍳', title: r.title, detail: join('Recipe', (on.get(r.id) ?? []).slice(0, 3).map((t) => t.name).join(', ')), link: `/recipes/${r.id}` });
    }
  }
  if (wants('pantry')) {
    const spots = placePaths(await db.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner]));
    const w = await every(['i.name', 'p.location', 'pl.name']);
    for (const p of await db.all<{ id: number; name: string; location: string | null; place_id: number | null }>(
      `SELECT p.id, i.name, p.location, p.place_id FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id LEFT JOIN places pl ON pl.id = p.place_id WHERE ${within('p.owner_id', reach)} AND ${w.sql} ORDER BY i.name COLLATE NOCASE LIMIT ${PER_KIND}`, w.args)) {
      // The place it is kept in; food with none says the old spot, if it had one.
      out.push({ kind: 'pantry', id: p.id, icon: '🥫', title: p.name, detail: join('In the pantry', p.place_id !== null ? spots.get(p.place_id) : p.location), link: '/pantry',
        ...(p.place_id !== null && spots.get(p.place_id) ? { place: spots.get(p.place_id)! } : {}) });
    }
  }

  if (wants('grocery')) {
    // The grocery list, then the list for the trip after it. Each opens the list with the find box already filled in, so the line is right there.
    // Still to get comes before what is in the buggy.
    const link = (label: string) => `/groceries?find=${encodeURIComponent(label)}`;
    const w = await every(['label', 'note']);
    for (const g of await db.all<{ id: number; label: string; quantity: number | null; unit: string | null; done: number }>(
      `SELECT id, label, quantity, unit, done FROM grocery WHERE ${within('owner_id', reach)} AND ${w.sql} ORDER BY done, label COLLATE NOCASE LIMIT ${PER_KIND}`, w.args)) {
      out.push({ kind: 'grocery', id: g.id, icon: '🛒', title: g.label, detail: join('Grocery list', g.quantity !== null && amount(g.quantity, g.unit), g.done && 'in the buggy'), link: link(g.label) });
    }
    // One waiting for the next trip has a negative id here, so it never matches a line on the list.
    for (const g of await db.all<{ id: number; label: string; quantity: number | null; unit: string | null }>(
      `SELECT id, label, quantity, unit FROM next_trip_items WHERE ${within('owner_id', reach)} AND ${w.sql} ORDER BY label COLLATE NOCASE LIMIT ${PER_KIND}`, w.args)) {
      out.push({ kind: 'grocery', id: -g.id, icon: '🛒', title: g.label, detail: join('Next trip', g.quantity !== null && amount(g.quantity, g.unit)), link: link(g.label) });
    }
  }

  const places = await db.all<{ id: number; parent_id: number | null; name: string; note: string | null }>('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner]);
  const paths = placePaths(places);
  const where = (id: number | null) => (id !== null ? (paths.get(id) ?? null) : null);
  // The nearest room above a place that has a map, and the spot of that room the place is (or is inside).
  const mapped = new Set((await db.all<{ id: number }>('SELECT id FROM places WHERE owner_id = ? AND map_cols IS NOT NULL', [owner])).map((r) => r.id));
  const parentOf = new Map(places.map((p) => [p.id, p.parent_id]));
  const onMap = (id: number | null): { map: { room: number; spot: number } } | {} => {
    for (let at = id, below: number | null = null, steps = 0; at !== null && at !== undefined && steps < 20; below = at, at = parentOf.get(at) ?? null, steps += 1) {
      if (below !== null && mapped.has(at)) return { map: { room: at, spot: below } };
    }
    return {};
  };

  // "microwave safe" (or oven, stovetop, dishwasher, freezer, broiler) finds only the things answered yes, "not microwave safe" only those
  // answered no. A thing nobody answered for is in neither. Things that are gone, and private ones, are left out as in any search.
  const safeAsked = readSafeQuestion(query);
  if (wants('thing') && safeAsked) {
    for (const t of await db.all<{ id: number; name: string; kind: string; icon: string | null; place_id: number | null; use: SafeAnswer['use']; answer: 'yes' | 'no'; max_temp_f: number | null; stoves: string | null; note: string | null }>(
      `SELECT i.id, i.name, k.name AS kind, k.icon, i.place_id, s.use, s.answer, s.max_temp_f, s.stoves, s.note
       FROM items i JOIN kinds k ON k.id = i.kind_id JOIN item_safe_for s ON s.item_id = i.id
       WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL AND k.safe_for = 1 AND s.use = ? AND s.answer = ? ORDER BY i.name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, safeAsked.use, safeAsked.answer])) {
      const said = allSix([{ item_id: t.id, use: t.use, answer: t.answer, max_temp_f: t.max_temp_f, stoves: t.stoves, note: t.note }])[SAFE_USES.indexOf(t.use)]!;
      out.push({ kind: 'thing', id: t.id, icon: t.icon || '📦', title: t.name, detail: join(t.kind, safeLine(said), where(t.place_id) && `📍 ${where(t.place_id)}`), link: `/things/${t.id}`, safe_for: said, ...(where(t.place_id) ? { place: where(t.place_id)! } : {}) });
    }
  } else if (wants('thing')) {
    const w = await every(['i.name', 'i.note', 'i.barcode', 'i.serial', 'i.model', 'i.bought_at', 'k.name', "printf('%03d-%03d', i.asset_no / 1000, i.asset_no % 1000)",
      "(SELECT GROUP_CONCAT(f.name || ' ' || f.value, ' ') FROM item_fields f WHERE f.item_id = i.id)",
      "(SELECT GROUP_CONCAT(v.value, ' ') FROM item_values v WHERE v.item_id = i.id)",
      "(SELECT GROUP_CONCAT(a.activity, ' ') FROM item_activities a WHERE a.item_id = i.id)",
      "(SELECT GROUP_CONCAT(pc.name || ' ' || COALESCE(pc.place, ''), ' ') FROM item_pieces pc WHERE pc.item_id = i.id)"], 'thing', 'i.id');
    for (const t of await db.all<{ id: number; name: string; kind: string; icon: string | null; place_id: number | null }>(
      `SELECT i.id, i.name, k.name AS kind, k.icon, i.place_id FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL AND ${w.sql} ORDER BY i.name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      // A piece that matched is named, so the answer says why the thing was found. The piece itself never gets a line of its own.
      const piece = (await db.all<{ name: string }>('SELECT name FROM item_pieces WHERE item_id = ? ORDER BY sort_order, id', [t.id]))
        .find((p) => words.some((word) => foldText(p.name).includes(foldText(word))));
      out.push({ kind: 'thing', id: t.id, icon: t.icon || '📦', title: t.name, detail: join(t.kind, piece && `piece: ${piece.name}`, where(t.place_id) && `📍 ${where(t.place_id)}`), link: `/things/${t.id}`, ...(where(t.place_id) ? { place: where(t.place_id)! } : {}), ...onMap(t.place_id) });
    }
  }
  if (wants('place')) {
    // A place is found by its whole path, so "bedroom shelf" finds the shelf in the bedroom.
    const found = places.filter((p) => matchesSearch(asked, `${paths.get(p.id) ?? p.name} ${p.note ?? ''}`))
      .sort((a, b) => (paths.get(a.id) ?? '').localeCompare(paths.get(b.id) ?? '')).slice(0, PER_KIND);
    for (const p of found) out.push({ kind: 'place', id: p.id, icon: '📍', title: p.name, detail: join('Place', paths.get(p.id) !== p.name && paths.get(p.id)), link: `/things/places/${p.id}` });
  }
  if (wants('title')) {
    const w = await every(['m.title', 'm.creator', 'm.genres', 'm.note',
      "(SELECT GROUP_CONCAT(c.format || ' ' || COALESCE(c.barcode, '') || ' ' || COALESCE((SELECT hm.name FROM household_members hm WHERE hm.id = c.lent_member), c.lent_to, ''), ' ') FROM media_copies c WHERE c.media_id = m.id)"], 'title', 'm.id');
    for (const m of await db.all<{ id: number; title: string; type: string; creator: string | null; year: number | null; place_id: number | null; lent_to: string | null; unowned: number; wanted: number; lists: string | null }>(
      `SELECT m.id, m.title, m.type, m.creator, m.year, m.listed_only AS unowned, m.wanted,
              (SELECT GROUP_CONCAT(l.name, ', ') FROM media_list_items i JOIN media_lists l ON l.id = i.list_id WHERE i.media_id = m.id AND l.owner_id = m.owner_id) AS lists,
              (SELECT c.place_id FROM media_copies c WHERE c.media_id = m.id AND c.place_id IS NOT NULL ORDER BY c.id LIMIT 1) AS place_id,
              (SELECT COALESCE(hm.name, c.lent_to) FROM media_copies c LEFT JOIN household_members hm ON hm.id = c.lent_member WHERE c.media_id = m.id AND COALESCE(hm.name, c.lent_to) IS NOT NULL ORDER BY c.id LIMIT 1) AS lent_to
       FROM media m WHERE m.owner_id = ? AND ${w.sql} ORDER BY m.title COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'title', id: m.id, icon: MEDIA_ICONS[m.type] ?? '🗃', title: m.title,
        detail: join(m.creator, m.year, m.unowned ? `On a list: ${[m.wanted ? 'Wanted' : '', m.lists ?? ''].filter(Boolean).join(', ') || 'none'}` : m.lent_to ? `with ${m.lent_to}` : where(m.place_id) && `📍 ${where(m.place_id)}`), link: `/media/${m.id}`,
        ...(!m.unowned && !m.lent_to && where(m.place_id) ? { place: where(m.place_id)! } : {}) });
    }
  }
  if (wants('list')) {
    // Lists by name (the person's own, and ones shared with everyone), and the titles on lists others shared. A list nobody shared is never here.
    const names = await every(['l.name']);
    for (const l of await db.all<{ id: number; name: string; shared: number; mine: number }>(
      `SELECT l.id, l.name, l.shared, (l.owner_id = ?) AS mine FROM media_lists l WHERE (l.owner_id = ? OR l.shared = 1) AND ${names.sql} ORDER BY l.name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, owner, ...names.args])) {
      out.push({ kind: 'list', id: l.id, icon: '📋', title: l.name, detail: join('List', l.shared && (l.mine ? 'shared' : 'shared with you')), link: `/media/lists/${l.id}` });
    }
    const w = await every(['m.title', 'm.creator', 'i.note']);
    // A title on someone else's shared list has a negative id here, so it never matches a list's id.
    for (const e of await db.all<{ id: number; list_id: number; list: string; title: string; type: string; creator: string | null; year: number | null }>(
      `SELECT i.id, l.id AS list_id, l.name AS list, m.title, m.type, m.creator, m.year
       FROM media_list_items i JOIN media_lists l ON l.id = i.list_id JOIN media m ON m.id = i.media_id
       WHERE l.shared = 1 AND l.owner_id != ? AND ${w.sql} ORDER BY m.title COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'list', id: -e.id, icon: MEDIA_ICONS[e.type] ?? '🗃', title: e.title, detail: join(e.creator, e.year, `On the shared list ${e.list}`), link: `/media/lists/${e.list_id}` });
    }
  }
  if (wants('service')) {
    // Home services by name, group and note: only the ones this person may see. A link someone cannot see is never here.
    for (const s of (await servicesSeenBy(db, owner)).filter((r) => matchesSearch(asked, r.name, r.grp, r.note)).slice(0, PER_KIND)) {
      out.push({ kind: 'service', id: s.id, icon: '🔗', title: s.name, detail: join('Home lab', s.grp), link: '/manual/services' });
    }
  }
  if (wants('project')) {
    // A project is found by its steps and by the notes on the time spent on it too, so "primer" finds the job it was a step of.
    const w = await every(['name', 'activity', 'notes',
      "(SELECT GROUP_CONCAT(st.text, ' ') FROM project_steps st WHERE st.project_id = projects.id)",
      "(SELECT GROUP_CONCAT(se.note, ' ') FROM project_sessions se WHERE se.project_id = projects.id)"], 'project');
    for (const p of await db.all<{ id: number; name: string; activity: string | null; status: string }>(
      `SELECT id, name, activity, status FROM projects WHERE owner_id = ? AND ${w.sql} ORDER BY updated_at DESC LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'project', id: p.id, icon: '🧵', title: p.name, detail: join('Project', p.activity, p.status), link: `/projects/${p.id}` });
    }
  }
  if (wants('job')) {
    const w = await every(['name', 'activity', 'steps', 'note'], 'job');
    for (const j of await db.all<{ id: number; name: string; activity: string | null }>(
      `SELECT id, name, activity FROM upkeep_jobs WHERE (owner_id = ? OR assigned_to = ?) AND ${w.sql} ORDER BY name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, owner, ...w.args])) {
      out.push({ kind: 'job', id: j.id, icon: '🔧', title: j.name, detail: join('Upkeep', j.activity), link: `/things/upkeep/${j.id}` });
    }
  }
  if (wants('routine')) {
    // The words of a routine's steps and times count too, so "retinoid" finds the routine it is in.
    const w = await every(['name', 'note', "(SELECT group_concat(t.name || ' ' || COALESCE((SELECT group_concat(s.words, ' ') FROM routine_steps s WHERE s.time_id = t.id), ''), ' ') FROM routine_times t WHERE t.routine_id = routines.id)"], 'routine');
    for (const r of await db.all<{ id: number; name: string; for_member: number | null; for_user: number | null }>(
      `SELECT id, name, for_member, for_user FROM routines WHERE (owner_id = ? OR for_user = ? OR (for_user IS NULL AND for_member IS NULL)) AND ${w.sql} ORDER BY name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, owner, ...w.args])) {
      out.push({ kind: 'routine', id: r.id, icon: '✅', title: r.name, detail: 'Routine', link: '/routines' });
    }
  }
  if (wants('pet')) {
    const w = await every(['name', 'species', 'breed', 'microchip', 'vet_name', 'note'], 'pet');
    for (const p of await db.all<{ id: number; name: string; species: string | null; breed: string | null }>(
      `SELECT id, name, species, breed FROM pets WHERE (owner_id = ? OR shared = 1) AND ${w.sql} ORDER BY name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'pet', id: p.id, icon: '🐾', title: p.name, detail: join('Pet', p.breed ?? p.species), link: `/things/pets/${p.id}` });
    }
  }
  if (wants('license')) {
    // The name, who it is for and who issued it. Never the number, which is not even read here.
    const w = await every(['name', 'holder', 'issuer']);
    for (const l of await db.all<{ id: number; name: string; holder: string | null; issuer: string | null }>(
      `SELECT id, name, holder, issuer FROM licenses WHERE owner_id = ? AND ${w.sql} ORDER BY name COLLATE NOCASE LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'license', id: l.id, icon: '🪪', title: l.name, detail: join('License', l.holder, l.issuer), link: '/things/licenses' });
    }
  }
  if (wants('plan')) {
    const w = await every(['name', 'note', 'story', "(SELECT GROUP_CONCAT(tr.words, ' ') FROM plan_traditions tr WHERE tr.plan_id = plans.id)"], 'plan');
    for (const p of await db.all<{ id: number; name: string; start_day: string }>(
      `SELECT id, name, start_day FROM plans WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND ${w.sql} ORDER BY start_day DESC LIMIT ${PER_KIND}`, w.args)) {
      out.push({ kind: 'plan', id: p.id, icon: '✨', title: p.name, detail: join('Plan', p.start_day), link: `/plans/${p.id}` });
    }
  }
  if (wants('event')) {
    const w = await every(['title', 'note'], 'event');
    for (const e of await db.all<{ id: number; title: string; day: string; yearly: number; repeats: Repeats | null }>(
      `SELECT id, title, day, yearly, repeats FROM events WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND ${w.sql} ORDER BY day DESC LIMIT ${PER_KIND}`, w.args)) {
      out.push({ kind: 'event', id: e.id, icon: e.yearly ? '🎂' : '📌', title: e.title, detail: join(e.yearly ? `Every year, ${e.day.slice(5)}` : e.repeats ? `${REPEAT_WORDS[e.repeats]}, from ${e.day}` : e.day), link: `/calendar?day=${e.yearly ? e.day.slice(5) : e.day}` });
    }
  }
  if (wants('manual')) {
    // The house manual: the person's own entries, by title and by what they say ("shut-off" finds where the water turns off).
    const w = await every(['title', 'body', 'phone']);
    for (const m of await db.all<{ id: number; title: string; section: string }>(
      `SELECT id, title, section FROM manual_entries WHERE owner_id = ? AND ${w.sql} ORDER BY sort_order, id LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'manual', id: m.id, icon: '📖', title: m.title, detail: join('House manual', MANUAL_SECTIONS.find((x) => x.id === m.section)?.title), link: '/manual' });
    }
  }
  if (wants('jotting')) {
    // Only the person's own jottings, ever (jottings.ts). Open ones come before the checked ones, newest first.
    const w = await every(['text']);
    for (const j of await db.all<{ id: number; text: string; done: number; created_at: string }>(
      `SELECT id, text, done, created_at FROM jottings WHERE owner_id = ? AND ${w.sql} ORDER BY done, id DESC LIMIT ${PER_KIND}`, [owner, ...w.args])) {
      out.push({ kind: 'jotting', id: j.id, icon: '📝', title: j.text, detail: join('Jotting', j.created_at.slice(0, 10), j.done && 'checked off'), link: `/jottings?at=${j.id}` });
    }
  }

  // What starts with what was typed comes first, then what has it as a whole word, then the rest.
  const first = foldText(words[0]!);
  const rank = (r: SearchResult) => { const t = foldText(r.title); return t.startsWith(first) ? 0 : new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t) ? 1 : 2; };
  return out.map((r, i) => ({ r, i, n: rank(r) })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.r);
}
