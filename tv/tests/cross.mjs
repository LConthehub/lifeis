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
const { lock, unlock, parseTvQr, pairBody, readPairAnswer } = await import('../../frontend/src/tvLock.js');

const code = 'ABCD2345';
const port = 18765;
const java = spawn('java', ['-cp', out, 'living.lifeis.tv.HubTest', code, String(port), '40000'], { stdio: ['ignore', 'pipe', 'inherit'] });
let got = '';
java.stdout.on('data', (d) => { got += d; });
const ready = () => new Promise((r) => { const t = setInterval(() => { if (got.includes('READY')) { clearInterval(t); r(); } }, 50); });
await ready();

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed += 1; };
const url = (p) => `http://127.0.0.1:${port}${p}`;
const post = (p, body) => fetch(url(p), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });

const hello = await (await fetch(url('/hello'))).json();
check('hello says lifeis-tv, its name, that it is pairing', hello.app === 'lifeis-tv' && hello.name === 'Test TV' && hello.pairing === true && hello.paired === false);

const copy = { today: '2046-03-05', lines: [{ kind: 'event', day: '2046-03-05', time: '18:30', title: 'Soccer', detail: null }], groceries: [{ label: 'Milk', amount: '' }] };
check('an update before pairing is refused (403)', (await post('/update', await lock(Buffer.alloc(32, 1).toString('base64'), copy, 1))).status === 403);

// Wrong codes first (4 of the 5 tries), then the right one.
for (let i = 0; i < 4; i += 1) check(`wrong pairing code ${i + 1} is refused (403)`, (await post('/pair', await pairBody('ZZZZ2222'))).status === 403);
const paired = await post('/pair', await pairBody(code));
check('the right code pairs (200)', paired.status === 200);
const key = await readPairAnswer(code, await paired.json());
check('the long key is 32 bytes', Buffer.from(key, 'base64').length === 32);
const hello2 = await (await fetch(url('/hello'))).json();
check('hello now says paired', hello2.paired === true);

const good = await post('/update', await lock(key, copy, 1000));
check('an update with the long key is taken (200)', good.status === 200);
check('the TV read the same words', got.includes('"title":"Soccer"') && got.includes('"seq":1000'));
check('the same copy again is turned away (409)', (await post('/update', await lock(key, copy, 1000))).status === 409);
check('an older copy is turned away (409)', (await post('/update', await lock(key, copy, 900))).status === 409);
check('a newer copy is taken (200)', (await post('/update', await lock(key, copy, 2000))).status === 200);
check('the pairing code does not open updates (403)', (await post('/update', await lock(Buffer.from(code.padEnd(32, '0')).toString('base64'), copy, 3000))).status === 403);
check('rubbish is refused (400)', (await post('/update', { iv: 'AAAA', ct: 'AAAA' })).status === 400);
check('buttons: the phone gets what was pressed', JSON.stringify(await unlock(key, await (await post('/buttons', await lock(key, { poll: 1 }, 5000))).json())) === '["next","ok"]');
check('buttons: no key, no answer (403)', (await post('/buttons', await lock(Buffer.alloc(32, 7).toString('base64'), { poll: 1 }, 6000))).status === 403);
const second = await post('/pair', await pairBody(code));
check('a second phone gets the same long key', second.status === 200 && (await readPairAnswer(code, await second.json())) === key);

// The fifth wrong try closes pairing: even the right code is then refused.
check('a wrong code (try 5) is refused', (await post('/pair', await pairBody('ZZZZ2222'))).status === 403);
check('after 5 wrong tries the right code is refused too (403)', (await post('/pair', await pairBody(code))).status === 403);
check('hello says pairing is closed', (await (await fetch(url('/hello'))).json()).pairing === false);

const options = await fetch(url('/update'), { method: 'OPTIONS' });
check('a browser check (OPTIONS) is answered with CORS', options.status === 204 && options.headers.get('access-control-allow-origin') === '*');
check('another address shows nothing (404)', (await fetch(url('/state'))).status === 404);
check('the TV picture is read', JSON.stringify(parseTvQr('lifeis-tv:192.168.0.244/QEND2BN6')) === JSON.stringify({ address: '192.168.0.244', code: 'QEND2BN6' }));
check('another picture is not taken', parseTvQr('https://example.com') === null && parseTvQr('lifeis-tv:8.8.8.8/short') === null);
java.kill();

// A code that has run out: no tries at all.
const java2 = spawn('java', ['-cp', out, 'living.lifeis.tv.HubTest', code, String(port + 1), '8000', 'expired'], { stdio: ['ignore', 'pipe', 'inherit'] });
let got2 = ''; java2.stdout.on('data', (d) => { got2 += d; });
await new Promise((r) => { const t = setInterval(() => { if (got2.includes('READY')) { clearInterval(t); r(); } }, 50); });
const late = await fetch(`http://127.0.0.1:${port + 1}/pair`, { method: 'POST', body: JSON.stringify(await pairBody(code)) });
check('a code that has run out pairs nobody (403)', late.status === 403);
java2.kill();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
