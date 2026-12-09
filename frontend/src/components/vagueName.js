// Names a scan gives that say what a thing looks like, not what it is: "Green box", "Jar with red lid",
// "Unlabeled cans". Used to offer "Name it now" before saving. A guess: a wrong guess only shows one extra choice.

const COLORS = 'red|green|blue|yellow|orange|purple|pink|brown|black|white|gray|grey|silver|gold|clear|tan|beige|dark|light';
const HOLDERS = 'box|boxes|jar|jars|can|cans|bag|bags|bottle|bottles|tin|tins|container|containers|packet|packets|package|packages|pouch|tub|tubs|carton|cartons|item|items|thing|things|object|objects|stuff';
const OPENING = new RegExp(`^(?:(?:a|an|the|some)\\s+)?(?:(?:${COLORS})\\s+)+(?:\\w+\\s+)?(?:${HOLDERS})$`, 'i');
const WITH_LID = new RegExp(`^(?:(?:a|an|the|some)\\s+)?(?:${HOLDERS})\\s+(?:with|in|and)\\s+(?:an?\\s+|the\\s+)?(?:${COLORS})\\b`, 'i');
const UNKNOWN = new RegExp(`^(?:(?:a|an|the|some)\\s+)?(?:unlabeled|unlabelled|unmarked|unknown|unnamed|untitled|plain|generic|mystery|misc|miscellaneous|new)\\s+(?:${HOLDERS})?\\s*(?:${HOLDERS})?$`, 'i');
const BARE = new RegExp(`^(?:${HOLDERS})$`, 'i');

/** True when the name only describes a container or a color. */
export function isVagueName(name) {
  const text = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!text || text.length > 60) return false;
  return OPENING.test(text) || WITH_LID.test(text) || UNKNOWN.test(text) || BARE.test(text);
}
