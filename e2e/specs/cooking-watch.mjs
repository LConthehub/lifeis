// Cooking mode with a watch and with voice, in a browser. There is no watch or microphone here: the page is handed
// stand-ins (window.lifeisTryWatch, window.lifeisTryCookVoice) that record what the page sends and let this
// walk-through play the watch and the voice. It checks the page's side only: what it hands the watch, that a step
// moved on the watch is followed, a timer asked for on the watch starts, Voice says what it does before it is
// turned on, "Next step" and "Go back" move the dish, and a second device with the same dish open follows along.
// The watch app and the iPhone's own code are not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const standIns = () => {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => ({ released: false, release: async () => {} }) } });
  // The pretend watch: keeps every picture it is shown, and lets the walk-through send what a watch would.
  const watch = { shown: [], listeners: [] };
  try { if (!localStorage.getItem('test.noWatch')) localStorage.setItem('lifeis.watchOn', 'on'); } catch { /* blocked */ }   // Settings > Apple Watch, already turned on
  window.lifeisTryWatch = {
    homeEvery: 500, faceEvery: 500, showHome: async () => {},
    show: async ({ cook, watch: toWatch, lock }) => { watch.shown.push({ ...JSON.parse(cook), toWatch, lock }); },
    addListener: async (name, handler) => { watch.listeners.push(handler); return { remove: () => { watch.listeners = watch.listeners.filter((h) => h !== handler); } }; },
  };
  window.playWatch = { last: () => watch.shown[watch.shown.length - 1] ?? null, count: () => watch.shown.length, send: (m) => watch.listeners.forEach((h) => h(m)) };
  // The pretend voice: can hear, counts starts and stops, and lets the walk-through "say" a command.
  const voice = { listeners: [], starts: 0, stops: 0, asked: null };
  window.lifeisTryCookVoice = {
    available: async () => ({ available: true }),
    start: async (asked) => { voice.starts += 1; voice.asked = asked; },
    stop: async () => { voice.stops += 1; },
    addListener: async (name, handler) => { const one = { name, handler }; voice.listeners.push(one); return { remove: () => { voice.listeners = voice.listeners.filter((h) => h !== one); } }; },
  };
  window.playVoice = { say: (what) => voice.listeners.filter((h) => h.name === 'heard').forEach((h) => h.handler({ what })), taken: () => voice.listeners.filter((h) => h.name === 'stopped').forEach((h) => h.handler({})), state: () => ({ starts: voice.starts, stops: voice.stops, asked: voice.asked, listening: voice.listeners.length }) };
};
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(standIns);
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const stew = await send('POST', '/api/kitchen/recipes', {
  title: 'Slow Tomato Stew', servings: 4,
  ingredients_text: '# For the base\n2 tbsp butter\n1 onion, chopped\n2 cups diced tomatoes',
  steps_text: '# The base\nMelt the butter in a wide pan.\n\nAdd the onion and cook until soft.\n\nAdd the tomatoes and simmer for 20 minutes.\n\nServe warm.',
});

const view = page.locator('[data-cooking]');
const count = async () => (await view.locator('[data-step-count]').innerText()).trim();
const last = () => page.evaluate(() => window.playWatch.last());

await page.goto(`${base}/recipes/${stew.id}`); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);

// ---- What the watch is handed ----
let pic = await last();
const dish = pic?.dishes?.[0];
check('the watch is handed the open dish, with its title and the dish that is showing', pic?.dishes?.length === 1 && dish.title === 'Slow Tomato Stew' && pic.active === stew.id && dish.id === stew.id, JSON.stringify(pic).slice(0, 300));
check('only real steps go to the watch (4, no heading), each with its place in the recipe', dish?.steps?.length === 4 && dish.steps.every((s) => Number.isInteger(s.p)) && dish.steps[0].text.startsWith('Melt the butter'), JSON.stringify(dish?.steps?.map((s) => s.p)));
check('a step carries the heading it is under and what it uses', dish?.steps?.[0].head === 'The base' && /Butter: 2 tbsp in the recipe/.test(dish.steps[0].uses.join(' ')), JSON.stringify(dish?.steps?.[0]));
check('the step that names a time carries its minutes and its button words', dish?.steps?.[2].min === 20 && dish.steps[2].tl === 'Start 20 min timer' && dish.steps[0].min === null, JSON.stringify(dish?.steps?.[2]));
check('the watch gets the words for its buttons', pic?.words?.next === 'Next step' && pic.words.back === 'Back' && pic.words.stepOf === 'Step {n} of {total}');
check('the dish starts on its first step, with a time on its place', dish?.step === dish?.steps?.[0].p && dish.at > 0);

// ---- The theme's colors, and the step number said once ----
const WATCH_COLORS = (await import(new URL('../../frontend/src/device/watchColors.js', import.meta.url))).WATCH_COLORS;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('with no theme picked, the watch and Lock Screen get the classic colors', same(pic.colors, WATCH_COLORS.classic), JSON.stringify(pic.colors));

// ---- Next step on the phone reaches the watch ----
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(500);
pic = await last();
check('Next step on the phone is shown on the watch (step 2, step 1 checked)', pic.dishes[0].step === dish.steps[1].p && pic.dishes[0].cs.includes(dish.steps[0].p), JSON.stringify(pic.dishes[0].cs));

// ---- A step moved on the watch is followed here ----
await page.evaluate(([id, step, cs]) => window.playWatch.send({ kind: 'place', id, step, cs, at: Date.now() + 50 }), [stew.id, dish.steps[2].p, [dish.steps[0].p, dish.steps[1].p]]);
await wait(700);
check('Next step on the watch moves the phone to step 3', (await count()) === 'Step 3 of 4', await count());
const kept = await send('GET', `/api/cooking/places/${stew.id}`);
check('and the place is saved in Life Is like any other', kept?.place?.step === dish.steps[2].p, JSON.stringify(kept?.place));
await page.evaluate(([id, step]) => window.playWatch.send({ kind: 'place', id, step, cs: [], at: Date.now() - 60_000 }), [stew.id, dish.steps[0].p]);
await wait(500);
check('an older place from the watch (sent late) changes nothing', (await count()) === 'Step 3 of 4', await count());
await page.evaluate(([id]) => window.playWatch.send({ kind: 'place', id, step: 9999, cs: [], at: Date.now() + 5000 }), [stew.id]);
await wait(400);
check('a step that is not in the recipe is not followed', (await count()) === 'Step 3 of 4', await count());

// ---- A timer asked for on the watch ----
await page.evaluate(([id, p]) => window.playWatch.send({ kind: 'timer', id, p, minutes: 999 }), [stew.id, dish.steps[2].p]);
await wait(900);
pic = await last();
check('a timer asked for on the watch starts on the phone, for the minutes the step names (20, not what the watch sent)', (await view.locator('[data-timer]').count()) === 1 && /^(20:00|19:5\d)$/.test((await view.locator('[data-timer] [aria-label$="left"]').innerText()).trim()), await view.locator('[data-timers]').innerText().catch(() => 'none'));
check('the watch is handed the running timer, with its dish and when it ends', pic.timers.length === 1 && pic.timers[0].dish === stew.id && pic.timers[0].ends > Date.now() + 19 * 60_000 && typeof pic.timers[0].id === 'string', JSON.stringify(pic.timers));
check('the timer says which step it was started from, so the watch does not repeat that step beside it', pic.timers[0].p === dish.steps[2].p, JSON.stringify(pic.timers));
await view.getByRole('button', { name: /^Stop/ }).click(); await wait(500);
check('stopping it on the phone takes it off the watch', (await last()).timers.length === 0);

// ---- Names on the Lock Screen and the watch face, and timers that outlast cooking mode ----
check('without a yes in Reminders, the picture says no names may show where other people can see', (await last()).names === false);
await send('PUT', '/api/reminders', { say: { phone: true } }); await wait(1800);
check('once Reminders may say what each thing is, the picture is sent again with names allowed', (await last()).names === true && (await last()).dishes[0].title === 'Slow Tomato Stew');
await send('PUT', '/api/reminders', { say: { phone: false } }); await wait(1800);
check('and turning that off takes the names back at once, without a new step', (await last()).names === false);
check('the watch gets the words for Timers and for nothing cooking', (await last()).words.timers === 'Timers' && (await last()).words.noTimers === 'No timers running.' && (await last()).words.notCooking === 'Nothing cooking.');
await page.evaluate(([id, p]) => window.playWatch.send({ kind: 'timer', id, p, minutes: 20 }), [stew.id, dish.steps[2].p]); await wait(900);
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(500);
pic = await last();
check('leaving cooking mode with a timer running clears the dish and keeps the timer on the watch', pic.dishes.length === 0 && pic.timers.length === 1 && pic.timers[0].ends > Date.now(), JSON.stringify(pic.timers));
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
await view.getByRole('button', { name: /^Stop/ }).click(); await wait(500);
check('and stopping it later takes it off', (await last()).timers.length === 0 && (await last()).dishes.length === 1);

// ---- Voice ----
// On a phone Voice is behind More; the row says what a tap does.
const openMore = async () => { await view.getByRole('button', { name: 'More', exact: true }).click(); await wait(200); };
const voiceButton = page.locator('[data-more] button', { hasText: 'Voice' });
const voiceTap = async () => { await openMore(); await voiceButton.click(); };
const voiceSays = async () => { await openMore(); const said = (await voiceButton.innerText()).trim(); await page.keyboard.press('Escape'); await wait(200); return said; };
check('a Voice button shows where the device can hear by itself, and it is off to begin with', (await voiceSays()) === 'Voice' && (await page.evaluate(() => window.playVoice.state().starts)) === 0);
await voiceTap(); await wait(300);
const ask = page.locator('[data-voice-ask]');
check('before it is turned on, the screen says what Voice hears and that the sound stays on the device', /Next step/.test(await ask.innerText()) && /The sound stays on this device\. Nothing is sent or kept\./.test(await ask.innerText()));
check('nothing is listening until the person says yes', (await page.evaluate(() => window.playVoice.state().starts)) === 0);
await ask.getByRole('button', { name: 'Not now' }).click(); await wait(300);
check('"Not now" leaves Voice off', (await voiceSays()) === 'Voice' && (await page.evaluate(() => window.playVoice.state().starts)) === 0);
await voiceTap(); await wait(300);
await ask.getByRole('button', { name: 'Turn on Voice' }).click(); await wait(600);
let voice = await page.evaluate(() => window.playVoice.state());
check('"Turn on Voice" starts listening for the two commands in English', voice.starts === 1 && voice.asked.next.includes('next step') && voice.asked.back.includes('go back') && /^en/.test(voice.asked.language), JSON.stringify(voice));
check('while it listens More offers "Turn off Voice" and one line says so', (await voiceSays()) === 'Turn off Voice' && /Listening for/.test(await view.locator('[data-voice-note]').innerText()));
await page.evaluate(() => window.playVoice.say('next')); await wait(500);
check('saying "Next step" goes to step 4', (await count()) === 'Step 4 of 4', await count());
await page.evaluate(() => window.playVoice.say('back')); await wait(500);
check('saying "Go back" goes to step 3', (await count()) === 'Step 3 of 4', await count());
check('what was heard reaches the watch too', (await last()).dishes[0].step === dish.steps[2].p);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const short = await view.locator('button').evaluateAll((all) => all.filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => [b.textContent.trim().slice(0, 24), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
check('with Voice on the screen still fits a phone, and every button is 44px or taller', overflow && short.length === 0, JSON.stringify(short));

// Two presses on the watch in a row, the second arriving after the phone answered the first: both are followed.
const t0 = Date.now() + 2000;
await page.evaluate(([id, a, b, at]) => { window.playWatch.send({ kind: 'place', id, step: a, cs: [], at }); window.playWatch.send({ kind: 'place', id, step: b, cs: [], at: at + 300 }); }, [stew.id, dish.steps[1].p, dish.steps[2].p, t0]);
await wait(600);
check('two quick presses on the watch both count, even when its clock is ahead of the phone', (await count()) === 'Step 3 of 4', await count());
const shownBefore = await page.evaluate(() => window.playWatch.count());
await page.evaluate(([id, a]) => window.playWatch.send({ kind: 'place', id, step: a, cs: [], at: 5 }), [stew.id, dish.steps[0].p]);
await wait(400);
check('a place that is not followed gets the watch a fresh picture, so it never stays out of step', (await page.evaluate(() => window.playWatch.count())) > shownBefore && (await last()).dishes[0].step === dish.steps[2].p);
await view.getByRole('button', { name: 'Back', exact: true }).click(); await wait(400);
check('a button on the phone still wins after the watch clock ran ahead', (await count()) === 'Step 2 of 4' && (await last()).dishes[0].at > t0 + 300, await count());
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(400);

// Leaving stops the microphone and clears the watch. Coming back, Voice is still on for this device.
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(500);
voice = await page.evaluate(() => window.playVoice.state());
check('leaving cooking mode stops listening', voice.stops === 1 && voice.listening === 0, JSON.stringify(voice));
check('and clears the watch', (await last()).dishes.length === 0);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
voice = await page.evaluate(() => window.playVoice.state());
check('Voice is remembered on this device: it listens again when cooking opens', voice.starts === 2 && (await voiceSays()) === 'Turn off Voice', JSON.stringify(voice));
await page.evaluate(() => window.playVoice.taken()); await wait(400);
check('if the microphone is taken away, the button goes back to "Voice" and one line says so', (await voiceSays()) === 'Voice' && /Voice stopped/.test(await view.innerText()));
await voiceTap(); await wait(300); await page.locator('[data-voice-ask]').getByRole('button', { name: 'Turn on Voice' }).click(); await wait(500);
await voiceTap(); await wait(400);
voice = await page.evaluate(() => window.playVoice.state());
check('a tap on "Turn off Voice" turns it off at once', voice.stops >= 2 && (await voiceSays()) === 'Voice' && (await view.locator('[data-voice-note]').count()) === 0, JSON.stringify(voice));

// ---- A second device with the same dish open follows along ----
const other = await browser.newContext({ viewport: { width: 1024, height: 768 }, storageState: await context.storageState() });
await other.addInitScript(standIns);
const tablet = await other.newPage();
await tablet.goto(`${base}/recipes/${stew.id}`); await tablet.waitForTimeout(900);
await tablet.getByRole('button', { name: 'Start cooking' }).click(); await tablet.waitForTimeout(1200);
const tabletCount = async () => (await tablet.locator('[data-cooking] [data-step-count]').innerText()).trim();
check('a second device opens the dish at the same step (3)', (await tabletCount()) === 'Step 3 of 4', await tabletCount());
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(400);
await tablet.waitForTimeout(6000);
check('Next step on the first device moves the second within a few seconds', (await tabletCount()) === 'Step 4 of 4', await tabletCount());
await tablet.locator('[data-cooking]').getByRole('button', { name: 'Back', exact: true }).click();
await wait(6000);
check('and Back on the second moves the first', (await count()) === 'Step 3 of 4', await count());
await other.close();

await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(300);
await send('DELETE', `/api/cooking/places/${stew.id}`);

// ---- A recipe with numbers typed in front of its steps, and a theme picked in Settings ----
const beans = await send('POST', '/api/kitchen/recipes', { title: 'Numbered Beans', servings: 2, ingredients_text: '1 can beans', steps_text: '1. Drain the beans.\n\n2. Simmer for 10 minutes.\n\n3. Serve.' });
await page.goto(base + '/settings'); await wait(1200);
await page.evaluate(() => { localStorage.setItem('lifeis.look', 'cyber'); window.lifeisApplyTheme(); });
await page.goto(`${base}/recipes/${beans.id}`); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(300);
let numbered = await last();
check('a number typed in front of a step is left out: the watch says "Step 2 of 3" once', same(numbered.dishes[0].steps.map((s) => s.text), ['Drain the beans.', 'Simmer for 10 minutes.', 'Serve.']), JSON.stringify(numbered.dishes[0].steps.map((s) => s.text)));
check("another theme's own dark colors go along", same(numbered.colors, WATCH_COLORS.cyber), JSON.stringify(numbered.colors));
await page.evaluate(([id, p]) => window.playWatch.send({ kind: 'timer', id, p, minutes: 10 }), [beans.id, numbered.dishes[0].steps[1].p]); await page.waitForFunction(() => window.playWatch.last()?.timers.length === 1, null, { timeout: 10_000 }).catch(() => {});
numbered = await last();
check('its timer has no number either, and knows its step', numbered.timers.length === 1 && numbered.timers[0].label === 'Simmer for 10 minutes' && numbered.timers[0].p === numbered.dishes[0].steps[1].p, JSON.stringify(numbered.timers));
const before = await page.evaluate(() => window.playWatch.count());
await page.evaluate(() => { localStorage.removeItem('lifeis.look'); window.lifeisApplyTheme(); window.dispatchEvent(new Event('lifeis-look')); }); await wait(300);
check('picking another theme recolors what is showing at once', (await page.evaluate(() => window.playWatch.count())) > before && same((await last()).colors, WATCH_COLORS.classic));
await view.getByRole('button', { name: /^Stop/ }).click(); await wait(400);
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(300);
await send('DELETE', `/api/cooking/places/${beans.id}`);

// ---- The Lock Screen by its own switch, with no watch ----
check('with Apple Watch on, the picture may go to the watch and the Lock Screen', (await last()).toWatch === true && (await last()).lock === true);
await page.evaluate(() => { localStorage.setItem('test.noWatch', '1'); localStorage.removeItem('lifeis.watchOn'); });
await page.goto(base + '/settings/connections#cooking-lock-screen'); await wait(1500);
const row = page.locator('[data-cook-lock-setting]');
check('Settings has its own row for the Lock Screen, off with no choice made and no watch', (await row.getByRole('checkbox').isChecked()) === false);
check('it says who sees what: the Lock Screen, a paired watch, a Mac or car screen, and that the dish and step can be hidden', /Lock Screen/.test(await row.innerText()) && /paired with your iPhone/.test(await row.innerText()) && /Mac or car screen/.test(await row.innerText()) && /You can hide the dish and step/.test(await row.innerText()));
await page.screenshot({ path: `${shots}/cooking-lock-switch.png` });
await page.goto(`${base}/recipes/${stew.id}`); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
check('with both off nothing is handed over at all', (await page.evaluate(() => window.playWatch.count())) === 0);
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(300);
await page.goto(base + '/settings/connections#cooking-lock-screen'); await wait(1500);
const watchBox = page.locator('[data-watch-setting]').getByRole('checkbox');
await page.locator('[data-watch-setting] h3 button').click(); await wait(300);
await watchBox.click(); await wait(400);
check('turning on Apple Watch shows the Lock Screen row on too, with its choice of names', (await row.getByRole('checkbox', { name: 'Show cooking on the Lock Screen' }).isChecked()) && (await row.getByRole('checkbox', { name: 'Show the dish and step' }).count()) === 1);
await watchBox.click(); await wait(400);
check('and off again with it', (await row.getByRole('checkbox').count()) === 1 && !(await row.getByRole('checkbox').isChecked()));
await row.getByRole('checkbox').click(); await wait(400);
await page.screenshot({ path: `${shots}/cooking-lock-switch.png` });
await page.goto(base + '/what-this-app-sends'); await wait(1500);
const listed = (id) => page.locator(`[data-connection="${id}"]`);
check('"What this app sends" lists the Lock Screen as on and Apple Watch as off, each with its sentence', (await listed('cooking-lock-screen').getAttribute('data-state')) === 'on' && (await listed('apple-watch').getAttribute('data-state')) === 'off' && /paired with your iPhone/.test(await listed('cooking-lock-screen').innerText()));
await wait(10_000);
check('a page opened again with nothing cooking takes an old step off the Lock Screen, and leaves the watch alone', (await last())?.dishes.length === 0 && (await last()).lock === true && (await last()).toWatch === false, JSON.stringify(await last()).slice(0, 200));
await page.goto(base + '/settings/connections#cooking-lock-screen'); await wait(1500);
const lockNames = row.getByRole('checkbox', { name: 'Show the dish and step' });
check('turned on, it offers to show the dish and step, already checked', (await lockNames.isChecked()) === true);
await page.goto(`${base}/recipes/${stew.id}`); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
check('with only the Lock Screen on, the step goes there and never to the watch', (await last()).lock === true && (await last()).toWatch === false && (await last()).dishes.length === 1);
check('the Lock Screen may name the dish by itself, and the watch face still may not', (await last()).lockNames === true && (await last()).names === false);
await view.getByRole('button', { name: /Set a timer for step/ }).click(); await view.getByLabel('Minutes').fill('5');
await view.getByRole('button', { name: 'Start', exact: true }).click(); await wait(700);
check('a timer goes to the Lock Screen, with when it ends', (await last()).timers.length === 1 && (await last()).timers[0].ends > Date.now());
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(500);
check('leaving keeps the running timer there and takes the dish away', (await last()).dishes.length === 0 && (await last()).timers.length === 1, JSON.stringify(await last()).slice(0, 200));
for (const one of await send('GET', '/api/cooking/timers')) await send('DELETE', `/api/cooking/timers/${one.id}`);
await page.goto(base + '/settings/connections#cooking-lock-screen'); await wait(1500);
await lockNames.click(); await wait(300);
await page.goto(`${base}/recipes/${stew.id}`); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
check('with the dish and step hidden, the Lock Screen is told no names', (await last()).lock === true && (await last()).lockNames === false);
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(300);
await page.goto(base + '/settings/connections#cooking-lock-screen'); await wait(1500);
await row.getByRole('checkbox', { name: 'Show cooking on the Lock Screen' }).click(); await wait(400);
check('turning it off clears the Lock Screen at once', (await last()).lock === false && (await last()).toWatch === false);
await send('DELETE', `/api/cooking/places/${stew.id}`);
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();
