/**
 * Which spot some typed words mean. The whole path ("House › Living room"), or just its last part ("Living room"),
 * in any case, with › > or / between the parts. One spot fits: { spot }. None: { none: true }. More than one: { several: [...] }.
 * A page only picks the spot when exactly one fits, and never drops the words quietly otherwise.
 */
const clean = (text) => String(text ?? '').split(/\s*(?:›|>|\/)\s*/).map((n) => n.trim().replace(/\s+/g, ' ')).filter(Boolean).join(' › ').toLowerCase();

export function matchPlace(places, text) {
  const q = clean(text);
  if (!q) return { none: true };
  const whole = places.filter((p) => clean(p.path) === q);
  if (whole.length === 1) return { spot: whole[0] };
  const ends = places.filter((p) => clean(p.path) === q || clean(p.name) === q || clean(p.path).endsWith(` › ${q}`));
  if (ends.length === 1) return { spot: ends[0] };
  return ends.length ? { several: ends } : { none: true };
}
