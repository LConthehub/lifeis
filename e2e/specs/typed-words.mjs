// Typed words are never lost or doubled, at 412px wide: a typed place, a thing you already have typed into Fill or a box,
// and a saved thing's kind changed.
import { browserChoice } from '../browser.mjs';
import { pickKind } from '../pick-kind.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const SHOTS = process.env.TYPED_SHOTS || shots;
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const api = (method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.status === 204 ? null : r.json();
}, [method, url, body]);
const items = () => api('GET', '/api/things/items');

const setup = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  let kinds = await post('/api/things/kinds', { name: 'Bench machines', fields: [{ name: 'Voltage', type: 'number' }, { name: 'Brand', type: 'text' }] });
  const machines = kinds.find((k) => k.name === 'Bench machines');
  kinds = await post('/api/things/kinds', { name: 'Bench tools', fields: [{ name: 'Lent to', type: 'text' }, { name: 'Brand', type: 'text' }] });
  const tools = kinds.find((k) => k.name === 'Bench tools');
  let places = await post('/api/things/places', { name: 'House' });
  const house = places.find((p) => p.name === 'House').id;
  places = await post('/api/things/places', { name: 'Living room', parent_id: house });
  const living = places.find((p) => p.name === 'Living room').id;
  places = await post('/api/things/places', { name: 'Kitchen', parent_id: house });
  const kitchen = places.find((p) => p.name === 'Kitchen').id;
  const oven = await post('/api/things/items', { kind_id: tools.id, name: 'Dutch oven', place_id: kitchen });
  await post('/api/things/items', { kind_id: tools.id, name: 'Whisk', place_id: kitchen });
  await post('/api/things/items', { kind_id: tools.id, name: 'Whisk' });
  const saw = await post('/api/things/items', { kind_id: machines.id, name: 'Saw', activities: ['Sewing'], values: { [machines.fields[0].id]: 120, [machines.fields[1].id]: 'Acme' } });
  const boxes = await post('/api/things/packing/boxes', { count: 1, destination: 'Kitchen' });
  return { living, kitchen, oven: oven.id, saw: saw.id, box: boxes.boxes[0].id };
});
const noSideScroll = async (what) => check(`${what}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// 1. A typed place that already exists is used.
await page.goto(`${base}/things`); await page.waitForTimeout(1000);
await page.getByRole('button', { name: '+ Add' }).first().click(); await page.waitForTimeout(500);
let form = page.getByRole('dialog');
await pickKind(page, form, 'Furniture');
await form.getByLabel('What *').fill('Sectional couch');
await form.getByLabel('Where', { exact: true }).fill('Living room');
await shot('1-typed-living-room');
await form.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1200);
let couch = (await items()).find((i) => i.name === 'Sectional couch');
check('a typed place that exists is used', couch?.place_id === setup.living, couch?.place);
check('and the form closed', !(await page.getByRole('dialog').isVisible().catch(() => false)));

// 2. A typed place that is not there is never dropped silently.
await page.getByRole('button', { name: '+ Add' }).first().click(); await page.waitForTimeout(500);
form = page.getByRole('dialog');
await pickKind(page, form, 'Furniture');
await form.getByLabel('What *').fill('Floor lamp');
await form.getByLabel('Where', { exact: true }).fill('Attic nook');
await form.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1000);
check('an unknown place keeps the form open', await form.isVisible());
check('and says what to do', await form.getByText('is not a spot yet').first().isVisible());
check('and nothing was saved', !(await items()).some((i) => i.name === 'Floor lamp'));
await shot('2-unknown-place');
await noSideScroll('the unknown place form');
await form.getByRole('button', { name: /Add a new spot called "Attic nook"/ }).click(); await page.waitForTimeout(1000);
await form.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1200);
const lamp = (await items()).find((i) => i.name === 'Floor lamp');
check('adding the new spot, then saving, puts the thing there', lamp?.place === 'Attic nook', lamp?.place);

// 3. Fill: a name you already have is moved here, not copied.
await page.goto(`${base}/things/places/${setup.living}/fill`); await page.waitForTimeout(1200);
const before = (await items()).length;
const lines = () => page.locator('[aria-label="What happened"] li').allInnerTexts();
const typeName = async (name) => { const box = page.getByLabel('Something with no barcode'); await box.fill(name); await box.press('Enter'); await page.waitForTimeout(1200); };
await typeName('dutch OVEN');
check('typing an owned thing moves it and says so', (await lines())[0]?.includes('Moved Dutch oven here.'), (await lines())[0]);
check('the count of things is the same', (await items()).length === before);
check('it is in the living room now', (await items()).find((i) => i.name === 'Dutch oven')?.place_id === setup.living);
await typeName('Dutch oven');
check('typing it again says it is already here', (await lines())[0]?.includes('already here'), (await lines())[0]);
await typeName('Whisk');
check('two with that name: the person picks', (await lines())[0]?.includes('Which one is it?'), (await lines())[0]);
await shot('3-fill-two-whisks');
await noSideScroll('the fill page');
await page.getByRole('button', { name: 'Move the one with no place' }).click(); await page.waitForTimeout(1000);
check('picking one moves it, with no copy', (await items()).filter((i) => i.name === 'Whisk').length === 2 && (await items()).filter((i) => i.name === 'Whisk' && i.place_id === setup.living).length === 1);
await typeName('Trivet');
check('a new name is added, and the kind is said', (await lines())[0]?.includes('added as'), (await lines())[0]);
check('the kind that new things get is plain to see', await page.locator('[data-new-kind]').isVisible());
await shot('3-fill-new-kind');
await page.locator('[data-new-kind] button').click(); await page.waitForTimeout(600);
check('Change kind opens the kinds', await page.getByRole('dialog', { name: 'What kind of thing?' }).isVisible());
await page.keyboard.press('Escape'); await page.waitForTimeout(400);

// 4. Packing a box: the same.
await page.goto(`${base}/things/places/${setup.box}/fill`); await page.waitForTimeout(1200);
const count = (await items()).length;
await typeName('Saw');
check('packing an owned thing moves it into the box', (await lines())[0]?.includes('Moved Saw here.'), (await lines())[0]);
check('and the count is the same', (await items()).length === count);
await shot('4-packing-moved');

// 5. A saved thing's kind can be changed.
await page.goto(`${base}/things/${setup.saw}`); await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Change' }).first().click(); await page.waitForTimeout(600);
form = page.getByRole('dialog');
await pickKind(page, form, 'Bench tools');
check('the details the new kind lacks are said before saving', await form.locator('[data-carried]').isVisible(), await form.locator('[data-carried]').innerText().catch(() => ''));
await shot('5-change-kind');
await form.getByLabel('Lent to').fill('Sam');
await form.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1200);
const saw = await api('GET', `/api/things/items/${setup.saw}`);
check('the kind changed', saw.kind === 'Bench tools', saw.kind);
check('Brand carried over, Lent to was set', Object.values(saw.values).includes('Acme') && Object.values(saw.values).includes('Sam'), JSON.stringify(saw.values));
check('Voltage was kept as its own field', saw.own_fields.some((f) => f.name === 'Voltage' && f.value === '120'), JSON.stringify(saw.own_fields));
check('what it is for stayed', saw.activities.includes('Sewing'));
await noSideScroll('the thing page');
await shot('5-changed');

// 6. On a thing's own page, leaving the place box never moves it: the spot waits for a tap.
const where = page.getByLabel('Where', { exact: true });
const placeNow = async () => (await api('GET', `/api/things/items/${setup.oven}`)).place_id;
await page.goto(`${base}/things/${setup.oven}`); await page.waitForTimeout(1000);
await where.click(); await where.fill('Kitchen');
await page.getByRole('heading').first().click(); await page.waitForTimeout(800);
check('leaving the box does not move the thing', (await placeNow()) === setup.living);
await page.locator('[data-spot-asks]').scrollIntoViewIfNeeded(); await shot('6-use-this-spot');
await noSideScroll('the spot that waits');
await page.locator('[data-spot-asks]').getByRole('button', { name: 'Use this spot' }).click(); await page.waitForTimeout(1000);
check('Use this spot moves it', (await placeNow()) === setup.kitchen);

// 7. Another form with a place box (the pantry) does not save while the words fit no spot.
await page.goto(`${base}/pantry`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: /^\+ Add/ }).first().click(); await page.waitForTimeout(600);
form = page.getByRole('dialog');
await form.getByLabel('Name *').fill('Barley');
await form.getByLabel('Where', { exact: true }).fill('Attic shelf nine');
await form.locator('button[type=submit]').click(); await page.waitForTimeout(1000);
check('the pantry form stays open with an unknown spot, its name filled in', await form.isVisible() && (await form.getByLabel('Name *').inputValue()) === 'Barley');
check('and the box says so', /is not a spot yet/.test(await form.getByLabel('Where', { exact: true }).evaluate((el) => el.validationMessage)));
await shot('7-pantry-unknown-spot');

// 8. A window with a plain button waits for the words too, and looking through the spots lets them go.
await page.goto(`${base}/media`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Add a whole shelf' }).click(); await page.waitForTimeout(600);
const shelf = page.locator('[data-add-shelf]');
const shelfSpot = shelf.getByLabel('Where', { exact: true });
const next = shelf.getByRole('button', { name: 'Next: take a photo' });
await shelfSpot.fill('Kitchen'); await shelf.locator('p').first().click(); await page.waitForTimeout(500);
check('a spot that is there lets the shelf go on', await next.isEnabled());
await shelfSpot.click(); await shelfSpot.fill('Attic shelf nine'); await shelf.locator('p').first().click(); await page.waitForTimeout(500);
check('words that fit no spot hold it, instead of using the spot from before', await next.isDisabled());
await shot('8-shelf-unknown-spot');
await shelfSpot.click(); await shelf.getByRole('button', { name: /look through all/ }).click(); await page.waitForTimeout(400);
await shelf.getByRole('button', { name: 'Back to typing' }).click(); await page.waitForTimeout(400);
check('looking through the spots lets the words go', (await shelf.locator('[data-spot-held]').count()) === 0 && await next.isEnabled());
await browser.close();
