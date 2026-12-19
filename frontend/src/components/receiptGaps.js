/**
 * What the receipt did not ring up, as the person has matched its lines to the list (the matches can be changed, so
 * this runs again on every change). Pure: no words, no requests.
 *
 * - missing: lines checked off for this store that no receipt line is matched to. The reader can miss a line, so the
 *   page says to check the paper.
 * - short: lines that ask for a count ("2 cans") where the receipt has fewer. A receipt line that says how many
 *   ("2 @ 1.00") counts as that many; any other counts as one.
 *
 * @param {{ quantity: number | null }[]} items  the receipt's lines
 * @param {(string | number)[]} chosen  for each receipt line, the list line's id it is matched to ('' for none)
 * @param {{ id: number, label: string, count: number | null }[]} lines  the lines checked off for this store
 */
export function receiptGaps(items, chosen, lines) {
  const got = new Map();
  items.forEach((item, i) => {
    const id = chosen[i] === '' || chosen[i] === null || chosen[i] === undefined ? null : Number(chosen[i]);
    if (id === null) return;
    const q = item.quantity;
    const n = typeof q === 'number' && Number.isInteger(q) && q >= 1 ? q : 1;
    got.set(id, (got.get(id) ?? 0) + n);
  });
  const missing = lines.filter((l) => !got.has(l.id)).map((l) => ({ id: l.id, label: l.label }));
  const short = lines.filter((l) => l.count !== null && l.count > 1 && got.has(l.id) && got.get(l.id) < l.count)
    .map((l) => ({ id: l.id, label: l.label, want: l.count, got: got.get(l.id) }));
  return { missing, short };
}
