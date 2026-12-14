// A photo picked in the Ask box, handed to the page that reads it (a receipt, a recipe, a note).
//
// It is held in memory only: never in the address, in storage or on the server. It is given out once, to the first
// page that asks for it, and then forgotten. It is also forgotten on Cancel, on sign-out and when the chat is cleared
// (assistantChat.js calls clear()), so a photo never waits around for the next person.
let held = null;                       // { kind: 'receipt' | 'recipe' | 'note', file }
const listeners = new Set();

export const photoHandoff = {
  /** Holds one photo for a reader, and tells a page that is already open. A second photo replaces the first. */
  give(kind, file) { held = { kind, file }; for (const fn of [...listeners]) fn(kind); },
  /** Whether a photo for this reader is waiting. Does not give it out. */
  has(kind) { return held?.kind === kind; },
  /** The photo for this reader, once. Null when there is none (a page opened as usual). */
  take(kind) {
    if (held?.kind !== kind) return null;
    const { file } = held;
    held = null;
    return file;
  },
  /** Forgets any photo waiting. */
  clear() { held = null; },
  /** Calls fn(kind) when a photo is given while a page is open. Returns the way to stop. */
  listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
