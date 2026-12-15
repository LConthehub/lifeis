/**
 * The databases "Start fresh" leaves on the phone. Starting fresh never deletes the old one: its name goes on a list
 * (kept 'old_databases') and "Use my old data again" switches to the newest. A switch swaps the two names, so the one
 * being left goes on the list and what was added to it stays on the phone, ready to switch back to. They are never
 * combined. `kept` is the phone's small store (kept.js), `first` is the name the very first database has.
 */

/** The names on the list, oldest first. */
export async function olderOnes(kept) {
  try { const list = JSON.parse((await kept.get('old_databases')) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

const remember = (kept, list) => kept.set('old_databases', JSON.stringify(list));

/** After a new database has opened: the one in use goes on the list, the new name is used, and the first question is asked again. */
export async function leaveForFresh(kept, name, current) {
  const list = await olderOnes(kept);
  if (!list.includes(current)) list.push(current);
  await remember(kept, list);
  await kept.set('database_name', name);
  await kept.remove('place');
}

/** Switches to the newest name on the list, and puts the one in use on the list. False when there is none. */
export async function switchToOld(kept, first) {
  const list = await olderOnes(kept);
  const name = list.pop();
  if (!name) return false;
  const leaving = (await kept.get('database_name')) || first;
  // Put at the far end, so with several of them each press reaches the next one and none is out of reach.
  if (leaving !== name && !list.includes(leaving)) list.unshift(leaving);
  await kept.set('database_name', name);
  await remember(kept, list);
  await kept.set('place', { kind: 'device' });
  return true;
}
