// Checks the Spanish for the sentences Life Is itself refuses with: every new Problem(...) and new Refusal(...) in core/ and server/.
//   node scripts/said-check.mjs                    how many are missing, file by file
//   node scripts/said-check.mjs kitchen shopping   the missing ones in files with one of these words, ready to translate
// A value dropped into a sentence is a numbered hole, {1}, {2}: the same way the lists in frontend/src/lang/es/ hold them (see said() in lang.js).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ts = createRequire(path.join(root, 'core', 'package.json'))('typescript');
const lang = path.join(root, 'frontend', 'src', 'lang');
const words = {};
for (const file of [path.join(lang, 'es.js'), ...fs.readdirSync(path.join(lang, 'es')).map((f) => path.join(lang, 'es', f))]) Object.assign(words, (await import(pathToFileURL(file).href)).default);

const DIRS = ['core/src', 'server/src'];
const sources = DIRS.flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.ts')).sort()
  .map((name) => ({ dir, name, tree: ts.createSourceFile(name, fs.readFileSync(path.join(root, dir, name), 'utf8'), ts.ScriptTarget.Latest, true) })));
// const NOT_HERE = "..." and const PROBLEMS = { off: "..." }: what a name stands for, in its own file first, then wherever it comes from.
const named = new Map();
for (const { name, tree } of sources) {
  const look = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && /^[A-Z][A-Z_]+$/.test(node.name.text)) {
      named.set(`${name}:${node.name.text}`, node.initializer); if (!named.has(node.name.text)) named.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, look);
  };
  look(tree);
}
const standsFor = (node) => named.get(`${node.getSourceFile().fileName}:${node.text}`) ?? named.get(node.text);

/** Every sentence an expression can come out as; null marks a hole. */
function sentences(node) {
  if (ts.isNonNullExpression(node) || ts.isAsExpression(node)) return sentences(node.expression);
  if (ts.isIdentifier(node) && standsFor(node)) return sentences(standsFor(node));
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && standsFor(node.expression)) {
    const list = standsFor(node.expression);
    const one = ts.isObjectLiteralExpression(list) && list.properties.find((q) => ts.isPropertyAssignment(q) && q.name.text === node.name.text);
    if (one) return sentences(one.initializer);
  }
  if (ts.isBinaryExpression(node) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind)) return [...sentences(node.left), ...sentences(node.right)];
  if (ts.isStringLiteralLike(node)) return [[node.text]];
  if (ts.isParenthesizedExpression(node)) return sentences(node.expression);
  if (ts.isConditionalExpression(node)) return [...sentences(node.whenTrue), ...sentences(node.whenFalse)];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return sentences(node.left).flatMap((l) => sentences(node.right).map((r) => [...l, ...r]));
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce((all, span) => {
      const inner = ts.isConditionalExpression(span.expression) || ts.isStringLiteralLike(span.expression) ? sentences(span.expression) : [[null]];
      return all.flatMap((a) => inner.map((b) => [...a, ...b, span.literal.text]));
    }, [[node.head.text]]);
  }
  return [[null]];
}
const keyOf = (parts) => { let n = 0; return parts.map((p) => (p === null ? `{${n += 1}}` : p)).join(''); };

// What only another program reads, never a person: the answers given to AI apps.
const SKIP = new Set(['connector.ts']);
// Too loose to list as they are (they would catch other sentences too): the lists hold them filled in, one by one.
const OPEN = new Set(['{1} is {2}', '"{1}" {2}', 'Say {1}']);
const only = process.argv.slice(2);
const seen = new Set(); let missing = 0; let total = 0;
/** The part of this piece of code that is a sentence for a person, if it has one. */
function spoken(node, name) {
  if (ts.isNewExpression(node) && ['Problem', 'Refusal'].includes(node.expression.getText())) return node.arguments?.[1];
  if (ts.isNewExpression(node) && node.expression.getText() === 'CannotBringBack') return node.arguments?.[0];
  if (ts.isCallExpression(node) && node.expression.getText() === 'wrongAnswer') return node.arguments[2];
  if (ts.isPropertyAssignment(node) && ['detail', 'why'].includes(node.name.getText()) && sentences(node.initializer).some((p) => p.some((q) => q !== null && / /.test(q)))) return node.initializer;
  if (name === 'kinds.ts' && ts.isReturnStatement(node) && node.expression) return node.expression; // why a kid or helper is told no
  return null;
}
{
  for (const { dir, name, tree: source } of sources) {
    if (SKIP.has(name)) continue;
    if (only.length && !only.some((w) => `${dir}/${name}`.includes(w))) continue;
    const lacking = [];
    const look = (node) => {
      const sentence = spoken(node, name);
      if (sentence) {
        for (const key of sentences(sentence).map(keyOf)) {
          if (seen.has(key) || OPEN.has(key) || /^[{}\d\s.,·]*$/.test(key)) continue;
          seen.add(key); total += 1;
          const found = words[key];
          const holes = (s) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();
          if (typeof found !== 'string') lacking.push(key); else if (holes(found) !== holes(key)) lacking.push(`HOLES ${key}`);
        }
      }
      ts.forEachChild(node, look);
    };
    look(source);
    missing += lacking.length;
    if (lacking.length) console.log(only.length ? `// ${dir}/${name}\n${lacking.map((k) => `  ${JSON.stringify(k)}: '',`).join('\n')}` : `${lacking.length} ${dir}/${name}`);
  }
}
console.log(`${total} sentences, ${missing} missing.`);
process.exit(missing ? 1 : 0);
