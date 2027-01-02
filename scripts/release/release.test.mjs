// Checks the release programs against pretend stores. Run: node --test scripts/release/release.test.mjs
// Nothing here reaches the internet.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { applePass } from './apple.mjs';
import { changelogPart, noteProblems, parseNotes, wordsFor } from './notes.mjs';
import { checkLive, checkShip, choices, numbersIn, releaseWords, setup } from './run.mjs';
import { higher, start } from './start.mjs';
import { COMMIT, fakeStores, KEY } from './fake-stores.mjs';

const REPO = join(import.meta.dirname, '..', '..');
const NOTES = '# Life Is 1.0.13\n<!-- ## Not a part -->\n## App Store\n\nNew: things.\n\n## App Store, Spanish\n\nNuevo: cosas.\n\n## Google Play\n\nNew things.\n';

function folder({ notes = NOTES, choice = { dockerMatchesPhones: false, afterApproval: 'hold' } } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'release-'));
  mkdirSync(join(root, 'docs/releases'), { recursive: true });
  writeFileSync(join(root, 'docs/releases/1.0.13.md'), notes);
  writeFileSync(join(root, 'release.json'), JSON.stringify(choice));
  return root;
}
const job = (env = {}, more) => setup({
  VERSION: '1.0.13', IPHONE: 'true', ANDROID: 'true', DOCKER: 'true', ASC_KEY_ID: 'K', ASC_ISSUER_ID: 'I', ASC_KEY_P8: KEY,
  GOOGLE_ACCESS_TOKEN: 'g', GITHUB_TOKEN: 'h', GITHUB_REPOSITORY: 'LConthehub/lifeis', ...env,
}, folder(more));
const quiet = () => {};
const words = (l) => (l.startsWith('es') ? 'Nuevo' : 'New');
const iphone = (j, release = 'MANUAL') => j.apple().submit({ version: '1.0.13', number: '12', release, words, say: quiet });
const android = (j) => j.google().submit({ code: '14', name: '1.0.13 (14)', words, say: quiet });
// Google's edits are private copies, so opening one, checking it and throwing it away changes nothing.
const changes = (world) => world.sent.filter((s) => !/^(POST \/edits|PUT \/edits\/e1\/.*|POST \/edits\/e1:validate|DELETE \/edits\/e1)$/.test(s));

test('Apple pass: signed with the key, and short-lived', () => {
  const [head, body, mark] = applePass({ keyId: 'K', issuerId: 'I', key: KEY }, 1_800_000_000_000).split('.');
  const says = JSON.parse(Buffer.from(body, 'base64url'));
  assert.deepEqual(says, { iss: 'I', iat: 1_800_000_000, exp: 1_800_000_900, aud: 'appstoreconnect-v1' });
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: createPublicKey(KEY), dsaEncoding: 'ieee-p1363' }, Buffer.from(mark, 'base64url')));
});

test('check before a send: finds the build and its code, and changes nothing', async () => {
  const world = fakeStores();
  const { wrong, out } = await checkShip(job(), quiet);
  assert.deepEqual(wrong, []);
  assert.deepEqual(out, { commit: COMMIT, build: '12', code: '14', server: '0.5.0', android: 'true' });
  assert.deepEqual(changes(world), []);
  assert.equal(world.edit, null, 'the private copy at Google was thrown away');
});

test('check before a send: lists everything in the way at once', async () => {
  fakeStores({
    builds: [{ id: 'b-12', number: '12', version: '1.0.13', processingState: 'VALID', expired: true, usesNonExemptEncryption: null }],
    main: 'diverged', tests: 'failure', gate: null, tracks: { production: [{ versionCodes: ['13'], status: 'completed' }] },
  });
  const { wrong } = await checkShip(job({}, { notes: '## App Store\n\nDRAFT\n' }), quiet);
  for (const part of ['not on main', 'ended with "failure"', 'expired', 'encryption', 'still says TODO or DRAFT', 'Google Play"', 'not set to ask you', 'on a test track']) {
    assert.ok(wrong.some((w) => w.includes(part)), `${part}\n${wrong.join('\n')}`);
  }
});

test('check before a send: a draft stops only the store it is for', async () => {
  fakeStores();
  const notes = NOTES.replace('New things.', 'DRAFT: not read yet.\n\nNew things.');
  const words = (wrong) => wrong.filter((w) => w.includes('DRAFT'));
  assert.deepEqual(words((await checkShip(job({ ANDROID: 'false' }, { notes }), quiet)).wrong), []);
  assert.equal(words((await checkShip(job({ IPHONE: 'false' }, { notes }), quiet)).wrong).length, 1);
  assert.equal(words((await checkShip(job({}, { notes }), quiet)).wrong).length, 1);
});

test('check before a send: refuses other code, and an unknown build', async () => {
  fakeStores({ files: { phone: '1.0.14', code: 15, server: '0.5.0' } });
  assert.match((await checkShip(job({ ANDROID: 'false' }), quiet)).wrong[0], /says 1\.0\.14, not 1\.0\.13/);
  fakeStores();
  await assert.rejects(checkShip(job({ BUILD: '99' }), quiet), /no iPhone build 99/);
});

test('Docker number: has to match only when the owner chose that', async () => {
  const same = { choice: { dockerMatchesPhones: true, afterApproval: 'hold' } };
  fakeStores();
  assert.match((await checkShip(job({}, same), quiet)).wrong[0], /matches the phones/);
  fakeStores({ files: { phone: '1.0.13', code: 14, server: '1.0.13' } });
  assert.deepEqual((await checkShip(job({}, same), quiet)).wrong, []);
});

test('Android without the Google connection: said to be by hand, and does not stop the iPhone', async () => {
  fakeStores();
  const said = [];
  const { wrong, out } = await checkShip(job({ GOOGLE_ACCESS_TOKEN: '' }), (l) => said.push(l));
  assert.deepEqual(wrong, []);
  assert.equal(out.android, 'false');
  assert.ok(said.some((l) => l.includes('by hand')));
});

test('send to Apple: the tested build, held, with What\'s New in each language', async () => {
  const world = fakeStores();
  await iphone(job());
  const mine = world.versions.find((v) => v.version === '1.0.13');
  assert.deepEqual([mine.build, mine.state, world.releaseTypes['1.0.13']], ['b-12', 'WAITING_FOR_REVIEW', 'MANUAL']);
  assert.deepEqual(world.whatsNew, { 'en-US': 'New', 'es-MX': 'Nuevo' });
  const before = world.sent.length;
  await iphone(job());
  assert.equal(world.sent.length, before, 'a second run sends nothing');
});

test('send to Apple: goes out by itself when the owner chose that', async () => {
  const world = fakeStores();
  await iphone(job(), 'AFTER_APPROVAL');
  assert.equal(world.releaseTypes['1.0.13'], 'AFTER_APPROVAL');
});

test('send to Apple: picks up where a broken run stopped, wherever it broke', async () => {
  for (const step of ['PATCH /v1/appStoreVersionLocalizations', 'POST /v1/reviewSubmissions', 'POST /v1/reviewSubmissionItems', 'PATCH /v1/reviewSubmissions/']) {
    const world = fakeStores({ fail: (method, url) => (`${method} ${url.pathname}`.startsWith(step) ? 500 : 0) });
    await assert.rejects(iphone(job()), /Apple said no/, step);
    await iphone(job());
    assert.equal(world.versions.filter((v) => v.version === '1.0.13').length, 1);
    assert.deepEqual(world.submissions.map((s) => [s.state, s.items]), [['WAITING_FOR_REVIEW', ['v-new']]], step);
  }
});

test('send to Apple: keeps out of the way of anything already open there', async () => {
  const open = (state) => ({ versions: [{ id: 'v-x', version: '1.0.12', state, build: 'b-11' }] });
  for (const state of ['PREPARE_FOR_SUBMISSION', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE']) {
    const world = fakeStores(open(state));
    await assert.rejects(iphone(job()), /still open/, state);
    assert.deepEqual(world.sent, []);
  }
  const mixed = fakeStores({ submissions: [{ id: 's-9', state: 'READY_FOR_REVIEW', items: [null] }] });
  await assert.rejects(iphone(job()), /something else in it/);
  assert.deepEqual(mixed.sent, []);
  fakeStores({ versions: [{ id: 'v-y', version: '1.0.13', state: 'IN_REVIEW', build: 'b-11' }] });
  await assert.rejects(iphone(job()), /already sent with build 11/);
});

test('send to Google: the bundle from the test track, once', async () => {
  const world = fakeStores();
  await android(job());
  assert.deepEqual(world.tracks.production, [{ name: '1.0.13 (14)', versionCodes: ['14'], status: 'completed', releaseNotes: [{ language: 'en-US', text: 'New' }] }]);
  const before = changes(world).length;
  await android(job());
  assert.equal(changes(world).length, before);
});

test('send to Google: never cancels a review that is going on', async () => {
  const world = fakeStores({ playInReview: true });
  await assert.rejects(android(job()), /changes in review/);
  assert.equal(world.tracks.production[0].versionCodes[0], '13');
});

test('upload to the internal test: gives it to testers and leaves production alone', async () => {
  const world = fakeStores({ tracks: { internal: [], production: [{ versionCodes: ['13'], status: 'completed' }] } });
  await job().google().uploadForTesting({ bundle: Buffer.from('x'), code: '14', name: 'n', text: 't', say: quiet });
  assert.equal(world.tracks.internal[0].versionCodes[0], '14');
  assert.equal(world.tracks.production[0].versionCodes[0], '13');
});

const approved = (apple, play, more) => fakeStores({
  versions: [{ id: 'v-n', version: '1.0.13', state: apple, build: 'b-12' }], play: { 14: play }, ...more,
});
const HELD = 'RELEASE_LIFECYCLE_STATE_APPROVED_NOT_PUBLISHED';

test('go live: ready only when every checked part is approved', async () => {
  approved('PENDING_DEVELOPER_RELEASE', HELD);
  const { wrong, out } = await checkLive(job(), quiet);
  assert.deepEqual(wrong, []);
  assert.deepEqual(out, { commit: COMMIT, code: '14', server: '0.5.0', image: 'true' });

  approved('IN_REVIEW', HELD);
  assert.deepEqual((await checkLive(job(), quiet)).wrong, ['iPhone is being reviewed by Apple.']);
  approved('PENDING_DEVELOPER_RELEASE', 'RELEASE_LIFECYCLE_STATE_IN_REVIEW');
  assert.deepEqual((await checkLive(job(), quiet)).wrong, ['Android is being reviewed by Google.']);
  assert.deepEqual((await checkLive(job({ ANDROID: 'false' }), quiet)).wrong, []);
  assert.match((await checkLive(job({ GOOGLE_ACCESS_TOKEN: '' }), quiet)).wrong[0], /can't see Android/);
});

test('go live: a Docker version is made once, and never from other code', async () => {
  approved('READY_FOR_DISTRIBUTION', HELD, { tags: { 'v0.5.0': COMMIT } });
  assert.equal((await checkLive(job(), quiet)).out.image, 'false');
  approved('PENDING_DEVELOPER_RELEASE', HELD, { tags: { 'v0.5.0': 'e'.repeat(40) } });
  assert.match((await checkLive(job(), quiet)).wrong[0], /already out with different code/);
});

test('go live: the iPhone version is released once, and only when it is held', async () => {
  const world = approved('PENDING_DEVELOPER_RELEASE', HELD);
  await job().apple().release('1.0.13');
  await job().apple().release('1.0.13');
  assert.deepEqual(world.sent, ['POST /v1/appStoreVersionReleaseRequests']);
  approved('WAITING_FOR_REVIEW', HELD);
  await assert.rejects(job().apple().release('1.0.13'), /can't go out/);
});

test('what is typed: only plain numbers get through', () => {
  for (const VERSION of ['', '1.0', '1.0.13; ls', 'v1.0.13', '../1.0.13']) assert.throws(() => job({ VERSION }), /three numbers/);
  assert.throws(() => job({ BUILD: '12&x' }), /whole number/);
  assert.throws(() => choices('{"dockerMatchesPhones":"no","afterApproval":"hold"}'), /true or false/);
  assert.throws(() => choices('{"dockerMatchesPhones":true,"afterApproval":"auto"}'), /by itself/);
});

test('store words: parts, languages, lengths and the GitHub release', () => {
  const parts = parseNotes(`${NOTES}\n## GitHub release\n\nHello\n\n## Life Is\n\n- one\n`);
  assert.equal(wordsFor(parts, 'App Store', 'es-ES'), 'Nuevo: cosas.');
  assert.equal(wordsFor(parts, 'Google Play', 'es-419'), 'New things.', 'English when there is no Spanish');
  assert.equal(parts['GitHub release'], 'Hello\n\n## Life Is\n\n- one');
  assert.match(noteProblems({ 'App Store': 'x', 'Google Play': 'x'.repeat(501) }, 'f')[0], /501 characters. The most is 500/);
  const changelog = '# C\n\n## [Unreleased]\n\n## [0.5.0] - 2027-01-01\n\n- a\n\n## [0.4.0]\n\n- b\n';
  assert.equal(changelogPart(changelog, '0.5.0'), '- a');
  assert.match(releaseWords({ notes: parseNotes(NOTES), changelog, version: '1.0.13', server: '0.5.0' }), /1\.0\.13\. .*0\.5\.0\.\n\n- a$/s);
});

test('every version file in this repository can be read and fits the stores', () => {
  choices(readFileSync(join(REPO, 'release.json'), 'utf8'));
  for (const file of readdirSync(join(REPO, 'docs/releases')).filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f))) {
    const text = readFileSync(join(REPO, 'docs/releases', file), 'utf8');
    if (!/^DRAFT/m.test(text)) assert.deepEqual(noteProblems(parseNotes(text), file), []);
  }
});

test('starting a version: every number moves together, in a copy of the real files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'start-'));
  const files = ['frontend/android/app/build.gradle', 'custom_components/lifeis/manifest.json', 'CHANGELOG.md', 'release.json', 'server/src/connectorRoutes.ts',
    ...['core', 'server', 'frontend'].flatMap((p) => [`${p}/package.json`, `${p}/package-lock.json`])];
  for (const file of files) { mkdirSync(dirname(join(root, file)), { recursive: true }); cpSync(join(REPO, file), join(root, file)); }
  const read = (file) => readFileSync(join(root, file), 'utf8');
  const log = read('CHANGELOG.md').replace(/^## \[Unreleased\]\n/m, '## [Unreleased]\n\n- **A new thing** you can\n  see. More about it.\n');
  writeFileSync(join(root, 'CHANGELOG.md'), log);
  const before = await numbersIn(read);
  await assert.rejects(start(before.phone, '9.0.0', { root }), /not a step up/);
  await start('9.1.0', '9.0.0', { root, today: '2027-01-02' });
  assert.deepEqual(await numbersIn(read), { phone: '9.1.0', code: String(Number(before.code) + 1), server: '9.0.0' });
  for (const p of ['core', 'server', 'frontend']) {
    const lock = JSON.parse(read(`${p}/package-lock.json`));
    assert.deepEqual([lock.version, lock.packages[''].version], ['9.0.0', '9.0.0']);
  }
  assert.equal(JSON.parse(read('custom_components/lifeis/manifest.json')).version, '9.0.0');
  assert.match(read('server/src/connectorRoutes.ts'), /^const VERSION = '9\.0\.0';$/m);
  assert.match(read('CHANGELOG.md'), /## \[Unreleased\]\n\n## \[9\.0\.0\] - 2027-01-02\n/);
  const notes = parseNotes(read('docs/releases/9.1.0.md'));
  assert.match(notes['App Store'], /^DRAFT.*\n- A new thing you can see\.$/m);
  assert.ok(noteProblems(notes, 'f').length, 'a draft can not be sent');
  assert.ok(higher('1.0.10', '1.0.9') && !higher('1.0.9', '1.0.9'));
});
