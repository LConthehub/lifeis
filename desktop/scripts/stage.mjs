// Gathers what the app runs into desktop/build/lifeis:
//   server/   the server's code plus its own installed packages, built for Electron's copy of Node
//   core/     the shared logic the server imports (server/src imports ../../core/src)
//   pages/    the built web pages (frontend/dist)
// Build the pages first:  cd ../frontend && npx vite build
// Run on the kind of computer the app is for: the compiled database engine only works on the system it was built on.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const repo = path.resolve(desktop, '..');
const out = path.join(desktop, 'build', 'lifeis');
const pages = path.join(repo, 'frontend', 'dist');
if (!existsSync(path.join(pages, 'index.html'))) {
  console.error('The web pages are not built. Run:  cd ../frontend && npx vite build');
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'server'), { recursive: true });
cpSync(path.join(repo, 'server', 'src'), path.join(out, 'server', 'src'), { recursive: true });
for (const f of ['package.json', 'package-lock.json']) cpSync(path.join(repo, 'server', f), path.join(out, 'server', f));
cpSync(path.join(repo, 'core', 'src'), path.join(out, 'core', 'src'), { recursive: true });
cpSync(path.join(repo, 'core', 'package.json'), path.join(out, 'core', 'package.json'));
cpSync(pages,path.join(out, 'pages'), { recursive: true });

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], path.join(out, 'server'));
// Build the database engine for Electron's version of Node (it runs the server).
const electron = JSON.parse(readFileSync(path.join(desktop, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
run('npx', ['electron-rebuild', '--version', electron, '--module-dir', path.join(out, 'server'), '--only', 'better-sqlite3-multiple-ciphers', '--force'], desktop);
console.log('Staged in', out);
