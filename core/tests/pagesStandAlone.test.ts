/**
 * The image builds the web pages from frontend/ alone, so nothing the web pages load may reach outside frontend/
 * (core/ above all). This follows every relative import, plain or loaded later, from the web pages' start
 * (frontend/src/main.jsx), phone files included when a page loads one, and fails on any that leaves frontend/.
 * Only the phone app's own start (src/device/main.jsx) may import core, and the web pages never load it.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const frontend = path.resolve(fileURLToPath(new URL('../../frontend', import.meta.url)));
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g;

function resolve(from: string, spec: string): string | null {
  const bare = path.resolve(path.dirname(from), spec);
  for (const candidate of [bare, `${bare}.js`, `${bare}.jsx`, `${bare}.ts`, path.join(bare, 'index.js'), path.join(bare, 'index.jsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Android 1.0.8 went out without the new look, because only the web pages' start loaded look.css. */
it.each(['main.jsx', 'demo.jsx'])('the phone app and the demo load every style the web pages do (device/%s)', (start) => {
  const styles = (file: string) => [...readFileSync(file, 'utf8').matchAll(/^import '([^']+\.css)';/gm)]
    .map(([, spec = '']) => path.relative(frontend, path.resolve(path.dirname(file), spec)));
  const web = styles(path.join(frontend, 'src', 'main.jsx'));
  expect(web.length).toBeGreaterThan(1);
  expect(styles(path.join(frontend, 'src', 'device', start))).toEqual(web);
});

it('the web pages load nothing from outside frontend/', () => {
  const start = path.join(frontend, 'src', 'main.jsx');
  const seen = new Map<string, string>([[start, 'src/main.jsx']]);
  const queue = [start];
  const outside: string[] = [];
  while (queue.length) {
    const file = queue.shift()!;
    if (!/\.(jsx?|tsx?)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, spec = ''] of text.matchAll(IMPORT)) {
      const target = path.resolve(path.dirname(file), spec);
      const way = `${seen.get(file)} > ${spec}`;
      if (path.relative(frontend, target).startsWith('..')) { outside.push(way); continue; }
      const found = resolve(file, spec);
      if (found && !seen.has(found)) { seen.set(found, way); queue.push(found); }
    }
  }
  expect(seen.size, 'the walk found the pages').toBeGreaterThan(50);
  expect(outside, 'web pages must not load files outside frontend/ (pass what they need in, or get it through the API)').toEqual([]);
});
