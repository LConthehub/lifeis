// Checks the Spanish words against the pages.
//   node scripts/lang-check.mjs                     every page and piece
//   node scripts/lang-check.mjs Week Recipes        only files whose path has one of these words
//   node scripts/lang-check.mjs --loose Week        also list English that looks like it is shown without t()
// It reads the files as text: nothing is built or run.
//  1. MISSING: a sentence given to t() or plural() that Spanish has no words for (it would show in English).
//  2. CLASH: one English sentence with two different Spanish wordings in two lists.
//  3. PLURAL: a plural() sentence whose Spanish is not { one, other }, or a t() sentence whose Spanish is.
//  4. HOLES: a {name} in the English that the Spanish dropped, or one the Spanish made up.
//  5. TOO LOOSE: a sentence with {1} holes (see said() in lang.js) that begins with a hole and has under 6 letters of its own: it would catch others.
//  6. (--loose) LOOSE: text between tags, or in placeholder, title, aria-label or alt, that is not inside t().
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const src = path.join(root, 'frontend', 'src');
const args = process.argv.slice(2);
const loose = args.includes('--loose');
const only = args.filter((a) => !a.startsWith('--'));

const lists = [path.join(src, 'lang', 'es.js'), ...fs.readdirSync(path.join(src, 'lang', 'es')).filter((f) => f.endsWith('.js')).map((f) => path.join(src, 'lang', 'es', f))];
const words = {};
const problems = [];
for (const file of lists) {
  const list = (await import(pathToFileURL(file).href)).default;
  for (const [english, spanish] of Object.entries(list)) {
    if (english in words && JSON.stringify(words[english].spanish) !== JSON.stringify(spanish)) problems.push(`CLASH ${path.basename(file)} and ${words[english].file}: ${JSON.stringify(english)}`);
    words[english] = { spanish, file: path.basename(file) };
    if (/^\W*\{\d+\}/.test(english) && english.replace(/\{\d+\}|[^A-Za-z]/g, '').length < 6) problems.push(`TOO LOOSE ${path.basename(file)}: ${JSON.stringify(english)}`);
  }
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'lang' ? [] : walk(path.join(dir, e.name))) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
const files = walk(src).filter((f) => only.length === 0 || only.some((word) => f.replace(/\\/g, '/').includes(word)));

// A quoted sentence as it is written in the code, turned into the sentence itself.
const QUOTED = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`\\\\$]|\\\\.)*`';
const read = (quoted) => { try { return quoted[0] === '`' ? quoted.slice(1, -1).replace(/\\`/g, '`') : Function(`return ${quoted}`)(); } catch { return null; } };
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const line = (text, at) => text.slice(0, at).split('\n').length;

let asked = 0;
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const name = path.relative(root, file).replace(/\\/g, '/');
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])t\(\s*(${QUOTED})`, 'g'))) {
    const english = read(m[1]); if (english === null) continue;
    asked += 1;
    const found = words[english];
    if (!found) problems.push(`MISSING ${name}:${line(text, m.index)} ${JSON.stringify(english)}`);
    else if (typeof found.spanish !== 'string') problems.push(`PLURAL ${name}:${line(text, m.index)} t() is given a sentence whose Spanish is { one, other }: ${JSON.stringify(english)}`);
    else if (holes(english) !== holes(found.spanish)) problems.push(`HOLES ${found.file}: ${JSON.stringify(english)} has {${holes(english)}}, the Spanish has {${holes(found.spanish)}}`);
  }
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])plural\(\s*[^,]+?,\s*(${QUOTED})\s*,\s*(${QUOTED})`, 'g'))) {
    const one = read(m[1]); const other = read(m[2]); if (other === null) continue;
    asked += 1;
    const found = words[other];
    if (!found) problems.push(`MISSING ${name}:${line(text, m.index)} plural ${JSON.stringify(other)}`);
    else if (typeof found.spanish === 'string' || !found.spanish.one || !found.spanish.other) problems.push(`PLURAL ${found.file}: ${JSON.stringify(other)} needs { one, other }`);
    else for (const form of Object.values(found.spanish)) if (!holes(form).split(',').every((h) => !h || h === 'n' || `${one}${other}`.includes(`{${h}}`))) problems.push(`HOLES ${found.file}: plural ${JSON.stringify(other)}`);
  }
  if (loose) {
    const shown = [];
    for (const m of text.matchAll(/>\s*([A-Z][^<>{}\n]*[a-z][^<>{}\n]*)\s*</g)) shown.push([m.index, m[1].trim()]);
    for (const m of text.matchAll(/\b(?:placeholder|title|aria-label|alt|label)="([^"{}]*[A-Za-z]{3}[^"{}]*)"/g)) shown.push([m.index, m[1]]);
    for (const [at, said] of shown) if (/[A-Za-z]{3}/.test(said) && !/^[a-z-]+$/.test(said)) problems.push(`LOOSE ${name}:${line(text, at)} ${JSON.stringify(said.slice(0, 80))}`);
  }
}

// What core itself says about the services that send something out (what is sent, to whom, what an AI app may do) has to be
// readable in Spanish too. These are constants a page shows as they arrive, so no t() above asks for them.
if (only.length === 0) {
  const core = await import(pathToFileURL(path.join(root, 'core', 'src', 'index.ts')).href);
  const seen = new Set();
  const check = (value, from) => {
    if (typeof value === 'string') { if (/^[A-Z].{24,}[.?!]$/s.test(value)) { asked += 1; if (!words[value]) problems.push(`MISSING core ${from} ${JSON.stringify(value)}`); } return; }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const [key, inner] of Object.entries(value)) check(inner, `${from}.${key}`);
  };
  for (const [name, value] of Object.entries(core)) if (/_SERVICE$|^CONNECTOR_|^LOOKUPS?$|_SERVICES$/.test(name)) check(value, name);
}

console.log(problems.join('\n'));
const count = (kind) => problems.filter((p) => p.startsWith(kind)).length;
console.log(`${files.length} files, ${asked} sentences asked for, ${Object.keys(words).length} in Spanish. Missing ${count('MISSING')}, clashes ${count('CLASH')}, plural ${count('PLURAL')}, holes ${count('HOLES')}${loose ? `, loose ${count('LOOSE')}` : ''}.`);
process.exit(count('MISSING') + count('CLASH') + count('PLURAL') + count('HOLES') > 0 ? 1 : 0);
