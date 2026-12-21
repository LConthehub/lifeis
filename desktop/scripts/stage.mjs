// Gathers what the app runs into desktop/build/lifeis:
//   server/   the server's code plus its own installed packages, with a database engine Electron can load
//   core/     the shared logic the server imports (server/src imports ../../core/src)
//   pages/    the built web pages (frontend/dist)
// Build the pages first:  cd ../frontend && npm run build
// Run on the kind of computer the app is for: only that system's ready-built database engine is kept.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const repo = path.resolve(desktop, '..');
const out = path.join(desktop, 'build', 'lifeis');
const pages = path.join(repo, 'frontend', 'dist');
if (!existsSync(path.join(pages, 'index.html'))) {
  console.error('The web pages are not built. Run:  cd ../frontend && npm run build');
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
// The database engine: the Docker server uses 12.x, which has to be compiled for each Electron version and does not
// compile for Electron 45. Version 13 works with any Electron from 35 on and comes ready-built, so the app uses that.
// It opens the same files: database.ts fixes the format (SQLCipher, legacy 4), and a 12.x database was opened,
// written and read back by 13.2.0 inside Electron 45 on Dec 19, 2026.
const ENGINE = 'better-sqlite3-multiple-ciphers@13.2.0';
run('npm', ['install', ENGINE, '--omit=dev', '--save-exact', '--no-audit', '--no-fund'], path.join(out, 'server'));
// Keep only this computer's ready-built engine; the package carries one for every system.
const prebuilds = path.join(out, 'server', 'node_modules', 'better-sqlite3-multiple-ciphers', 'prebuilds');
const mine = `${process.platform}-${process.arch}.node`;
if (!existsSync(path.join(prebuilds, mine))) { console.error('No ready-built database engine for', mine); process.exit(1); }
for (const file of readdirSync(prebuilds)) if (file !== mine) rmSync(path.join(prebuilds, file), { force: true });
console.log('Staged in', out);
