/**
 * What an outside address answered, as the rest of Life Is expects it, from what the phone hands back.
 *
 * The phone is asked for the plain bytes, but Android (Capacitor's HttpRequestHandler.readData) only gives them,
 * as base64, for an answer that worked and isn't JSON. Otherwise it hands back something else:
 *   - JSON (application/json) comes already read: an object, a list, a number, true, false or null.
 *   - An answer that says it failed (400 and up) comes as its plain words, or already read if it is JSON.
 *   - Words marked as JSON that aren't JSON come as they were.
 */
const unpacked = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const written = (text) => new TextEncoder().encode(text);

const headerOf = (headers, wanted) => {
  for (const name of Object.keys(headers ?? {})) if (name.toLowerCase() === wanted.toLowerCase()) return headers[name];
  return null;
};

function bytesOf({ status, data }, type) {
  const json = /application\/(vnd\.api\+)?json/i.test(type ?? '');
  if (data === undefined) return new Uint8Array();
  if (typeof data !== 'string') return data === null && !json ? new Uint8Array() : written(JSON.stringify(data));
  if (status >= 400 || /application\/json/i.test(type ?? '')) return written(data);
  return unpacked(data);
}

export function phoneAnswer(got) {
  const type = headerOf(got.headers, 'content-type');
  const bytes = bytesOf(got, type);
  return {
    status: got.status, type,
    header: (wanted) => headerOf(got.headers, wanted),
    bytes: async () => bytes,
    json: async () => JSON.parse(new TextDecoder().decode(bytes)),
  };
}
