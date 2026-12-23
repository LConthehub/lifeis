/**
 * Finds the web addresses in something a person wrote, so they can be tapped (components/NoteText.jsx draws them).
 * Only whole http and https addresses count: "lifeis.living" alone stays words. What closes the sentence around an
 * address, such as a full stop, a comma or a bracket, is left out of it.
 *
 * Gives back the text in pieces, in order: { text } or { text, href }. Put together again they are the text exactly.
 */
const ADDRESS = /\bhttps?:\/\/[^\s<>"“”«»]+/gi;
const PAIRS = { ')': '(', ']': '[', '}': '{' };

function trimmed(address) {
  let end = address.length;
  for (; end > 0; end -= 1) {
    const last = address[end - 1];
    if (/[.,;:!?'’‘…*]/.test(last)) continue;
    // A bracket belongs to the address when it was opened in it: .../Sworl_(mark) keeps its own, "(see https://…)" does not.
    const opens = PAIRS[last];
    if (opens) { const part = address.slice(0, end); if (part.split(last).length > part.split(opens).length) continue; }
    break;
  }
  return address.slice(0, end);
}

const real = (address) => { try { const u = new URL(address); return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname); } catch { return false; } };

export function noteParts(words) {
  const text = String(words ?? '');
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(ADDRESS)) {
    const address = trimmed(m[0]);
    if (!real(address)) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ text: address, href: address });
    at = m.index + address.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
