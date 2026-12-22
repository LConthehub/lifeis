// Checking out: the Checked out page, checking out a stack (typed and with the camera), due dates, who had it, a kid's
// own view, the one-tap picker on a title and the offer after scanning a barcode. At phone width (375px), with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const bad = [];
const expected = [];   // refusals this walk-through asks for
const watch = (p) => {
  p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !expected.some((e) => r.url().includes(e))) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bad.push('console error: ' + m.text()); });
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
};
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
watch(page);
// A pretend camera: a canvas this walk-through paints bars on (an EAN-13 barcode, or nothing), as the camera's picture.
await page.addInitScript(() => {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const R = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).join(''));
  const G = R.map((c) => [...c].reverse().join(''));
  const bars = (code) => `101${[...code.slice(1, 7)].map((d, i) => (FIRST[code[0]][i] === 'L' ? L : G)[d]).join('')}01010${[...code.slice(7)].map((d) => R[d]).join('')}101`;
  window.inFront = null;
  navigator.mediaDevices.getUserMedia = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const pen = canvas.getContext('2d');
    const paint = () => {
      pen.fillStyle = window.inFront ? '#ffffff' : '#2a2018';
      pen.fillRect(0, 0, 640, 360);
      if (!window.inFront) return;
      pen.fillStyle = '#000000';
      [...bars(window.inFront)].forEach((b, i) => { if (b === '1') pen.fillRect(130 + i * 4, 60, 4, 240); });
    };
    paint();
    setInterval(paint, 100);
    return canvas.captureStream(10);
  };
});
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
// Do something and wait for the server to answer it, then for the page to draw the answer.
const answered = async (address, action) => {
  await Promise.all([page.waitForResponse((r) => r.url().includes(address)), action()]);
  await page.waitForTimeout(900);
};
const flat = (t) => t.replace(/\s+/g, ' ').slice(0, 200);
const sideways = async (p = page) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const small = async (scope) => {
  const out = [];
  for (const el of await scope.locator('button, a[href], input:not([type=checkbox])').all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (box && (box.height < 43.5 || box.width < 43.5)) out.push((await el.innerText().catch(() => '')).slice(0, 30) || 'input');
  }
  return out;
};
const api = (method, path, body, p = page) => p.evaluate(async ([m, u, b]) => (await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(), [method, path, body]);
const day = (shift) => { const d = new Date(Date.now() + shift * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const signIn = async (p, name, password) => {
  await p.goto(base + '/'); await p.waitForTimeout(700);
  await p.getByRole('textbox').first().fill(name);
  await p.locator('input[type=password]').fill(password);
  await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForTimeout(1500);
};

await signIn(page, 'trial', 'trial-only-password-8021');

const made = async (title, format, barcode) => { const t = await api('POST', '/api/media', { type: 'film', title, copy: { format, barcode } }); return { id: t.id, copy: t.copies[0].id }; };
const children = await api('POST', '/api/things/upkeep/members', { name: 'Sam' });
await api('POST', '/api/things/upkeep/members', { name: 'Mia' });
const sam = children.find((c) => c.name === 'Sam').id;
const moana = await made('Moana', 'DVD', '4006381333931');
const up = await made('Up', 'Blu-ray', '5901234123457');
const cars = await made('Cars', 'DVD', '9780306406157');
await made('Paddington', 'DVD', '1111111111116');
const coco = await made('Coco', 'DVD', '4012345678901');
const out = async (id) => (await api('GET', `/api/media/${id}`)).copies[0].lent_to;

// ---- Picking a person on the title page ----
await page.goto(base + `/media/${moana.id}`); await wait(900);
const copies = page.locator('section').filter({ hasText: 'Your copies' });
await copies.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(600);
const dialog = page.getByRole('dialog');
let t = await dialog.innerText();
say('it asks who is taking it, with the household and a box for someone else: ' + flat(t), /Who is taking Moana/.test(t) && /Sam/.test(t) && /Mia/.test(t) && /Someone else/.test(t));
await dialog.getByRole('button', { name: 'Sam', exact: true }).click(); await wait(800);
t = await copies.innerText();
say('one tap on Sam checks it out: ' + flat(t), /with Sam since/.test(t) && /Back on the shelf/.test(t));
await page.goto(base + `/media/${up.id}`); await wait(800);
await copies.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(500);
await dialog.getByLabel('Someone else').fill('Aunt Joan');
await dialog.getByRole('button', { name: 'Check out', exact: true }).click(); await wait(800);
say('a typed name works too', /with Aunt Joan since/.test(await copies.innerText()));
await api('PUT', `/api/media/copies/${moana.copy}/due`, { due_on: day(-7) });

// ---- The Checked out page ----
await page.goto(base + '/media'); await wait(900);
await page.locator('[data-checked-out]').click(); await wait(900);
const view = page.locator('[data-checked-out-view]');
t = await view.innerText();
say('Checked out is its own page, by person, with format and due day: ' + flat(t), /Checked out/.test(t) && t.indexOf('Sam') > t.indexOf('Aunt Joan') && /DVD · was due/.test(t) && /Blu-ray · due/.test(t) && /Who had what before/.test(t));
const first = await view.getByRole('button', { name: 'Back on the shelf' }).first().boundingBox();
say(`the list shows right away (first item ${Math.round(first.y)}px down)`, first.y + first.height < 812 - 70);
say('no sideways scroll, and every control tall enough: ' + (await small(view)).join(','), !(await sideways()) && (await small(view)).length === 0);
await page.screenshot({ path: `${shots}/checkout-out.png`, fullPage: true });
await view.getByRole('button', { name: /Moana/ }).click(); await wait(400);
await view.getByLabel('Due date for Moana').fill(day(20));
await view.getByRole('button', { name: 'Save' }).click(); await wait(900);
say('an item’s date can be changed there', !/was due/.test(await view.innerText()));
await view.getByRole('button', { name: 'Change' }).click(); await wait(300);
await view.getByLabel('Days until due').fill('21');
await view.getByRole('button', { name: 'Save' }).click(); await wait(700);
say('the household’s number of days can be changed', /Due after 21 days/.test(await view.innerText()));
await answered('/api/media/out', () => view.getByRole('region', { name: 'Aunt Joan' }).getByRole('button', { name: 'Back on the shelf' }).click());
say('one tap puts one back on the shelf', !/Aunt Joan/.test(await view.innerText()) && (await out(up.id)) === null);

// ---- Checking out a stack, typed ----
await view.getByRole('link', { name: 'Check out a stack' }).click(); await wait(1200);
const stack = page.locator('[data-stack]');
t = await stack.innerText();
say('it asks who first, and shows no camera yet: ' + flat(t), /Pick who/.test(t) && /Someone else/.test(t) && (await stack.locator('video').count()) === 0);
await stack.getByRole('button', { name: 'Sam', exact: true }).click(); await wait(1500);
const type = async (code) => { await stack.getByLabel('Or type the number under the bars').fill(code); await answered('/api/media/scan', () => stack.getByRole('button', { name: 'Find' }).click()); };
await type('5901234123457');
await type('1111111111116');
await type('4006381333931');
const just = stack.getByRole('region', { name: 'Just scanned' });
t = await just.innerText();
say('on the shelf is checked out, out comes back: ' + flat(t), /Out to Sam · due/.test(t) && /Moana\s+Back on the shelf/.test(t) && (await out(up.id)) === 'Sam' && (await out(moana.id)) === null);
say('no sideways scroll, and every control tall enough: ' + (await small(stack)).join(','), !(await sideways()) && (await small(stack)).length === 0);
await page.screenshot({ path: `${shots}/checkout-stack.png`, fullPage: true });
await answered('/undo', () => just.getByRole('button', { name: 'Undo Moana' }).click());
say('Undo hands a returned one back', (await out(moana.id)) === 'Sam' && !/Moana/.test(await just.innerText()));
await just.getByRole('button', { name: 'Change date for Up' }).click(); await wait(400);
await just.getByLabel('Due date for Up').fill(day(40));
await answered('/due', () => just.getByRole('button', { name: 'Save' }).click());
say('Change date works while scanning', (await api('GET', `/api/media/${up.id}`)).copies[0].due_on === day(40));
await stack.getByRole('button', { name: 'Someone else' }).click();
await stack.getByLabel('Their name').fill('Aunt Joan');
await stack.getByRole('button', { name: 'Use name' }).click(); await wait(500);
await type('9780306406157');
say('another name switches who is taking them', /For Aunt Joan/.test(await stack.innerText()) && (await out(cars.id)) === 'Aunt Joan');
await type('999999999994');
say('a barcode nobody has is said so', /Nothing in your collection has the barcode/.test(await stack.innerText()));

// ---- The camera reads one barcode over and over ----
await stack.getByRole('button', { name: 'Sam', exact: true }).click(); await wait(400);
const front = (code) => page.evaluate((c) => { window.inFront = c; }, code);
await answered('/api/media/scan', () => front('4012345678901'));
await wait(6000);
say('held in front of the camera, it is checked out once and stays out', (await out(coco.id)) === 'Sam' && /Coco/.test(await just.innerText()));
await front(null); await wait(4000);
await front('4012345678901'); await wait(3000);
say('shown again, it does not flip back', (await out(coco.id)) === 'Sam' && /Already scanned/.test(await stack.innerText()));
await front(null); await wait(500);
await answered('/undo', () => just.getByRole('button', { name: 'Undo Coco' }).click());
say('Undo takes it back', (await out(coco.id)) === null);
await wait(3500);
await answered('/api/media/scan', () => front('4012345678901'));
say('and then it can be scanned again', (await out(coco.id)) === 'Sam');
await front(null);
await stack.getByRole('button', { name: 'Done' }).click(); await wait(900);
say('Done goes back to Checked out', /\/media\/out$/.test(page.url()));

// ---- Who had it ----
await page.goto(base + `/media/${up.id}`); await wait(800);
await page.getByRole('link', { name: 'Who had it' }).click(); await wait(900);
const had = page.locator('[data-had-it]');
t = await had.innerText();
say('a title shows where it is now and who had it: ' + flat(t), /Right now/.test(t) && /With Sam/.test(t) && /Who had it/.test(t) && /Aunt Joan/.test(t) && / to /.test(t) && /Kids see only their own turns\./.test(t));
say('no sideways scroll, and every control tall enough: ' + (await small(had)).join(','), !(await sideways()) && (await small(had)).length === 0);
await page.screenshot({ path: `${shots}/checkout-had-it.png`, fullPage: true });
await page.goto(base + '/media/out/before'); await wait(900);
t = await page.locator('[data-before]').innerText();
say('Who had what before is grouped by person: ' + flat(t), /Aunt Joan/.test(t) && /Up/.test(t) && !(await sideways()) && (await small(page.locator('[data-before]'))).length === 0);

// ---- A kid ----
await api('POST', '/api/household/signins', { kind: 'kid', username: 'samkid', password: 'trial-only-password-8021', child: sam });
await api('POST', `/api/media/copies/${moana.copy}/check-in`);
await api('POST', `/api/media/copies/${up.copy}/check-in`);
await api('POST', `/api/media/copies/${up.copy}/check-out`, { to: 'Mia' });
const kidContext = await browser.newContext({ viewport: { width: 375, height: 812 } });
const kid = await kidContext.newPage();
watch(kid);
await signIn(kid, 'samkid', 'trial-only-password-8021');
await kid.goto(base + '/media/out'); await kid.waitForTimeout(900);
t = await kid.locator('[data-checked-out-view]').innerText();
say('a kid sees what is out, can put back only their own, and sets no days: ' + flat(t),
  /Mia/.test(t) && (await kid.getByRole('button', { name: 'Back on the shelf' }).count()) === 2 && (await kid.getByRole('region', { name: 'Sam' }).getByRole('button', { name: 'Back on the shelf' }).count()) === 2 &&!/Due after/.test(t));
await kid.goto(base + '/media/out/stack'); await kid.waitForTimeout(900);
t = await kid.locator('[data-stack]').innerText();
say('a kid scans for themselves, with nobody to pick', /For you/.test(t) && !/Someone else/.test(t));
expected.push('/api/media/scan');
await kid.getByLabel('Or type the number under the bars').fill('5901234123457');
await kid.getByRole('button', { name: 'Find' }).click(); await kid.waitForTimeout(900);
say('and cannot bring back someone else’s', /Up is with Mia\./.test(await kid.locator('[data-stack]').innerText()) && (await out(up.id)) === 'Mia');
await kid.goto(base + '/media/out/before'); await kid.waitForTimeout(900);
t = await kid.locator('[data-before]').innerText();
say('a kid sees only their own turns: ' + flat(t), /Sam/.test(t) && !/Aunt Joan/.test(t) && /Kids see only their own turns\./.test(t));
await kidContext.close();

// ---- Scanning a copy's barcode from the Collection ----
await page.goto(base + '/media'); await wait(800);
await page.getByRole('button', { name: 'Scan a barcode' }).click(); await wait(600);
const scan = page.getByRole('dialog');
await scan.getByLabel('Or type the number under the bars').fill('9780306406157');
await answered('/api/media/barcode', () => scan.getByRole('button', { name: 'Find' }).click());
t = await scan.innerText();
say('a scan of a copy that is out offers to put it back: ' + flat(t), /Cars/.test(t) && /With Aunt Joan/.test(t) && await scan.getByRole('button', { name: 'Back on the shelf' }).isVisible());
await scan.getByRole('button', { name: 'Back on the shelf' }).click(); await wait(800);
await scan.getByRole('button', { name: 'Check out to…' }).click(); await wait(600);
await scan.getByRole('button', { name: 'Mia', exact: true }).click(); await wait(900);
say('and Check out to Mia works from the scan', /With Mia/.test(await scan.innerText()));
await page.keyboard.press('Escape'); await wait(300);

// ---- In the dark ----
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(base + '/media/out'); await wait(900);
await page.screenshot({ path: `${shots}/checkout-out-dark.png`, fullPage: true });
await page.goto(base + '/media/out/stack'); await wait(900);
await page.locator('[data-stack]').getByRole('button', { name: 'Sam', exact: true }).click(); await wait(1200);
await page.screenshot({ path: `${shots}/checkout-stack-dark.png`, fullPage: true });
say('still no sideways scroll in the dark', !(await sideways()));

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
