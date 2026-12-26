// Checks the phone's locking (frontend/src/tvScreen.js) against the TV's opening (tv/app/.../Lock.java, Hub.java).
// Usage: node tests/cross.mjs   (needs a JDK; builds into a temp folder)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '../app/src/main/java/living/lifeis/tv');
const out = mkdtempSync(path.join(tmpdir(), 'tvtest-'));
execFileSync('javac', ['-d', out, `${src}/Lock.java`, `${src}/Hub.java`, path.join(here, 'HubTest.java')], { stdio: 'inherit' });

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { dispatchEvent() {}, addEventListener() {}, location: { href: 'http://localhost/' } };
globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
globalThis.Event = class {};
const { lock } = await import('../../frontend/src/tvLock.js');

const code = 'ABCD2345';
const port = 18765;
const java = spawn('java', ['-cp', out, 'living.lifeis.tv.HubTest', code, String(port), '15000'], { stdio: ['ignore', 'pipe', 'inherit'] });
let got = '';
java.stdout.on('data', (d) => { got += d; });
const ready = () => new Promise((r) => { const t = setInterval(() => { if (got.includes('READY')) { clearInterval(t); r(); } }, 50); });
await ready();

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed += 1; };
const post = (body) => fetch(`http://127.0.0.1:${port}/update`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });

const hello = await (await fetch(`http://127.0.0.1:${port}/hello`)).json();
check('hello says lifeis-tv', hello.app === 'lifeis-tv');

const copy = { today: '2046-03-05', lines: [{ kind: 'event', day: '2046-03-05', time: '18:30', title: 'Soccer', detail: null }], groceries: [{ label: 'Milk', amount: '' }] };
const good = await post(await lock(code, copy, 1000));
check('right code is taken (200)', good.status === 200);
check('the TV read the same words', got.includes('"title":"Soccer"') && got.includes('"seq":1000'));
check('the same copy again is turned away (409)', (await post(await lock(code, copy, 1000))).status === 409);
check('an older copy is turned away (409)', (await post(await lock(code, copy, 900))).status === 409);
check('a newer copy is taken (200)', (await post(await lock(code, copy, 2000))).status === 200);
check('the wrong code is refused (403)', (await post(await lock('ZZZZ2222', copy, 3000))).status === 403);
check('rubbish is refused (400)', (await post({ iv: 'AAAA', ct: 'AAAA' })).status === 400);
const options = await fetch(`http://127.0.0.1:${port}/update`, { method: 'OPTIONS' });
check('a browser check (OPTIONS) is answered with CORS', options.status === 204 && options.headers.get('access-control-allow-origin') === '*');
check('another address shows nothing (404)', (await fetch(`http://127.0.0.1:${port}/state`)).status === 404);
java.kill();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
