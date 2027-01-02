// Reads docs/releases/<version>.md: the words each store shows, and the short list to try before sending.
import { readFileSync, existsSync } from 'node:fs';
import { Stop } from './net.mjs';

/** The longest "What's new" each store takes. */
export const LIMITS = { 'App Store': 4000, 'Google Play': 500 };
const LAST = 'GitHub release'; // This section runs to the end of the file, so it may have headings of its own.

export function parseNotes(text) {
  const parts = {};
  let name = null;
  for (const line of text.replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const heading = name === LAST ? null : /^## (.+?)\s*$/.exec(line);
    if (heading) { name = heading[1]; parts[name] = []; } else if (name) parts[name].push(line);
  }
  return Object.fromEntries(Object.entries(parts).map(([key, lines]) => [key, lines.join('\n').trim()]));
}

/**
 * Everything wrong with a version's words, as sentences. An empty list means they can be sent. Only the stores being sent
 * to are looked at, so one store can go while the other's words are still a draft.
 */
export function noteProblems(parts, file, stores = Object.keys(LIMITS)) {
  const wrong = [];
  for (const store of stores) {
    const limit = LIMITS[store];
    if (!parts[store]) wrong.push(`${file} has no words under "## ${store}".`);
    for (const name of [store, `${store}, Spanish`]) {
      const text = parts[name];
      if (!text) continue;
      if (text.length > limit) wrong.push(`"${name}" in ${file} is ${text.length} characters. The most is ${limit}.`);
      if (/\b(TODO|DRAFT)\b/.test(text)) wrong.push(`"${name}" in ${file} still says TODO or DRAFT.`);
    }
  }
  return wrong;
}

export function readNotes(version, root = '.', stores = undefined) {
  const file = `docs/releases/${version}.md`;
  if (!existsSync(`${root}/${file}`)) throw new Stop(`${file} is not on main yet. It holds the "What's new" words.`);
  const parts = parseNotes(readFileSync(`${root}/${file}`, 'utf8'));
  return { file, parts, problems: noteProblems(parts, file, stores) };
}

/** The words for one store in one language: Spanish where the store page is Spanish and there are Spanish words. */
export function wordsFor(parts, store, language) {
  return (/^es\b/i.test(language) && parts[`${store}, Spanish`]) || parts[store];
}

/** One version's part of CHANGELOG.md. */
export function changelogPart(text, version) {
  const lines = text.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start < 0) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## ['));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}
