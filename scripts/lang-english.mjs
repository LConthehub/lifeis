// Writes the English the pages show (every sentence that goes through t() or plural()) as one plain text file,
// grouped by the page or piece it is on, for a person or another reader to check the wording.
//   node scripts/lang-english.mjs <file to write>
// Reads frontend/src only. Changes nothing. Pages not yet put through t() are not in it.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const src = path.join(root, 'frontend', 'src');
const out = process.argv[2];
if (!out) { console.error('Say where to write: node scripts/lang-english.mjs <file>'); process.exit(2); }

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'lang' ? [] : walk(path.join(dir, e.name))) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
const QUOTED = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`\\\\$]|\\\\.)*`';
const read = (quoted) => { try { return quoted[0] === '`' ? quoted.slice(1, -1).replace(/\\`/g, '`') : Function(`return ${quoted}`)(); } catch { return null; } };

const seen = new Set();
const lines = ['Life Is: the English on the pages, grouped by where it shows.', 'Words in {braces} are filled in by the app. A pair marked ONE / MANY is the same line for one thing and for more than one.', ''];
let count = 0;
for (const file of walk(src).sort()) {
  const text = fs.readFileSync(file, 'utf8');
  const found = [];
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])plural\(\s*[^,]+?,\s*(${QUOTED})\s*,\s*(${QUOTED})`, 'g'))) {
    const one = read(m[1]); const many = read(m[2]);
    if (one === null || many === null || seen.has(many)) continue;
    seen.add(many); found.push([m.index, `ONE: ${one}\nMANY: ${many}`]);
  }
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.])t\(\s*(${QUOTED})`, 'g'))) {
    const english = read(m[1]);
    if (english === null || seen.has(english)) continue;
    seen.add(english); found.push([m.index, `EN: ${english}`]);
  }
  if (!found.length) continue;
  found.sort((a, b) => a[0] - b[0]);
  lines.push(`===== ${path.relative(src, file).replace(/\\/g, '/')} (${found.length}) =====`, '', ...found.flatMap(([, words]) => [words, '']));
  count += found.length;
}
fs.writeFileSync(out, lines.join('\n'), 'utf8');
console.log(`${count} lines written to ${out}`);
