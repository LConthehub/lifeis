import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
// The phone app's reminders and their "Later" button, in a browser. There is no phone here: the page is handed a
// stand-in for the local notifications plugin (window.lifeisTryNotifications) that records what is registered and
// scheduled, and lets this walk-through press a button the way the phone would. It checks the page's side only: the
// button is registered as the app starts, reminders carry it, "Later" shows the same words again an hour on, a tap on
// the words schedules nothing, a cooking timer has no button, and the private wording hides every name.
// The phone's own lock screen and an Apple Watch are not run here.
const [base] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 900 } });
await context.addInitScript(() => {
  const note = { types: [], listeners: [], scheduled: [], cancelled: [] };
  window.lifeisTryNotifications = {
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
    registerActionTypes: async ({ types }) => { note.types.push(types); },
    addListener: async (name, handler) => { note.listeners.push({ name, handler }); return { remove: async () => {} }; },
    cancel: async ({ notifications }) => { const ids = notifications.map((n) => n.id); note.cancelled.push(...ids); note.scheduled = note.scheduled.filter((n) => !ids.includes(n.id)); },
    getPending: async () => ({ notifications: note.scheduled.map((n) => ({ id: n.id, schedule: n.schedule })) }),
    schedule: async ({ notifications }) => { for (const n of notifications) { note.scheduled = note.scheduled.filter((o) => o.id !== n.id); note.scheduled.push(JSON.parse(JSON.stringify(n))); } return { notifications: notifications.map(({ id }) => ({ id })) }; },
  };
  window.playNotes = {
    state: () => ({ types: note.types, listeners: note.listeners.map((l) => l.name), scheduled: note.scheduled }),
    press: (actionId, notification) => note.listeners.filter((l) => l.name === 'localNotificationActionPerformed').forEach((l) => l.handler({ actionId, notification })),
  };
});
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok, extra = '') => console.log((ok ? 'ok   ' : 'FAIL ') + what + (!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''));
const wait = (ms = 700) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => window.playNotes.state());
const firstRun = async (patience = 6000) => {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: patience }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    for (let i = 0; i < 3 && await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false) === false && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
      await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
    }
    if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
    await dialog.getByText('Food', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
};

await page.goto(base + '/'); await wait(1500);
// Before anything is chosen or opened, the button is already registered and the listener is already waiting.
let now = await state();
say('the listener for taps and buttons is registered as the app starts', now.listeners.includes('localNotificationActionPerformed'), JSON.stringify(now.listeners));
say('one action type is registered, with one button called "Later"', now.types.length >= 1 && now.types[0].length === 1 && now.types[0][0].id === 'later' && now.types[0][0].actions.length === 1 && now.types[0][0].actions[0].id === 'later' && now.types[0][0].actions[0].title === 'Later', JSON.stringify(now.types));
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();
say('the listener is registered once, not again each time the app opens a screen', (await state()).listeners.filter((n) => n === 'localNotificationActionPerformed').length === 1);

// A routine at a clock time, so there is something for the phone to show; reminders on the phone, in the private words.
const put = (method, url, body) => page.evaluate(async ([m, u, b]) => (await window.lifeisTryNotifications.axios.request({ method: m, url: u, data: b })).data, [method, url, body]);
await put('PUT', '/api/reminders', { phone: true, time: '07:30' });
await put('POST', '/api/routines', { name: 'Evening wind down', times: [{ name: 'Night', at: '21:00', steps: [{ words: 'Tidy the porch' }, { words: 'Lock the shed' }] }] });
await page.evaluate(() => window.dispatchEvent(new Event('lifeis-reminders'))); await wait(2500);
now = await state();
const routines = now.scheduled.filter((n) => n.id >= 2100 && n.id < 2160);
say('the routine time is waiting as a reminder', routines.length >= 1, JSON.stringify(now.scheduled.map((n) => n.id)));
say('every reminder carries the "later" action type', now.scheduled.length >= 1 && now.scheduled.every((n) => n.actionTypeId === 'later'), JSON.stringify(now.scheduled));
say('the reminder says only how many (no name, no step) and the button says only "Later"', routines.every((n) => /^Life Is: 1 thing today$/.test(n.title)) && !/Tidy|porch|shed|Evening|Night/.test(JSON.stringify(now)), JSON.stringify(routines[0]));
say('the action types are registered again before reminders are made', now.types.length >= 2);

// "Later": the same words, an hour on, with the button and what a tap opens.
const first = routines[0];
const before = Date.now();
await page.evaluate((n) => window.playNotes.press('later', n), { id: first.id, title: first.title, body: first.body, extra: first.extra, actionTypeId: 'later' });
await wait(500);
const after = await state();
const again = after.scheduled.filter((n) => n.id >= 4000);
const wait60 = again[0] ? new Date(again[0].schedule.at).getTime() - before : 0;
say('"Later" makes exactly one new reminder', again.length === 1, JSON.stringify(again));
say('it has the same words and the same page to open', again[0]?.title === first.title && again[0]?.body === first.body && JSON.stringify(again[0]?.extra) === JSON.stringify(first.extra), JSON.stringify(again[0]));
say('it shows about an hour from now', wait60 > 59 * 60_000 && wait60 < 61 * 60_000, wait60);
say('the new reminder has the button too', again[0]?.actionTypeId === 'later');
say('the reminders already waiting are left alone', after.scheduled.filter((n) => n.id < 4000).length === now.scheduled.length);

// A tap on the words: opens the page, and schedules nothing.
const howMany = (await state()).scheduled.length;
await page.evaluate((n) => window.playNotes.press('tap', n), { id: first.id, title: first.title, body: first.body, extra: { url: '/recipes' }, actionTypeId: 'later' });
await wait(800);
say('a tap on the words opens its page', new URL(page.url()).pathname === '/recipes', page.url());
say('a tap on the words schedules nothing', (await state()).scheduled.length === howMany);

// A cooking timer has no button.
await page.evaluate(() => window.lifeisTryNotifications.module.scheduleTimerNotice(3001, 'Simmer', new Date(Date.now() + 600_000), null)); await wait(500);
const timer = (await state()).scheduled.find((n) => n.id === 3001);
say('a cooking timer notice has no action type', timer && !('actionTypeId' in timer), JSON.stringify(timer));

// "Say what each thing is" on: the reminder has the real words and the button is the same one word.
await put('PUT', '/api/reminders', { say: { phone: true } });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('lifeis-reminders', { detail: { reword: true } }))); await wait(2500);
const said = await state();
const named = said.scheduled.filter((n) => n.id >= 2100 && n.id < 2160);
say('with names on, the routine reminder says its name and still has the button', named.length >= 1 && /Night|Evening/.test(named[0].title) && named[0].actionTypeId === 'later', JSON.stringify(named[0]));
say('the button is still only "Later"', said.types.every((set) => JSON.stringify(set) === JSON.stringify([{ id: 'later', actions: [{ id: 'later', title: 'Later', foreground: true }] }])), JSON.stringify(said.types.slice(-1)));
// Two presses of "Later" at the same moment: two notices, two different ids, both in 4000 to 4199.
const had = (await state()).scheduled.filter((n) => n.id >= 4000).length;
await page.evaluate((n) => { window.playNotes.press('later', n); window.playNotes.press('later', n); }, { id: first.id, title: first.title, body: first.body, extra: first.extra, actionTypeId: 'later' });
await wait(800);
const laters = (await state()).scheduled.filter((n) => n.id >= 4000);
say('two "Later" presses at the same moment make two more notices with different ids', laters.length === had + 2 && new Set(laters.map((n) => n.id)).size === laters.length, JSON.stringify(laters.map((n) => n.id)));
say('every "Later" id is inside 4000 to 4199', laters.every((n) => n.id >= 4000 && n.id <= 4199), JSON.stringify(laters.map((n) => n.id)));
// A notice with no title and no body says nothing, so nothing is scheduled.
const countNow = (await state()).scheduled.length;
await page.evaluate(() => window.playNotes.press('later', { id: 1, extra: { url: '/' }, actionTypeId: 'later' }));
await wait(500);
say('a notice with no title and no body schedules nothing', (await state()).scheduled.length === countNow);

// Reminders turned off: the "Later" copies go too.
await put('PUT', '/api/reminders', { phone: false });
await page.evaluate(() => window.dispatchEvent(new Event('lifeis-reminders'))); await wait(2000);
const off = await state();
say('turning reminders off cancels the "Later" copies', off.scheduled.filter((n) => n.id >= 4000).length === 0 && off.scheduled.filter((n) => n.id < 3000).length === 0, JSON.stringify(off.scheduled.map((n) => n.id)));
say('no page errors', bad.length === 0, bad.join(' | '));
await browser.close();
