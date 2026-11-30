/**
 * What the phone hands back when it asks an outside address (frontend/src/device/phoneAnswer.js). Each case is what
 * Android's HttpRequestHandler.readData really gives: JSON already read, failures as plain words, the rest as base64.
 */
import { expect, it } from 'vitest';

type Answer = { status: number; type: string | null; header: (name: string) => string | null; bytes: () => Promise<Uint8Array>; json: () => Promise<unknown> };
// By its address, so the type checker does not follow it into the pages.
const file = new URL('../../frontend/src/device/phoneAnswer.js', import.meta.url).href;
const { phoneAnswer } = await import(/* @vite-ignore */ file) as { phoneAnswer: (got: { status: number; data?: unknown; headers?: Record<string, string> }) => Answer };

const JSON_TYPE = { 'Content-Type': 'application/json; charset=utf-8' };
const words = async (answer: Answer) => new TextDecoder().decode(await answer.bytes());

it('JSON that Android has already read is read again as it was: a look-up gets its answer', async () => {
  const found = { items: [{ title: 'Crayons, 24 count', category: 'Arts' }] };
  const answer = phoneAnswer({ status: 200, data: found, headers: JSON_TYPE });
  expect(await answer.json()).toEqual(found);
  expect(JSON.parse(await words(answer))).toEqual(found);
  for (const data of [[1, 2], 7, 0, true, false, null]) expect(await phoneAnswer({ status: 200, data, headers: JSON_TYPE }).json()).toEqual(data);
});

it('accents and emoji in JSON come through whole', async () => {
  const data = { name: 'Café crème 🧁' };
  expect(await phoneAnswer({ status: 200, data, headers: JSON_TYPE }).json()).toEqual(data);
});

it('anything that is not JSON still comes as its own bytes: a picture, a web page, a calendar', async () => {
  const picture = new Uint8Array([0xff, 0xd8, 0x00, 0x80, 0xfe]);
  const answer = phoneAnswer({ status: 200, data: btoa(String.fromCharCode(...picture)), headers: { 'content-type': 'image/jpeg' } });
  expect([...(await answer.bytes())]).toEqual([...picture]);
  // JSON sent under another type is bytes too, and still reads.
  expect(await phoneAnswer({ status: 200, data: btoa('{"ok":true}'), headers: { 'Content-Type': 'text/javascript' } }).json()).toEqual({ ok: true });
});

it('an answer that says it failed comes through with its status, whatever its words are', async () => {
  // Plain words are not base64: unpacking them threw, and "not found" was told as "couldn't be reached".
  const missing = phoneAnswer({ status: 404, data: '<h1>Not found!</h1>', headers: { 'Content-Type': 'text/html' } });
  expect([missing.status, await words(missing)]).toEqual([404, '<h1>Not found!</h1>']);
  const tooMany = phoneAnswer({ status: 429, data: { code: 'TOO_FAST' }, headers: JSON_TYPE });
  expect([tooMany.status, await tooMany.json()]).toEqual([429, { code: 'TOO_FAST' }]);
  expect(await phoneAnswer({ status: 400, data: { errors: [] }, headers: { 'Content-Type': 'application/vnd.api+json' } }).json()).toEqual({ errors: [] });
});

it('words marked as JSON that are not JSON are kept as they came, and reading them as JSON fails', async () => {
  const answer = phoneAnswer({ status: 200, data: '<html>busy</html>', headers: JSON_TYPE });
  expect(await words(answer)).toBe('<html>busy</html>');
  await expect(answer.json()).rejects.toThrow();
});

it('an empty answer is empty, and a header is found however it is written', async () => {
  for (const data of [undefined, null, '']) expect((await phoneAnswer({ status: 200, data, headers: {} }).bytes()).length).toBe(0);
  const answer = phoneAnswer({ status: 200, data: '', headers: { ETag: 'abc' } });
  expect([answer.type, answer.header('etag'), answer.header('missing')]).toEqual([null, 'abc', null]);
  expect(phoneAnswer({ status: 204 }).status).toBe(204);
});
