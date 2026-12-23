/**
 * Film, music and game lookups are not in the phone app keeping things on the phone: MusicBrainz's free service is for
 * non-commercial use, UPCitemdb's terms do not say, and the app is sold. The app's own answers
 * (frontend/src/device/answer.js) hold them back, even when the switch was turned on earlier or came in a backup.
 * Books and groceries are still looked up, by an app that says its name.
 */
import { expect, it } from 'vitest';
import { lookups, migrate, type Db, type Fetcher } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers, withoutTitleServices } from '../../frontend/src/device/answer.js';

type Reply = { status: number; data: any };
const SAID = 'Film, music and game lookups are only in a Life Is you host, not in the phone app.';
const RECORD = '5099902987620';
const TITLE_SITES = /musicbrainz\.org|upcitemdb\.com/;

/** A phone that had the switch on already, and whose way out records every address asked and the headers sent. */
async function phone() {
  const db: Db = memoryDb();
  await migrate(db);
  const asked: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetcher: Fetcher = async (url, headers) => { asked.push({ url, headers: headers ?? {} }); return { status: 200, json: async () => ({}), text: async () => '{}', bytes: async () => new Uint8Array() } as never; };
  const answer = (await deviceAnswers(db, { fetcher })) as (method: string, address: string, body?: unknown) => Promise<Reply>;
  await answer('GET', '/api/auth/status'); // makes the one person of a device
  const me = (await db.get<{ id: number }>('SELECT id FROM users ORDER BY id LIMIT 1'))!.id;
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'lookup_titles', '1')", [me]);
  return { db, answer, asked, fetcher, me };
}

it('sends no film, album or game barcode from the phone app, even when the switch was on already', async () => {
  const { answer, asked } = await phone();
  const state = (await answer('GET', '/api/lookups')).data;
  expect(state).toMatchObject({ available: true, titles: false });
  expect(state).not.toHaveProperty('title_services');

  const looked = await answer('GET', `/api/lookups/title?code=${RECORD}`);
  expect([looked.status, looked.data.detail]).toEqual([400, SAID]);
  const turned = await answer('PUT', '/api/lookups', { titles: true });
  expect([turned.status, turned.data.detail]).toEqual([400, SAID]);
  expect((await answer('PUT', '/api/lookups', { titles: false })).status).toBe(200);
  expect(asked.filter(({ url }) => TITLE_SITES.test(url))).toEqual([]);
});

it('still looks books and groceries up on the phone, saying which app asks', async () => {
  const { answer, asked } = await phone();
  expect((await answer('PUT', '/api/lookups', { books: true, groceries: true })).data).toMatchObject({ books: true, groceries: true, titles: false });
  expect((await answer('GET', '/api/lookups/book?code=9780140328721')).status).toBe(200);
  expect((await answer('GET', '/api/lookups/product?code=3017620422003')).status).toBe(200);
  expect(asked.map(({ url }) => new URL(url).hostname)).toEqual(['openlibrary.org', 'world.openfoodfacts.org']);
  for (const { headers } of asked) expect(headers['User-Agent']).toMatch(/^LifeIs\//);
});

it('the way out of the phone refuses both services and lets others through', async () => {
  const seen: string[] = [];
  const way = withoutTitleServices(async (url: string) => { seen.push(url); return { status: 200 }; });
  for (const url of ['https://musicbrainz.org/ws/2/release/', 'https://api.upcitemdb.com/prod/trial/lookup', 'https://www.upcitemdb.com/']) await expect(way(url, {})).rejects.toThrow();
  await way('https://openlibrary.org/api/books', {});
  expect(seen).toEqual(['https://openlibrary.org/api/books']);
});

it('a hosted Life Is is unchanged: the same switch still looks a record up', async () => {
  const { db, asked, fetcher, me } = await phone();
  await lookups(db, me, () => new Date(), fetcher).title(RECORD);
  expect(asked.some(({ url }) => TITLE_SITES.test(url))).toBe(true);
});
