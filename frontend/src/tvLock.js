/**
 * Locking and opening the copy for the TV (see tvScreen.js). Its own file with nothing else in it, so a computer can test it
 * against the TV's Java (tv/tests/cross.mjs). Pairing: the short code on the TV
 * makes a key with PBKDF2 (HMAC-SHA1, 100000 rounds, salt "lifeis-tv-1", 256 bits); with it the phone proves it knows the code
 * and the TV hands back a random long key. Copies are locked with that long key (AES-GCM, a new 12 byte iv each time), so the
 * short code opens nothing once pairing is over. The TV does the same in Lock.java and Hub.java.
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

/** Locks a short hello with the pairing code, to prove to the TV this phone knows the code. { iv, ct }. */
export async function pairBody(code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code), new TextEncoder().encode('hello'))) };
}
/** The TV's answer to a right pairing code: the long key, locked with the same code. Gives the key as base64 text. */
export async function readPairAnswer(code, body) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(body.iv) }, await keyFor(code), unb64(body.ct));
  const key = new TextDecoder().decode(plain);
  if (unb64(key).length !== 32) throw new Error('The TV sent a key that is the wrong size.');
  return key;
}
/** The long key from the base64 text kept on the phone. */
const longKey = (text) => crypto.subtle.importKey('raw', unb64(text), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** The locked body for the TV: { iv, ct }. `seq` only goes up, so a copy sent again later is refused by the TV. */
export async function lock(key, data, seq = Date.now()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ seq, data }));
  return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await longKey(key), plain)) };
}
/** The other way, for tests. */
export async function unlock(key, body) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(body.iv) }, await longKey(key), unb64(body.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

/** What the TV's pairing picture says: "lifeis-tv:192.168.0.244/QEND2BN6". The address and the code, or null if it is something else. */
export function parseTvQr(text) {
  const m = /^lifeis-tv:(\d{1,3}(?:\.\d{1,3}){3})\/([A-Z0-9]{8})$/.exec(String(text ?? '').trim());
  return m ? { address: m[1], code: m[2] } : null;
}
