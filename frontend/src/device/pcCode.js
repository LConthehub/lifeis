/**
 * The code that unlocks the Windows version, with no account and no server.
 *
 * The Windows add-on is paused (Dec 15, 2026): nothing offers it. This file is kept for later.
 * To bring it back, show <AddWindows /> in Settings again (see components/UnlockButtons.jsx) and offer the
 * add_windows product in the stores.
 *
 *   1. The Windows version makes a "PC number" at random, once, and shows it (8 characters, in groups of 4).
 *   2. On the phone, once "Add the Windows version" is bought, the person types that PC number and the phone
 *      shows a code: a keyed hash of the PC number, shortened to 12 characters in groups of 4.
 *   3. On the PC the person types the code. The PC makes the same hash of its own number and compares.
 *
 * Plainly: the key below ships inside the app, so anyone who takes the app apart can make codes. This stops
 * casual sharing only: a code works on the one PC number it was made for, so passing it on does nothing for a
 * friend's computer unless they also pass on that computer's number. The owner knows this and accepts it.
 *
 * No look-alike characters (no 0, O, 1, I or L) so a number read off a screen is easy to type. Typing is
 * forgiving: case, spaces and dashes do not matter.
 */
const KEY = 'life-is-windows-code-v1-this-key-ships-inside-the-app';
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** What was typed, reduced to capital letters and digits only. */
export const clean = (typed) => String(typed ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const grouped = (text) => text.match(/.{1,4}/g).join('-');
const fromBytes = (bytes, length) => Array.from(bytes.slice(0, length), (b) => ALPHABET[b % ALPHABET.length]).join('');

/** A new PC number, like "K7QM-2XW9". */
export function newPcNumber() {
  return grouped(fromBytes(crypto.getRandomValues(new Uint8Array(8)), 8));
}

/** Whether what was typed is a whole PC number (8 characters from the alphabet). */
export function isPcNumber(typed) {
  const text = clean(typed);
  return text.length === 8 && [...text].every((c) => ALPHABET.includes(c));
}

/** The code for a PC number, like "4HQ7-M2XR-9TKD". */
export async function codeFor(pcNumber) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode('windows:' + clean(pcNumber)));
  return grouped(fromBytes(new Uint8Array(signed), 12));
}

/** Whether a typed code is the right one for this PC number. */
export async function codeMatches(pcNumber, typedCode) {
  const typed = clean(typedCode);
  return typed.length === 12 && typed === clean(await codeFor(pcNumber));
}
