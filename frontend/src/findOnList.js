/**
 * Finding on the grocery list: every word typed is somewhere in a line's name, amount or note, in any order, with no
 * care for capitals or accents ("jalapeno" finds "jalapeño"). Names that start with what was typed come first.
 * Plain, so it can be tested alone.
 */
const plain = (words) => String(words ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function findOnList(lines, typed) {
  const asked = plain(typed).trim();
  const words = asked.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const rank = (g) => (plain(g.label).startsWith(asked) ? 0 : 1);
  return lines
    .filter((g) => { const all = plain(`${g.label} ${g.amount ?? ''} ${g.note ?? ''}`); return words.every((w) => all.includes(w)); })
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i)
    .map((x) => x.g);
}
