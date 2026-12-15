import { useEffect, useState } from 'react';
import axios from 'axios';
import { t } from './lang.js';

/**
 * The kinds of project Life Is knows by name, and the examples it shows for each, so the grayed-out hints
 * on a woodworking project talk about screws and not zippers. A kind is still whatever the person types:
 * these are only suggestions, matched on the words in it.
 *
 * The names are the kinds of project in the shared list of kinds (core/src/catalog.ts, `PROJECT_KINDS`). The list the pages offer
 * comes from the server (`project_kinds`); the names here are the fallback for when that request fails, and a core test keeps them
 * the same. The order of this list is the order the words are tried in: "Cooking and baking" comes before "Kitchen".
 *
 * Each has: `project` (an example name), `notes` (what notes are for), `uses` (something it might use),
 * `usesNote` (a note on that), and `did` (a line for the time spent on it).
 */
export const HINTS = [
  { name: 'Sewing', match: /sew|quilt|dressmak|tailor|embroider|cross.?stitch|needlepoint/i,
    project: t('Linen shirt dress'), notes: t("Measurements, changes to the pattern, what you'd do differently"),
    uses: t('9 inch zipper'), usesNote: t('for the lining, view B…'), did: t('Cut out the bodice.') },
  { name: 'Yarn', match: /knit|crochet|yarn|macram/i,
    project: t('Cabled cardigan'), notes: t("Gauge, needle size, changes to the pattern, what you'd do differently"),
    uses: t('Stitch markers'), usesNote: t('for the cuffs, held double…'), did: t('Finished the left sleeve.') },
  { name: 'Woodworking', match: /wood|carpent|furniture|cabinet|whittl|turning/i,
    project: t('Garage shelves'), notes: t("Measurements, the cut list, the finish, what you'd do differently"),
    uses: t('2 inch wood screws'), usesNote: t('for the back panel…'), did: t('Cut and sanded the shelves.') },
  { name: 'Garden', match: /garden|yard|plant|lawn|landscap|vegetable|orchard/i,
    project: t('Raised bed for tomatoes'), notes: t('What went where, when it was sown, what did well'),
    uses: t('Tomato cages'), usesNote: t('for the back row…'), did: t('Sowed the first row.') },
  { name: 'Cooking and baking', match: /cook|bak|bread|brew|ferment|canning|preserv|smok|barbecue|bbq/i,
    project: t('Sourdough starter'), notes: t("Timings, temperatures, what you changed and what you'd change next time"),
    uses: t('Bread flour'), usesNote: t('for the first feeding…'), did: t('Fed the starter.') },
  { name: 'Kitchen', match: /kitchen|pantry|cookware|utensil|appliance|bakeware|cupboard/i,
    project: t('Clear out the kitchen drawers'), notes: t('What stays, what goes, and where each thing lives'),
    uses: t('Drawer dividers'), usesNote: t('for the utensil drawer…'), did: t('Sorted the spice drawer.') },
  { name: 'Camping', match: /camp|hik|backpack|trail|tents?/i,
    project: t('Get the camping gear ready'), notes: t('What to pack, what ran out, what to bring next time'),
    uses: t('Stove fuel'), usesNote: t('for the weekend trip…'), did: t('Checked the tent for leaks.') },
  { name: 'Fishing', match: /fish|angl|tackle|lures?|fly.?tying/i,
    project: t('Tie new leaders for the lake'), notes: t('Where and when, what worked, what to bring next time'),
    uses: t('Spare hooks'), usesNote: t('size 6, for the trout trip…'), did: t('Put new line on the reel.') },
  { name: 'Hunting and shooting', match: /hunt|shoot|archery|range|decoy/i,
    project: t('Get ready for deer season'), notes: t('Dates, what to bring, what to check before you go'),
    uses: t('Blaze orange vest'), usesNote: t('for opening weekend…'), did: t('Checked the pack and boots.') },
  { name: 'Sports and bikes', match: /sport|bike|bicycle|cycl|soccer|baseball|basketball|\bski|skate|swim|\brun(ning)?\b|scooter/i,
    project: t("Tune up the kids' bikes"), notes: t('What was done, what parts you bought, what to check next time'),
    uses: t('Inner tubes'), usesNote: t('for the back tires…'), did: t('Pumped the tires and oiled the chains.') },
  { name: 'Car', match: /car\b|cars\b|auto|truck|motor|mechanic|engine|boat|tractor|mower/i,
    project: t('Replace the front brake pads'), notes: t('Part numbers, torque specs, the mileage, what to check next time'),
    uses: t('Brake cleaner'), usesNote: t('for the front axle…'), did: t('Swapped the front pads.') },
  { name: 'Tools and repairs', match: /\btools?\b|workshop|sharpen|tune.?up/i,
    project: t('Sharpen the garden tools'), notes: t('What was done, what to buy, where each tool lives'),
    uses: t('Sharpening stone'), usesNote: t('for the shovel edge…'), did: t('Sharpened the hand tools.') },
  { name: 'Home repair', match: /home|house|repair|diy|renovat|remodel|paint(?!ing a (picture|portrait))|plumb|electric|maintenance|fix/i,
    project: t('Repaint the hallway'), notes: t('Paint color and finish, measurements, who did the work and what it cost'),
    uses: t("Painter's tape"), usesNote: t('for the trim…'), did: t('Patched and primed the wall.') },
  { name: 'Art', match: /art\b|arts\b|craft|draw|sketch|watercolor|painting|pottery|ceramic|jewel|bead|paper|scrapbook|candle|soap|resin|leather/i,
    project: t('Watercolor of the lake'), notes: t("Colors and paper used, what worked, what you'd do differently"),
    uses: t('Cold-press paper'), usesNote: t('for the final version…'), did: t('Blocked in the sky.') },
  { name: 'Electronics', match: /electron|computer|solder|arduino|raspberry|robot|3d.?print|printer|code|program|server|radio/i,
    project: t('Weather station'), notes: t('Part numbers, wiring, settings, what to try next'),
    uses: t('Jumper wires'), usesNote: t('for the sensor board…'), did: t('Wired up the sensor.') },
  { name: 'Music', match: /music|guitar|piano|violin|drum|sing|song|band|record/i,
    project: t('Learn "Blackbird"'), notes: t('Tuning, tempo, the hard parts, what to practice next'),
    uses: t('New strings'), usesNote: t('light gauge…'), did: t('Practiced the intro.') },
  { name: 'Writing and study', match: /writ|book|novel|blog|journal|study|learn|course|class|language|research|genealog|family tree/i,
    project: t('Family cookbook'), notes: t('The outline, sources, what is left to do'),
    uses: t('Photo paper'), usesNote: t('for the cover…'), did: t('Drafted the first chapter.') },
];

/** The names offered when the list can't be fetched from the server. A core test keeps them the same as core's `PROJECT_KINDS`. */
export const FALLBACK_KINDS = HINTS.map((k) => k.name);

/** What is shown when the kind is empty or isn't one of the above: examples that fit anything. */
const ANY = { project: t('Garage shelves, a quilt, the spring planting'), notes: t("Measurements, what you changed, what you'd do differently"),
  uses: t('What it needs'), usesNote: t('what it is for…'), did: t('What got done.') };

/** The examples to show for a kind of project: by its name, else by the words in it. */
export function hintsFor(kind) {
  const words = (kind || '').trim();
  if (!words) return ANY;
  // The kind's English name, or the same name in the language on screen (the placeholder offers it), or the words in it. Nothing is saved from here.
  const low = words.toLowerCase();
  return HINTS.find((k) => k.name.toLowerCase() === low || t(k.name).toLowerCase() === low) || HINTS.find((k) => k.match.test(words)) || ANY;
}

/** The kinds to offer: the person's own first, then the ones Life Is knows (from the server, or the fallback) that they haven't used. */
export function kindChoices(mine = [], offered = FALLBACK_KINDS) {
  const have = new Set(mine.map((a) => a.toLowerCase()));
  return [...mine, ...offered.filter((name) => !have.has(name.toLowerCase()))];
}

let fetched = null;
/** The kinds of project from the server (`project_kinds` of the shared list), or the fallback until they come. */
export function useProjectKinds() {
  const [names, setNames] = useState(fetched ?? FALLBACK_KINDS);
  useEffect(() => {
    if (fetched) return;
    axios.get('/api/things/catalog').then(({ data }) => {
      if (Array.isArray(data.project_kinds) && data.project_kinds.length > 0) { fetched = data.project_kinds; setNames(fetched); }
    }).catch(() => {});
  }, []);
  return names;
}
