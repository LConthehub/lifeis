/**
 * Locking and opening the copy for the TV (see tvScreen.js). Its own file with nothing else in it, so a computer can test it
 * against the TV's Java (tv/tests/cross.mjs). The key is made from the TV's code with PBKDF2 (HMAC-SHA1, 100000 rounds, salt
 * "lifeis-tv-1", 256 bits) and the copy is locked with AES-GCM and a new 12 byte iv each time. The TV does the same in Lock.java.
 */
const SALT = 'lifeis-tv-1';
const ITERATIONS = 100000;

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFor(code) {
  if (!globalThis.crypto?.subtle) throw new Error('This page can not lock the copy. Use the phone app, or open Life Is at http://localhost.');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode(SALT), iterations: ITERATIONS, hash: 'SHA-1' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The locked body for the TV: { iv, ct }. `seq` only goes up, so a copy sent again later is refused by the TV. */
export async function lock(code, data, seq = Date.now()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ seq, data }));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code), plain)) };
}
/** The other way, for tests. */
export async function unlock(code, body) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(body.iv) }, await keyFor(code), unb64(body.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

