// Writes every English sentence and its Spanish as one plain text file, for a person or another translator to check.
//   node scripts/lang-export.mjs <file to write>
// Reads the lists in frontend/src/lang only. Changes nothing in the app.
import { readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'frontend', 'src', 'lang');
const out = process.argv[2];
if (!out) { console.error('Say where to write: node scripts/lang-export.mjs <file>'); process.exit(2); }

const files = [['es.js', path.join(root, 'es.js')], ...readdirSync(path.join(root, 'es')).filter((f) => f.endsWith('.js')).sort().map((f) => [`es/${f}`, path.join(root, 'es', f)])];
const lines = ['Life Is: English and Spanish (US), side by side.', 'Each pair is the English on the first line and the Spanish under it. Words in {braces} are filled in by the app and must stay as they are.', ''];
let count = 0;
for (const [name, file] of files) {
  const list = (await import(pathToFileURL(file).href)).default;
  const pairs = Object.entries(list);
  if (!pairs.length) continue;
  lines.push(`===== ${name} (${pairs.length}) =====`, '');
  for (const [english, spanish] of pairs) {
    // An entry that changes with a number has one Spanish line for each form (one thing, more than one).
    if (typeof spanish === 'string') lines.push(`EN: ${english}`, `ES: ${spanish}`, '');
    else lines.push(`EN (more than one): ${english}`, ...Object.entries(spanish).map(([form, words]) => `ES (${form === 'one' ? 'exactly one' : form === 'other' ? 'more than one' : form}): ${words}`), '');
    count += 1;
  }
}
writeFileSync(out, lines.join('\n'), 'utf8');
console.log(`${count} pairs written to ${out}`);
