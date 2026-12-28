// Starts a new version: sets the number everywhere it is written, closes the changelog, and starts the file with the
// words for the stores. It changes files in this folder only. Nothing is sent or tagged.
//
//   node scripts/release/start.mjs 1.0.13          Docker's number follows release.json: the same, or the next one up
//   node scripts/release/start.mjs 1.0.13 0.6.0    or say Docker's number yourself
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { changelogPart, LIMITS } from './notes.mjs';
import { choices, numbersIn } from './run.mjs';
import { Stop } from './net.mjs';

const parts = (v) => v.split('.').map(Number);
export const higher = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] > y[i];
};

/** The changelog's lines as short, plain ones for the stores: a first try, for a person to rewrite. */
export function firstWords(changelog, limit) {
  const lines = [];
  let text = null;
  const done = () => { if (text) lines.push(`- ${text.replace(/[*`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/(?<=\.)\s/)[0]}`); text = null; };
  for (const line of changelog.split('\n')) {
    if (line.startsWith('- ')) { done(); text = line.slice(2); } else if (text && /^\s+\S/.test(line)) text += ` ${line.trim()}`; else done();
  }
  done();
  let out = '';
  for (const line of lines) if (out.length + line.length + 1 <= limit) out += `${line}\n`;
  return out.trim();
}

export async function start(version, docker, { root = '.', today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || (docker && !/^\d+\.\d+\.\d+$/.test(docker))) {
    throw new Stop('Say the version as three numbers: node scripts/release/start.mjs 1.0.13');
  }
  const read = (file) => readFileSync(`${root}/${file}`, 'utf8');
  const now = await numbersIn(read);
  const { dockerMatchesPhones } = choices(read('release.json'));
  const server = docker ?? (dockerMatchesPhones ? version : `${parts(now.server)[0]}.${parts(now.server)[1] + 1}.0`);
  if (dockerMatchesPhones && server !== version) throw new Stop('release.json says Docker has the same number as the phones.');
  if (!higher(version, now.phone)) throw new Stop(`The phones are at ${now.phone}, so ${version} is not a step up.`);
  if (!higher(server, now.server)) throw new Stop(`Docker is at ${now.server}, so ${server} is not a step up.`);
  const helper = JSON.parse(read('custom_components/lifeis/manifest.json')).version;
  if (!higher(server, helper)) throw new Stop(`The Home Assistant add-on is at ${helper}, and it takes Docker's number, so ${server} is not a step up.`);
  const notes = `docs/releases/${version}.md`;
  if (existsSync(`${root}/${notes}`)) throw new Stop(`${notes} is there already.`);
  const code = Number(now.code) + 1;

  // Work everything out first, then write, so a surprise in one file leaves the others alone.
  const writes = {};
  const swap = (file, pattern, to, times) => {
    let left = times;
    const text = (writes[file] ?? read(file)).replace(pattern, (...m) => { left -= 1; return to(...m); });
    if (left !== 0) throw new Stop(`${file} does not look the way this script expects. Nothing was changed.`);
    writes[file] = text;
  };
  const gradle = 'frontend/android/app/build.gradle';
  swap(gradle, /^(\s*versionCode\s+)\d+/m, (_, a) => `${a}${code}`, 1);
  swap(gradle, /^(\s*versionName\s+)"[^"]+"/m, (_, a) => `${a}"${version}"`, 1);
  const old = now.server.replace(/\./g, '\\.');
  for (const p of ['core', 'server', 'frontend']) {
    swap(`${p}/package.json`, new RegExp(`^(  "version": )"${old}"`, 'm'), (_, a) => `${a}"${server}"`, 1);
    // The lock file says it twice at the top: for the file, and for the package itself.
    swap(`${p}/package-lock.json`, new RegExp(`^(  "version": )"${old}"`, 'm'), (_, a) => `${a}"${server}"`, 1);
    swap(`${p}/package-lock.json`, new RegExp(`(\\n    "": \\{\\n      "name": "[^"]+",\\n      "version": )"${old}"`), (_, a) => `${a}"${server}"`, 1);
  }
  swap('custom_components/lifeis/manifest.json', /("version": )"[^"]+"/, (_, a) => `${a}"${server}"`, 1);
  // What a connected AI app is told.
  swap('server/src/connectorRoutes.ts', /^(const VERSION = )'[^']+'/m, (_, a) => `${a}'${server}'`, 1);
  const changelog = read('CHANGELOG.md');
  const fresh = changelogPart(changelog, 'Unreleased');
  if (!fresh) throw new Stop('CHANGELOG.md has nothing under Unreleased, so there is nothing to release.');
  swap('CHANGELOG.md', /^## \[Unreleased\]\s*\n/m, () => `## [Unreleased]\n\n## [${server}] - ${today}\n\nThe phone apps with these changes are version ${version}.\n\n`, 1);

  const draft = (store) => `DRAFT: rewrite these, then take this line out.\n${firstWords(fresh, LIMITS[store] - 60)}`;
  writes[notes] = `# Life Is ${version}

<!-- The words each store shows, and what to try before sending. docs/release.md says how this file is used. -->

## App Store

${draft('App Store')}

## Google Play

${draft('Google Play')}

## Try it on the iPhone

1. Open it over the old version. Your things are still there.

## Try it on Android

1. Open it over the old version. Your things are still there.
2. Settings, Restore my purchase.
`;
  mkdirSync(`${root}/docs/releases`, { recursive: true });
  for (const [file, text] of Object.entries(writes)) writeFileSync(`${root}/${file}`, text);
  return { version, code, server, notes, files: Object.keys(writes) };
}

if (process.argv[1] === import.meta.filename) {
  try {
    const done = await start(process.argv[2], process.argv[3]);
    console.log(`Phones ${done.version} (Android build ${done.code}), Docker ${done.server}. Now write the store words in ${done.notes}.`);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
