// Builds "the browser demo": Life Is filled with the made-up household, running entirely in the visitor's browser,
// as plain files for https://lifeis.living/demo/ (any file host; no server, no rewrite rules).
//
//   node scripts/build-browser-demo.mjs        leaves the finished files in frontend/dist-demo and prints their size
//
// It is the phone app's build (frontend/src/device) started already filled (frontend/src/device/demo.jsx). The page
// keeps its address after a #, so a refresh or a shared link on an inner page needs nothing from the host.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend');
const out = path.join(frontend, 'dist-demo');

const run = (args) => {
  const done = spawnSync(process.execPath, args, { cwd: frontend, stdio: 'inherit' });
  if (done.status !== 0) process.exit(done.status ?? 1);
};
run(['scripts/ocr-assets.mjs']);
run([path.join('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.demo.config.js']);

renameSync(path.join(out, 'demo.html'), path.join(out, 'index.html'));
// Parts of the app that make no sense in a demo (installing it, push messages) are left out.
for (const name of ['sw.js', 'manifest.json', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-dark-192.png', 'icon-maskable-512.png']) rmSync(path.join(out, name), { force: true });
if (!existsSync(path.join(out, 'index.html'))) { console.error('The demo has no index.html'); process.exit(1); }

const sizeOf = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((sum, f) => sum + (f.isDirectory() ? sizeOf(path.join(dir, f.name)) : statSync(path.join(dir, f.name)).size), 0);
console.log(`The browser demo is in frontend/dist-demo: ${(sizeOf(out) / 1048576).toFixed(1)} MB`);
