// Starts each simulator, opens the app on its pages, takes the pictures and measures the pages. See README.md.
//   node e2e/iphone-pictures/shoot.mjs <duo|messages-iphone|messages-ipad|iphone|iphone-middle|ipad|watch>
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const which = process.argv[2];
const top = path.join(here, '..', '..');
const products = path.join(top, 'frontend/ios/App/build/Build/Products');
const app = path.join(products, 'Debug-iphonesimulator/App.app');
const watchApp = path.join(products, 'Debug-watchsimulator/WatchApp.app');
const out = path.join(top, 'iphone-pictures', process.argv[3] ? `${which}-${process.argv[3]}` : which);
const APP = 'living.lifeis.app'; const WATCH = 'living.lifeis.app.watchkitapp';
const box = '/tmp/lifeis-pictures';
mkdirSync(out, { recursive: true });
const notes = { devices: {} };
const say = (...words) => { const line = [new Date().toISOString().slice(11, 19), ...words].join(' '); console.log(line); appendFileSync(path.join(out, 'log.txt'), `${line}\n`); };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (cmd, args, options = {}) => {
  const done = spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024, ...options });
  return { ok: done.status === 0, text: `${done.stdout ?? ''}${done.stderr ?? ''}`.trim() };
};
const sim = (...args) => run('xcrun', ['simctl', ...args], args[0] === 'io' ? { timeout: 45_000 } : {});
const must = (...args) => { const done = sim(...args); if (!done.ok) throw new Error(`simctl ${args.join(' ')}: ${done.text}`); return done.text; };

const types = JSON.parse(execFileSync('xcrun', ['simctl', 'list', '-j', 'devicetypes'], { encoding: 'utf8' })).devicetypes;
const runtimes = JSON.parse(execFileSync('xcrun', ['simctl', 'list', '-j', 'runtimes'], { encoding: 'utf8' })).runtimes.filter((r) => r.isAvailable);

/** A new, empty simulator: the first of these names that a runtime on this Mac can run. `before` picks the runtime by version. */
function makeDevice(names, platform, before = null) {
  for (const name of names) {
    const type = types.find((t) => t.name === name);
    if (!type) continue;
    const able = runtimes.filter((r) => r.platform === platform && r.supportedDeviceTypes.some((d) => d.identifier === type.identifier));
    const runtime = (before && able.find((r) => r.version === before)) || able[0];
    if (!runtime) continue;
    const udid = must('create', `Pictures ${name}`, type.identifier, runtime.identifier);
    say(name, runtime.name, udid);
    return { udid, name, runtime: runtime.name };
  }
  throw new Error(`No simulator for ${names.join(', ')}`);
}

function boot(device) {
  const done = run('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], { timeout: 480_000 });
  if (!done.ok) throw new Error(`boot: ${done.text.slice(-400)}`);
  say('booted', device.name);
}
/** A simulator that has just started keeps a small Mac busy for minutes, and an app opened then can hang. Waits for that to pass, 4 minutes at most. */
async function calm(most = 240) {
  const until = Date.now() + most * 1000;
  while (Date.now() < until && os.loadavg()[0] > os.cpus().length * 1.5) await sleep(5000);
  say('load', os.loadavg().map((n) => n.toFixed(1)).join(' '), 'on', os.cpus().length, 'cores,', Math.round(os.freemem() / 1048576), 'MB free');
}

const launch = (udid, id, more = {}) => {
  const env = { ...process.env, SIMCTL_CHILD_LIFEIS_PICTURES: box };
  for (const [key, value] of Object.entries(more)) env[`SIMCTL_CHILD_${key}`] = value;
  const done = run('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, id], { env });
  if (!done.ok) throw new Error(`launch: ${done.text}`);
};

let asked = 0;
/** Runs a piece of page code in the app and gives back what it returns. */
async function ask(code, wait = 30_000) {
  const id = `q${(asked += 1)}`;
  writeFileSync(`${box}/ask.tmp`, `// ${id}\n${code}`);
  renameSync(`${box}/ask.tmp`, `${box}/ask.js`);
  const until = Date.now() + wait;
  while (Date.now() < until) {
    await sleep(200);
    try {
      const answer = JSON.parse(readFileSync(`${box}/answer.json`, 'utf8'));
      if (answer.id !== id) continue;
      if (answer.error) throw Object.assign(new Error(answer.error), { fromPage: true });
      return answer.value;
    } catch (problem) { if (problem.fromPage) throw problem; }
  }
  throw new Error('The app did not answer');
}

async function openApp(device) {
  await calm();
  rmSync(box, { recursive: true, force: true }); mkdirSync(box, { recursive: true });
  must('install', device.udid, app);
  launch(device.udid, APP);
  const until = Date.now() + 420_000; let last = '';
  while (Date.now() < until) {
    await sleep(3000);
    const stage = await ask("return JSON.stringify([window.picturesStage ?? 'none', Boolean(document.querySelector('main h1, header')), location.href, document.body.innerText.slice(0, 200)])", 15_000).catch((e) => `["${String(e.message).slice(0, 80).replace(/["\\\n]/g, ' ')}",false]`);
    if (stage !== last) { say('app:', stage.slice(0, 300)); last = stage; }
    const [where, drawn] = JSON.parse(stage);
    if (String(where).startsWith('failed')) throw new Error(where);
    if (where === 'ready' && drawn) { await sleep(6000); return; }
  }
  throw new Error(`The app never opened: ${last}`);
}

/**
 * Waits until the page has what it should show: its own words are there (`wants`), nothing says Loading, and the words have stopped
 * changing. A simulator on a shared Mac can take many seconds. No picture is taken of a page that never got there.
 */
async function settled(wants, inside = 'main') {
  let last = null; let same = 0; const until = Date.now() + 60_000;
  while (Date.now() < until) {
    const text = await ask(`return document.querySelector(${JSON.stringify(inside)})?.innerText ?? ''`).catch(() => null);
    same = text !== null && text === last ? same + 1 : 0; last = text;
    if (text && wants.test(text) && !/Loading…|One moment/.test(text) && same >= 2) return;
    await sleep(900);
  }
  throw new Error(`Never showed ${wants}: ${String(last).replace(/\s+/g, ' ').slice(0, 200)}`);
}
const go = async (where, wants = /\S/) => {
  await ask(`history.pushState({}, '', ${JSON.stringify(where)}); dispatchEvent(new PopStateEvent('popstate')); return 'ok'`);
  await sleep(1200);
  await settled(wants);
  await ask("window.scrollTo(0, 0); document.activeElement?.blur?.(); await document.fonts.ready; return 'ok'");
  await sleep(700);
};
/** Presses the first button or link whose words start with these. */
const press = async (words, inside = 'body') => {
  const did = await ask(`const w = ${JSON.stringify(words)}; const all = [...document.querySelectorAll(${JSON.stringify(inside)} + ' button, ' + ${JSON.stringify(inside)} + ' a')];
    const one = all.find((b) => (b.innerText.trim() || b.getAttribute('aria-label') || '').startsWith(w) || (b.getAttribute('aria-label') || '').startsWith(w)); if (!one) return 'none: ' + all.map((b) => b.innerText.trim() || b.getAttribute('aria-label')).join(' | ').slice(0, 600); one.click(); return 'ok'`);
  await sleep(1200);
  if (did !== 'ok') throw new Error(`press ${words}: ${did}`);
};

/** The page's size, the room the device asks for at each edge, and what sits under that room or off the screen. */
const measure = () => ask(`
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe); const s = getComputedStyle(probe);
  const edge = { top: parseFloat(s.paddingTop), right: parseFloat(s.paddingRight), bottom: parseFloat(s.paddingBottom), left: parseFloat(s.paddingLeft) }; probe.remove();
  const hidden = [];
  for (const el of document.querySelectorAll('button, a, input, select, h1, h2, [role=dialog] *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const style = getComputedStyle(el); if (style.visibility === 'hidden' || style.opacity === '0') continue;
    if (el.closest('.overflow-x-auto')) continue;
    const says = (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40);
    if (r.right > innerWidth - edge.right + 1) hidden.push(['right', says, Math.round(r.right)]);
    else if (r.left < edge.left - 1) hidden.push(['left', says, Math.round(r.left)]);
  }
  return JSON.stringify({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio, edge, scrollWidth: document.documentElement.scrollWidth, seen: window.visualViewport ? { top: Math.round(visualViewport.offsetTop), height: Math.round(visualViewport.height) } : null,
    close: (() => { const x = document.querySelector('[role=dialog] button[aria-label=Close]')?.getBoundingClientRect(); return x ? { top: Math.round(x.top - visualViewport.offsetTop), right: Math.round(x.right) } : null; })(), hidden: hidden.slice(0, 12), path: location.pathname })`).then(JSON.parse);

const sizeOf = (file) => { const text = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]).text; const n = [...text.matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1])); return n.length === 2 ? `${n[0]}x${n[1]}` : 'unknown'; };
function shoot(device, folder, name, display = null) {
  mkdirSync(path.join(out, folder), { recursive: true });
  const file = path.join(out, folder, `${name}.png`);
  const done = sim('io', device.udid, 'screenshot', '--type=png', ...(display ? [`--display=${display}`] : []), file);
  if (!done.ok) { say('no picture', name, done.text.slice(-200)); return null; }
  return sizeOf(file);
}

const niceBar = (udid) => sim('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'discharging', '--batteryLevel', '100', '--cellularBars', '4', '--wifiBars', '3');

/** The pages to picture: name, address (or what to do), the words that show it is loaded, and what to do afterward. */
const roast = async () => {
  await go('/recipes', /pot roast/i);
  const href = await ask("const a = [...document.querySelectorAll('main a')].find((x) => /pot roast/i.test(x.innerText)); return a ? a.getAttribute('href') : ''");
  if (!href) throw new Error('No link to the pot roast recipe');
  await go(href, /chuck roast[\s\S]*Brown the roast/i);
};
const leave = () => press('Leave', '[data-cooking]').catch((e) => say(e.message));
const STORE = [
  ['01-home', '/', /Don't forget[\s\S]*Garage shelves[\s\S]*Jot it down[\s\S]*of \d+ done/],
  ['02-week', '/week', /Sheet-pan chicken tacos[\s\S]*Leek and potato soup/],
  ['03-recipe', roast],
  ['04-cooking', async () => { await roast(); await press('Start cooking'); await settled(/Brown the roast[\s\S]*Next step/, '[data-cooking]'); }, null, leave],
  ['05-groceries', '/groceries', /Dish soap[\s\S]*Tortillas/],
  ['06-pantry', '/pantry', /Hot sauce/i],
  ['07-things', '/things', /Blue linen/],
  ['08-projects', '/projects', /Linen summer dress[\s\S]*Garage shelves/],
  ['09-garden', '/garden', /Watering[\s\S]*Tomatoes/],
  ['10-recipes', '/recipes', /pot roast/i],
  ['11-calendar', '/calendar', /Sheet-pan chicken tacos/],
];
const CHECKS = [
  ['16-search', async () => { await go('/', /Don't forget/); await press('Search'); }, null, () => press('Close', '[role=dialog]').catch((e) => say(e.message))],
  ['17-menu', async () => { await go('/groceries', /Dish soap/); await ask("document.querySelector('[data-life-sentence] button').click(); return 'ok'"); await sleep(500); }],
  ['19-popup', async () => { await go('/projects', /Linen summer dress/); await press('+ New project'); await sleep(2500); }, null, () => press('Close', '[role=dialog]').catch((e) => say(e.message))],
  // The same pop-up held where it was before it knew about the keyboard, to compare.
  ['20-popup-before', async () => { await go('/projects', /Linen summer dress/); await press('+ New project'); await sleep(2500); await ask("const b = document.querySelector('[role=dialog]').parentElement; b.style.setProperty('top', '0', 'important'); b.style.setProperty('height', '100%', 'important'); return 'ok'"); await sleep(800); }, null, () => press('Close', '[role=dialog]').catch((e) => say(e.message))],
];

/** Starts the app again, for when it has stopped answering. What is kept in it stays. */
async function again(device) {
  say('starting the app again');
  launch(device.udid, APP);
  for (let i = 0; i < 40; i += 1) {
    await sleep(3000);
    if (await ask("return window.picturesStage === 'ready' && document.querySelector('main h1') ? 'yes' : 'no'", 10_000).catch(() => 'no') === 'yes') { await sleep(3000); return true; }
  }
  return false;
}

/** Takes each page's picture. Pages that did not come out are tried again after starting the app again, up to three rounds. */
async function tour(device, folder, { display = null, only = null, pages = STORE, minutes = 14 } = {}) {
  const list = []; notes.devices[folder] = { ...device, pages: list };
  const until = Date.now() + minutes * 60_000;
  let left = pages.filter(([n]) => !only || only.some((o) => n.includes(o)));
  for (let round = 1; round <= 3 && left.length && Date.now() < until; round += 1) {
    if (round > 1) await again(device);
    const missed = [];
    for (const page of left) {
      const [name, where, wants, after] = page;
      if (Date.now() > until) { missed.push(page); continue; }
      try {
        if (typeof where === 'string') await go(where, wants); else await where();
        const size = shoot(device, folder, name, display);
        if (!size) throw new Error('No picture came back');
        list.push({ name, size, round, ...(await measure()) });
        if (after) await after();
      } catch (problem) {
        say(folder, name, problem.message); missed.push(page);
        if (/did not answer|No picture/.test(problem.message)) await again(device);
      }
    }
    left = missed;
  }
  for (const [name] of left) list.push({ name, problem: 'never came out' });
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(notes, null, 1));
  say(folder, 'done', list.filter((p) => p.size).length, 'pictures, missing', left.map(([n]) => n).join(' ') || 'none');
}

// ---------- the iPhone Duo ----------

let foldTool = null; let packing = null;
function buildFold() {
  const sdk = run('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-path']).text;
  const done = run('xcrun', ['--sdk', 'iphonesimulator', 'clang', '-arch', 'arm64', '-mios-simulator-version-min=26.0', '-isysroot', sdk, '-fobjc-arc', '-framework', 'Foundation', path.join(here, 'fold.m'), '-o', '/tmp/fold']);
  if (!done.ok) throw new Error(`fold.m: ${done.text}`);
  run('codesign', ['-s', '-', '-f', '/tmp/fold']);
  foldTool = '/tmp/fold';
}
const send = (udid, kind, value, pack) => sim('spawn', udid, foldTool, kind, String(value), pack);
const pageSize = async () => JSON.parse(await ask('return JSON.stringify([innerWidth, innerHeight])'));

/** Moves the hinge and waits for the app's own window to change. The first time, tries each way of packing the event. */
async function move(device, kind, value, wanted) {
  const before = await pageSize();
  for (const pack of packing ? [packing] : ['binary', 'cf', 'xml', 'cfxml']) {
    const sent = send(device.udid, kind, value, pack);
    await sleep(4000);
    const now = await pageSize().catch(() => null);
    say(`${kind} ${value} (${pack})`, sent.text.replace(/\n/g, '; '), JSON.stringify(before), 'to', JSON.stringify(now));
    if (now && wanted(now)) { packing = pack; return true; }
  }
  return false;
}

/** If the event does nothing: Xcode's Device Hub, its buttons pressed the way a person would. */
async function pressHub(words) {
  const script = `
    tell application "System Events"
      set hub to first process whose name contains "Device Hub" or name contains "DeviceHub" or name is "Simulator"
      set frontmost of hub to true
      repeat with one in (entire contents of window 1 of hub)
        try
          if (role of one is "AXButton" or role of one is "AXRadioButton" or role of one is "AXMenuButton") and ((name of one as text) is "${words}" or (description of one as text) is "${words}" or (help of one as text) is "${words}") then
            click one
            return "pressed"
          end if
        end try
      end repeat
      set told to ""
      repeat with one in (entire contents of window 1 of hub)
        try
          set told to told & (role of one) & ":" & (name of one) & "/" & (description of one) & " ; "
        end try
      end repeat
      return told
    end tell`;
  const done = run('osascript', ['-e', script], { timeout: 180_000 });
  say(`hub "${words}":`, done.text.slice(0, 3000));
  await sleep(5000);
  return done.text === 'pressed';
}
function openHub(udid) {
  const dev = run('xcode-select', ['-p']).text;
  say('hub apps:', run('bash', ['-c', `ls "${dev}/Applications" "${dev}/../Applications" 2>/dev/null; ls -d /Applications/*Hub* /Applications/*Simulator* 2>/dev/null`]).text);
  for (const name of ['Device Hub', 'DeviceHub', 'Simulator']) {
    const done = run('bash', ['-c', `open -a "${name}" --args -CurrentDeviceUDID ${udid} || open "$(find "${dev}/.." -maxdepth 4 -name "${name}.app" | head -1)"`]);
    say('open', name, done.ok, done.text.slice(0, 200));
    if (done.ok) return;
  }
}

async function duo() {
  const device = makeDevice(['iPhone Duo'], 'iOS', '27.1');
  boot(device); niceBar(device.udid);
  say(sim('io', device.udid, 'enumerate').text.slice(0, 4000));
  buildFold();
  await openApp(device);
  const first = await pageSize(); say('first size', first);
  const isOpen = ([w, h]) => Math.max(w, h) > 800;
  const wide = ([w, h]) => isOpen([w, h]) && w > h; const tall = ([w, h]) => isOpen([w, h]) && h > w;

  const lit = () => { const got = {}; for (const d of ['primary', 'primary-1', '1', '3']) { const file = path.join('/tmp', `lit-${d}.png`); rmSync(file, { force: true }); const done = sim('io', device.udid, 'screenshot', '--type=png', `--display=${d}`, file); got[d] = done.ok && existsSync(file) ? `${sizeOf(file)} ${readFileSync(file).length} bytes` : done.text.slice(-120); } return got; };
  /** The display that is lit: the biggest picture file (a dark one packs to almost nothing). */
  const best = () => { let top = ['primary', 0]; for (const d of ['primary', 'primary-1']) { const file = `/tmp/best-${d}.png`; rmSync(file, { force: true }); if (sim('io', device.udid, 'screenshot', '--type=png', `--display=${d}`, file).ok && existsSync(file)) { const n = readFileSync(file).length; if (n > top[1]) top = [d, n]; } } return top[0]; };
  notes.duo = { first, lit: lit() }; say(JSON.stringify(notes.duo));

  if (isOpen(first)) await move(device, 'hinge', 0, (s) => !isOpen(s));
  if (!isOpen(await pageSize())) await tour(device, 'duo-closed', { display: best(), pages: [...STORE, ...CHECKS], minutes: 8 });

  let opened = await move(device, 'hinge', 180, isOpen);
  if (!opened) { openHub(device.udid); await sleep(15_000); await pressHub('Open'); opened = isOpen(await pageSize().catch(() => [0, 0])); notes.duo.byHub = opened; }
  notes.duo.opened = opened; notes.duo.litOpen = lit(); say('open', opened, JSON.stringify(notes.duo.litOpen));
  if (!opened) { shoot(device, 'duo-trouble', 'after-open'); run('screencapture', ['-x', path.join(out, 'duo-trouble-mac.png')]); return; }

  const now = await pageSize();
  await tour(device, wide(now) ? 'duo-open' : 'duo-open-tall', { display: best(), pages: [...STORE, ...CHECKS], minutes: 8 });
  // Half open, like a laptop or a book: does anything important sit in the fold?
  await send(device.udid, 'hinge', 110, packing ?? 'binary'); await sleep(3000);
  await tour(device, 'duo-half-open', { display: best(), only: ['home', 'cooking'] });
  await send(device.udid, 'hinge', 180, packing ?? 'binary'); await sleep(3000);
  // Turned.
  const want = wide(now) ? tall : wide;
  let turned = false;
  for (const way of ['landscape-left', 'portrait', 'landscape-right']) { turned = await move(device, 'turn', way, want); if (turned) { notes.duo.turnedBy = way; break; } }
  if (!turned) { openHub(device.udid); await sleep(8000); await pressHub('Rotate Right'); turned = want(await pageSize()); }
  notes.duo.turned = turned;
  if (turned) await tour(device, wide(now) ? 'duo-open-tall' : 'duo-open', { display: best(), pages: [...STORE, ...CHECKS], minutes: 8 });
  // Folding shut in the middle of something keeps the page.
  await go('/pantry'); const was = await ask('return location.pathname');
  await send(device.udid, 'turn', 'portrait', packing ?? 'binary'); await send(device.udid, 'hinge', 0, packing ?? 'binary'); await sleep(4000);
  notes.duo.keptPage = [was, await ask('return location.pathname').catch((e) => e.message), await pageSize().catch(() => null)];
  if (!isOpen(first)) return;
}

// ---------- iPhone, iPad and watch ----------

const phoneNames = ['iPhone 18 Pro Max', 'iPhone 17 Pro Max', 'iPhone 16 Pro Max'];
const middleNames = ['iPhone 17 Pro', 'iPhone 18 Pro', 'iPhone 16 Pro'];
const padNames = ['iPad Pro 13-inch (M6)', 'iPad Pro 13-inch (M5)', 'iPad Pro 13-inch (M4)', 'iPad Air 13-inch (M4)', 'iPad Air 13-inch (M3)'];
const watchNames = ['Apple Watch Ultra 4 (49mm)', 'Apple Watch Ultra 3 (49mm)', 'Apple Watch Series 12 (46mm)', 'Apple Watch Series 11 (46mm)'];

/** The unlock screen, for Apple's review of the purchase: the app as a new person has it, before the trial and the unlock. */
async function unlockScreen(device, folder) {
  await ask("await window.picturesKept.set('unlocked', false); setTimeout(() => location.replace('/'), 200); return 'ok'");
  await sleep(8000);
  await settled(/Don't forget/);
  await go('/settings/data', /Unlocking Life Is/);
  await ask("const h = [...document.querySelectorAll('main h2')].find((x) => /Unlocking Life Is/.test(x.innerText)); const bar = document.querySelector('header').getBoundingClientRect().height; window.scrollTo(0, h.getBoundingClientRect().top + scrollY - bar - 32); return 'ok'");
  await sleep(1200);
  notes.unlock = { size: shoot(device, folder, 'unlock'), words: await ask("return document.querySelector('main').innerText.slice(0, 1500)") };
}

async function plain(names, folder, pages = STORE) {
  const device = makeDevice(names, 'iOS', '27.2');
  boot(device); niceBar(device.udid);
  await openApp(device);
  await tour(device, folder, { pages });
  return device;
}

/** The watch app, given a made-up picture kept in watch-data.json (what the iPhone app once handed it), so it needs no iPhone here. */
async function watch() {
  const data = JSON.parse(readFileSync(path.join(here, 'watch-data.json'), 'utf8'));
  const device = makeDevice(watchNames, 'watchOS', '27.0');
  boot(device); await calm();
  must('install', device.udid, watchApp);
  rmSync(box, { recursive: true, force: true }); mkdirSync(box, { recursive: true });
  writeFileSync(`${box}/home.json`, JSON.stringify({ ...data.home, at: Date.now() }));
  writeFileSync(`${box}/cook.json`, JSON.stringify({ ...data.cook, at: Date.now() }));
  const list = []; notes.devices.watch = { ...device, pages: list };
  for (const [name, page, cook] of [['01-cooking', 'cooking', true], ['02-groceries', 'groceries'], ['03-today', 'today'], ['04-projects', 'projects'], ['05-out-of-it', 'outOf']]) {
    try {
      launch(device.udid, WATCH, { LIFEIS_PAGE: page, ...(cook ? { LIFEIS_COOK: '1' } : {}) });
      // Two pictures: the first may come before a slow watch has drawn the page. The later one is the one to use.
      await sleep(list.length ? 12_000 : 45_000);
      shoot(device, 'watch-early', name);
      await sleep(10_000);
      list.push({ name, size: shoot(device, 'watch', name) });
    } catch (problem) { say('watch', name, problem.message); list.push({ name, problem: problem.message }); }
  }
}

// ---------- Messages ----------

/** What Life Is would hand its Messages part (shareCards.js, buildPicture), from the made-up household. */
function messagesPicture() {
  const day = (ahead) => new Date(Date.now() + ahead * 86_400_000).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const recipe = (id, title, ingredients, steps) => ({ id, title, ingredients, steps });
  return {
    at: Date.now(), who: 'pictures',
    lists: [{ id: 'grocery', name: 'Groceries', lines: ['Dish soap', 'eggs (1 dozen)', 'Furnace filter 16x25', 'Limes', 'milk (1 gallon)', 'Root beer', 'Tortillas'], ids: [5, 2, 7, 4, 1, 6, 3] }],
    recipes: [
      recipe(1, 'Leek and potato soup', ['3 leeks, sliced', '2 large potatoes, diced', '1 onion', '4 cups vegetable broth', '1/2 cup heavy cream'], ['Soften the leeks and onion in butter.', 'Add the potatoes and broth; simmer 20 minutes.', 'Blend, then stir in the cream.']),
      recipe(2, 'Sheet-pan chicken tacos', ['1.5 lb chicken thighs', '2 bell peppers', '1 red onion', '2 tbsp taco seasoning', '8 tortillas', '1 lime'], ['Toss everything but the tortillas with the seasoning.', 'Roast at 425°F for 25 minutes.', 'Serve in warm tortillas with lime.']),
      recipe(4, "Grandma's Sunday pot roast", ['3 lb chuck roast', '4 carrots', '3 potatoes', '1 onion', '2 cups beef broth', '2 sprigs rosemary'], ['Brown the roast on all sides.', 'Add everything else, cover, and cook low for 3 hours.']),
      recipe(3, 'Blueberry muffins', ['2 cups flour', '3/4 cup sugar', '2 tsp baking powder', '1 egg', '1 cup milk', '1/3 cup oil', '1.5 cups blueberries'], ['Mix dry and wet separately, then fold together with the berries.', 'Bake at 400°F for 20 minutes.']),
      recipe(5, 'Campfire chili', ['2 lb ground beef', '2 cans kidney beans', '1 can diced tomatoes', '1 onion', '2 tbsp chili powder'], ['Brown the beef and onion in a pot.', 'Add everything else and simmer for 30 minutes.']),
      recipe(6, 'Roast turkey', ['1 turkey, about 16 lb', '4 tbsp butter', '2 tsp salt', '1 tsp pepper'], ['Thaw the turkey in the refrigerator.', 'Rub it with butter, salt and pepper.', 'Roast at 325 F until it is 165 F inside.']),
    ],
    events: [{ id: '1-a', title: 'Dentist appointment', when: `${day(6)}, 3:30 PM` }, { id: '3-a', title: 'School concert', when: `${day(11)}, 6:00 PM` }],
    meals: [{ title: 'Sheet-pan chicken tacos' }, { title: 'Leek and potato soup' }, { title: 'Blueberry muffins' }],
  };
}

/**
 * Life Is inside Apple's Messages app (messages/MessagesPictures.swift presses the buttons). The chats there are Apple's stand-in people.
 * The simulator is slow to start, so it stays on between rounds: a later round waits for a changed MessagesPictures.swift on the branch
 * and tries that on the same device. "enough" in messages/next.txt on the branch ends the waiting.
 */
async function messages(names) {
  const round = Number(process.argv[3] ?? 1);
  const kept = `${box}/messages`; const project = path.join(here, 'messages/MessagesPictures.xcodeproj'); const data = '/tmp/messages-build'; const state = `/tmp/${which}.json`;
  const presser = path.join(here, 'messages/MessagesPictures.swift');
  const xcode = (action, more, timeout) => run('xcodebuild', [action, '-project', project, '-scheme', 'MessagesPictures', '-derivedDataPath', data, ...more], { timeout });
  const build = () => {
    const built = xcode('build-for-testing', ['-destination', 'generic/platform=iOS Simulator', 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO'], 600_000);
    writeFileSync(path.join(out, 'build.log'), built.text);
    say(built.ok ? 'the button presser is built' : `build: ${built.text.split('\n').filter((l) => /error/i.test(l)).slice(0, 12).join(' | ') || built.text.slice(-1500)}`);
    return built.ok;
  };
  let device;
  if (round === 1) {
    if (!build()) throw new Error('The button presser did not build');
    for (const version of ['27.2', '27.0']) {
      device = makeDevice(names, 'iOS', version);
      // Xcode presses buttons only on an iOS it knows: asked before the slow start.
      const seen = xcode('-showdestinations', [], 120_000).text.split('\n').filter((l) => l.includes(device.udid) || /Ineligible/i.test(l)).join(' ; ');
      say('Xcode sees', seen.slice(0, 600) || 'no such device');
      if (seen.includes(device.udid) && !(seen.includes('Ineligible') && seen.indexOf('Ineligible') < seen.indexOf(device.udid))) break;
      if (version !== '27.0') sim('delete', device.udid);
    }
    boot(device); niceBar(device.udid); await calm(300);
    // A slow Mac can take many minutes to install; what counts is that the app is there afterward.
    for (let i = 1; i <= 3; i += 1) {
      const did = run('xcrun', ['simctl', 'install', device.udid, app], { timeout: 600_000 });
      const there = sim('get_app_container', device.udid, APP, 'groups');
      say('install', i, did.ok, did.text.slice(-200), 'there:', there.ok);
      if (there.ok && there.text.includes('group.')) break;
      await sleep(15_000);
    }
    sim('launch', device.udid, 'com.apple.MobileSMS'); await sleep(15_000);
    writeFileSync(state, JSON.stringify({ device, good: false }));
  } else {
    const before = JSON.parse(readFileSync(state, 'utf8')); device = before.device;
    const branch = process.env.GITHUB_REF_NAME; const mine = readFileSync(presser, 'utf8');
    const until = Date.now() + (before.good ? 5 : 15) * 60_000; let next = null;
    say('waiting for a changed button presser');
    while (Date.now() < until) {
      const got = run('bash', ['-c', `cd "${top}" && git fetch -q --depth 1 origin "${branch}" && git show FETCH_HEAD:e2e/iphone-pictures/messages/MessagesPictures.swift > /tmp/next.swift && git show FETCH_HEAD:e2e/iphone-pictures/messages/next.txt > /tmp/next.txt`]);
      if (!got.ok) say('fetch', got.text.slice(-200));
      else {
        if (readFileSync('/tmp/next.txt', 'utf8').trim() === 'enough') { say('enough'); return; }
        const text = readFileSync('/tmp/next.swift', 'utf8');
        if (text !== mine) { next = text; break; }
      }
      await sleep(15_000);
    }
    if (!next) { say('nothing new came'); return; }
    writeFileSync(presser, next);
    if (!build()) return;
  }
  const groups = must('get_app_container', device.udid, APP, 'groups');
  const place = groups.split('\n').map((l) => l.match(/^group\.living\.lifeis\.app\s+(.*)$/)?.[1]).find(Boolean);
  if (!place) throw new Error('The shared space is missing');
  const file = path.join(place.trim(), 'Library/Preferences/group.living.lifeis.app');
  mkdirSync(path.dirname(file), { recursive: true });
  const wanted = JSON.stringify(messagesPicture());
  say('data', sim('spawn', device.udid, 'defaults', 'write', file, 'sharePicture', '-string', wanted).text || 'written', existsSync(`${file}.plist`));
  rmSync(box, { recursive: true, force: true }); mkdirSync(kept, { recursive: true });
  const result = `/tmp/${which}.xcresult`; let done;
  for (let i = 1; i <= 2; i += 1) {
    rmSync(result, { recursive: true, force: true });
    done = xcode('test-without-building', ['-destination', `id=${device.udid}`, '-parallel-testing-enabled', 'NO', '-resultBundlePath', result], 1_080_000);
    if (existsSync(`${kept}/steps.txt`)) break;
    say('the presser never started, try', i, done.text.slice(-700));
  }
  writeFileSync(path.join(out, 'test.log'), done.text);
  say('test', done.ok, done.text.split('\n').filter((l) => /PICTURES|error|failed/i.test(l)).slice(0, 150).join('\n   '));
  sim('io', device.udid, 'screenshot', '--type=png', path.join(out, 'end.png'));
  run('bash', ['-c', `cp -R ${kept}/. "${out}/"`]);
  const shots = run('bash', ['-c', `cd "${out}" && ls *.png`]).text.split('\n');
  notes.messages = { ...device, shots: shots.map((f) => `${f} ${sizeOf(path.join(out, f))}`) };
  writeFileSync(state, JSON.stringify({ device, good: shots.includes('13-sent.png') && shots.includes('10-home.png') }));
}

const jobs = {
  duo,
  'messages-iphone': () => messages(['iPhone 17 Pro', 'iPhone 17', 'iPhone 18 Pro']),
  'messages-ipad': () => messages(padNames),
  async iphone() { const device = await plain(phoneNames, 'iphone-large'); await unlockScreen(device, 'iphone-unlock').catch((e) => { say('unlock:', e.message); notes.unlock = e.message; }); sim('shutdown', device.udid); },
  async 'iphone-middle'() { const device = await plain(middleNames, 'iphone-middle', [...STORE.filter(([n]) => /home|week|groceries/.test(n)), ...CHECKS]); sim('shutdown', device.udid); },
  async ipad() { const device = await plain(padNames, 'ipad'); sim('shutdown', device.udid); },
  watch,
};
const save = () => writeFileSync(path.join(out, 'report.json'), JSON.stringify(notes, null, 1));
try { await jobs[which](); } catch (problem) {
  say(which, 'stopped:', problem.message); notes.stopped = problem.message;
  mkdirSync(path.join(out, 'trouble'), { recursive: true });
  sim('io', 'booted', 'screenshot', '--type=png', path.join(out, 'trouble', `${which}.png`));
}
save();
if (!which.startsWith('messages')) sim('shutdown', 'all');
say('report', JSON.stringify(notes));
