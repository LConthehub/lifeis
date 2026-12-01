// The arithmetic of dragging a row to a new place in a list (Customize Home). No page code here, so it can be tested alone.

/**
 * Where a dragged row lands: how many of the other rows are above its middle. `mids` is the middle of each OTHER row, top to bottom,
 * measured before the drag (rows can be different heights). The answer is the dragged row's new index in the whole list.
 */
export function landingIndex(mids, center) {
  let n = 0;
  for (const mid of mids) if (mid < center) n += 1;
  return n;
}

/** The list with `key` taken out and put at index `to`. */
export function placeAt(list, key, to) {
  const from = list.indexOf(key);
  if (from < 0) return list;
  const next = list.filter((k) => k !== key);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, key);
  return next;
}

/**
 * How far to scroll the pop-up on this frame while the pointer is at `y`: up (negative) near the top edge, down (positive) near the bottom
 * edge, faster the closer it gets, and the full speed at or past the edge. 0 anywhere else.
 */
export function scrollStep(y, top, bottom, edge = 56, max = 18) {
  if (y < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - y) / edge));
  if (y > bottom - edge) return Math.ceil(max * Math.min(1, (y - (bottom - edge)) / edge));
  return 0;
}
