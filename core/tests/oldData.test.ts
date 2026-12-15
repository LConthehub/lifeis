/** "Start fresh" and "Use my old data again": databases are swapped, never lost or combined (frontend/src/device/oldData.js). */
import { expect, it } from 'vitest';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { leaveForFresh, switchToOld, olderOnes } from '../../frontend/src/device/oldData.js';

function store() {
  const map = new Map<string, any>();
  return { map, get: async (k: string) => map.get(k) ?? null, set: async (k: string, v: any) => { map.set(k, v); }, remove: async (k: string) => { map.delete(k); } };
}

it('starting fresh keeps the database it leaves on the list, and switching back puts the one it leaves on the list too', async () => {
  const kept = store();
  await kept.set('place', { kind: 'device' });
  await leaveForFresh(kept, 'lifeis-b', 'lifeis');
  expect(await kept.get('database_name')).toBe('lifeis-b');
  expect(await olderOnes(kept)).toEqual(['lifeis']);
  expect(await kept.get('place')).toBe(null);

  // The person picked this phone again and added things to lifeis-b. Now they switch back.
  await kept.set('place', { kind: 'device' });
  await switchToOld(kept, 'lifeis');
  expect(await kept.get('database_name')).toBe('lifeis');
  expect(await olderOnes(kept)).toEqual(['lifeis-b']); // what was added since stays, and can be switched back to
  expect(await kept.get('place')).toEqual({ kind: 'device' });

  // And forward again, and back: nothing is ever dropped.
  await switchToOld(kept, 'lifeis');
  expect(await kept.get('database_name')).toBe('lifeis-b');
  expect(await olderOnes(kept)).toEqual(['lifeis']);
});

it('with nothing left behind, switching does nothing', async () => {
  const kept = store();
  expect(await switchToOld(kept, 'lifeis')).toBe(false);
  expect(await kept.get('database_name')).toBe(null);
});

it('the newest one is taken first when there are several', async () => {
  const kept = store();
  await leaveForFresh(kept, 'lifeis-b', 'lifeis');
  await leaveForFresh(kept, 'lifeis-c', 'lifeis-b');
  expect(await olderOnes(kept)).toEqual(['lifeis', 'lifeis-b']);
  await switchToOld(kept, 'lifeis-c');
  expect(await kept.get('database_name')).toBe('lifeis-b');
  expect(await olderOnes(kept)).toEqual(['lifeis-c', 'lifeis']);
  // Every one can be reached by pressing again, the first one too.
  await switchToOld(kept, 'lifeis');
  expect(await kept.get('database_name')).toBe('lifeis');
  await switchToOld(kept, 'lifeis');
  expect(await kept.get('database_name')).toBe('lifeis-c');
});
