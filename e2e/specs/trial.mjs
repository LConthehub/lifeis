import { writeFileSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 400, height: 900 } });
// This walk-through is the phone: the stand-in for Google Play is turned on, as only a walk-through can.
await context.addInitScript(() => { try { localStorage.setItem('lifeis.try-google-stand-in', 'on'); } catch {} });
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = () => page.locator('body').innerText();
const note = () => page.locator('[data-access]').first();
const firstRun = async (patience = 6000) => {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: patience }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    // A brand-new person is met by the two-minute start; the full checklist is one step in.
    // The first question (what bugs you most) comes before the steps: Next passes it by.
    for (let i = 0; i < 3 && await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false) === false && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
      await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
    }
    if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
    await dialog.getByText('Food', { exact: true }).first().click();
    await dialog.getByText('Projects', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
};

await page.goto(base + '/'); await wait(1500);
// A tester: say the trial and the price before a part is opened. The first screen does, in both languages.
const cost = page.locator('[data-cost]');
say('the first screen says the trial and the price', /free to try for 14 days/.test(await cost.innerText()) && /\$14\.99/.test(await cost.innerText()));
await page.setViewportSize({ width: 375, height: 812 }); await wait(300);
say('the first screen fits a phone, with Start in view', await page.evaluate(() => document.documentElement.scrollWidth <= 375) && await page.getByRole('button', { name: /Start on this phone/ }).evaluate((b) => b.getBoundingClientRect().bottom < 812));
await page.screenshot({ path: `${shots}/first-screen-price.png` });
await page.getByRole('button', { name: 'Español' }).click(); await wait(1500);
say('and in Spanish', /gratis por 14 días/.test(await cost.innerText()) && /\$14\.99/.test(await cost.innerText()));
await page.screenshot({ path: `${shots}/first-screen-price-es.png` });
await page.getByRole('button', { name: 'English' }).click(); await wait(1500);
await page.setViewportSize({ width: 400, height: 900 });
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();

// ---------- before anything is written ----------
await page.goto(base + '/recipes'); await wait(1200);
say('the kitchen carries no note about paying', (await page.locator('[data-access]').count()) === 0);
await page.goto(base + '/projects'); await wait(1200);
say('projects say they are free to try, from the first thing added: ' + (await note().getAttribute('data-access')), (await note().getAttribute('data-access')) === 'unstarted' && /free to try for 14 days/i.test(await text()) && /your pantry are yours for good/.test(await text()) && /\$14\.99, once/.test(await text()));
// A kitchen tool that is part of the unlock says "the kitchen basics", so its line is not read as taking in the tool itself.
await page.goto(base + '/prices'); await wait(1200);
say('Prices, a paid kitchen tool, says the kitchen basics are yours for good', (await note().getAttribute('data-access')) === 'unstarted' && /free to try for 14 days/i.test(await text()) && /kitchen basics are yours for good/.test(await text()) && !/your pantry are yours/.test(await text()));
await page.goto(base + '/projects'); await wait(1200);

// ---------- a project and its budget ----------
await page.getByRole('button', { name: /\+ New/ }).click(); await wait(400);
let form = page.getByRole('dialog');
await form.getByLabel('What it is *').fill('Shirt dress');
await form.getByRole('button', { name: /Save|Add|Create/ }).first().click(); await wait(1800);
if (!/What it costs/.test(await text())) { await page.getByRole('link', { name: 'Shirt dress' }).first().click(); await wait(1200); }
say('writing the first thing starts the trial: ' + (await note().getAttribute('data-access')), (await note().getAttribute('data-access')) === 'trial' && /14 days left\./.test(await text()) && !/this part/i.test(await text()));

// ---------- on paper ----------
// Found on a real phone: the trial line was printed at the top of the chore chart and the stickers, and it pushed the
// pocket zine (a whole sheet) onto a second page.
await page.emulateMedia({ media: 'print' }); await wait(300);
say('the trial line stays off paper', (await note().count()) === 1 && !(await note().isVisible()));
await page.emulateMedia({ media: null }); await wait(200);
const here = page.url();
await page.goto(base + '/manual'); await wait(1500);
await openMore();
const printOff = page.getByRole('button', { name: 'Print', exact: true });
const dim = Number(await printOff.evaluate((b) => getComputedStyle(b).opacity));
say('with nothing in the house manual, Print is off and looks off (opacity ' + dim + ')', (await printOff.isDisabled()) && dim < 1);
await page.getByRole('region', { name: 'Who to call' }).getByRole('button', { name: '+ Add' }).click(); await wait(400);
form = page.getByRole('dialog');
await form.getByLabel('Who *').fill('Plumber');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1200);
await page.goto(base + '/manual?sheet=zine'); await wait(1500);
const noteOnScreen = await note().isVisible();
// The PDF is made the way paper is (print media). The copy in the pictures folder is there to be looked at.
await page.emulateMedia({ media: 'print' }); await wait(300);
const zineOnPaper = await page.locator('[data-zine]').isVisible();
const zineBytes = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
writeFileSync(shots + '/trial-zine.pdf', zineBytes);
const zinePages = (zineBytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
say('with the trial line on the screen, the pocket zine is still one sheet: ' + zinePages + ' page(s)', noteOnScreen && zineOnPaper && zinePages === 1);
await page.emulateMedia({ media: null }); await wait(200);
await page.goto(here); await wait(1500);

const budget = page.locator('[data-budget]');
const add = async (what, cost) => {
  await budget.getByLabel('What the money is for').fill(what);
  await budget.getByLabel('Planned cost').fill(cost);
  await budget.getByRole('button', { name: 'Add' }).click(); await wait(700);
};
await add('Linen, 3 yd', '45');
await add('Buttons', '8.00');
let totals = (await page.locator('[data-budget-totals]').innerText()).replace(/\s+/g, ' ');
say('the budget adds up what is planned: ' + totals, /Planned \$53\.00/.test(totals) && /Spent so far \$0\.00/.test(totals) && /Left \$0\.00/.test(totals));
await budget.getByRole('button', { name: 'Mark paid' }).first().click(); await wait(300);
await budget.getByLabel('What Linen, 3 yd came to').fill('52');
await budget.getByRole('button', { name: 'Paid', exact: true }).click(); await wait(800);
totals = (await page.locator('[data-budget-totals]').innerText()).replace(/\s+/g, ' ');
say('paying more than planned shows it running over: ' + totals, /Spent so far \$52\.00/.test(totals) && /Over by \$7\.00/.test(totals) && /planned \$45\.00/.test(await budget.innerText()));
await page.screenshot({ path: shots + '/app-project-budget.png', fullPage: true });
// ---------- a prep reminder, made while the trial runs ----------
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
form = page.getByRole('dialog');
await form.getByLabel('Name *').fill('Sunday chicken');
await form.getByLabel(/^Ingredients/).fill('1 chicken');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
if (!(await page.locator('[data-section="prep"]').count())) { await page.getByText('Sunday chicken').first().click(); await wait(1200); }
const chicken = page.url();
const prep = page.locator('[data-section="prep"]');
await prep.getByRole('button', { name: 'Add' }).click(); await wait(400);
await page.getByRole('dialog').getByRole('button', { name: '+ Add a prep step' }).click();
await page.getByRole('dialog').getByLabel('What to do').fill('Thaw the chicken');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(900);
say('during the trial a prep reminder is kept, with nothing about taking it off', /Thaw the chicken/.test(await prep.innerText()) && (await page.locator('[data-prep-off]').count()) === 0);
await page.goto(here); await wait(1200);
await page.evaluate(() => window.lifeisDevice.saved());

// ---------- fifteen days later ----------
const moved = await page.evaluate(() => {
  for (const key of Object.keys(localStorage)) if (key.includes('trial_started')) { localStorage.setItem(key, JSON.stringify(new Date(Date.now() - 15 * 86400000).toISOString())); return key; }
  return null;
});
console.log('   (the trial is made to have begun 15 days ago: ' + moved + ')');
await page.reload(); await wait(2500);
say('after the trial the project is all still there to read: ' + (await note().getAttribute('data-access')), (await note().getAttribute('data-access')) === 'ended' && /Linen, 3 yd/.test(await text()) && /Buttons/.test(await text()) && /Finishing things still works/.test(await text()) && /your pantry are yours for good/.test(await text()));
await page.screenshot({ path: shots + '/app-trial-ended.png', fullPage: true });
// Finishing stays free: Mark paid on the other line works, and so does setting the project Finished.
await budget.getByRole('button', { name: 'Mark paid' }).first().click(); await wait(300);
await budget.getByLabel('What Buttons came to').fill('9');
await budget.getByRole('button', { name: 'Paid', exact: true }).click(); await wait(800);
say('after the trial Mark paid still works', /Spent so far \$61\.00/.test((await page.locator('[data-budget-totals]').innerText()).replace(/\s+/g, ' ')) && (await page.getByRole('dialog').count()) === 0);
await add('Zip', '4');
say('but adding to it is refused, in words, in one dialog with the unlock buttons', /free trial of Life Is has ended/.test(await budget.innerText()) && !/Zip/.test(await page.locator('[data-budget] ul').innerText()) && (await page.locator('[data-trial-ended]').count()) === 1 && (await page.locator('[data-trial-ended] [data-unlock-buttons]').count()) === 1);
await page.setViewportSize({ width: 412, height: 900 }); await wait(300);
await page.screenshot({ path: shots + '/trial-ended-dialog-412.png' });
await page.keyboard.press('Escape'); await wait(300);
say('the dialog closes', (await page.getByRole('dialog').count()) === 0);
await page.setViewportSize({ width: 400, height: 900 });
// An add button says so before any form opens.
await page.goto(base + '/calendar'); await wait(1500);
await page.getByRole('button', { name: /^\+ Add/ }).first().click(); await wait(500);
say('tapping + Add on the calendar opens the dialog, not a form', (await page.locator('[data-trial-ended]').count()) === 1 && (await page.getByLabel(/^What|^Title/).count()) === 0);
await page.keyboard.press('Escape'); await wait(300);
// Pages that stay free for good carry no trial note.
for (const free of ['/checkups', '/check-in', '/incident-log']) {
  await page.goto(base + free); await wait(1200);
  say(free + ' carries no trial note', (await page.locator('[data-access]').count()) === 0 && !/free trial/i.test(await text()));
}
await page.goto(base + '/prices'); await wait(1200);
say('after the trial, Prices says it has ended and the kitchen basics are yours for good', (await note().getAttribute('data-access')) === 'ended' && /kitchen basics are yours for good/.test(await text()) && !/your pantry are yours/.test(await text()));
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
form = page.getByRole('dialog');
await form.getByLabel('Name *').fill('Still free soup');
await form.getByLabel(/^Ingredients/).fill('3 leeks\n1 tbsp butter');
await form.getByLabel(/^Method/).fill('Slice the leeks.\n\nSoften them in the butter.');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
say('the kitchen still works as before', /Still free soup/.test(await text()));

// ---------- prep reminders after the trial: not changed, but never stuck on ----------
await page.goto(chicken); await wait(1500);
await prep.getByRole('button', { name: 'Change' }).click(); await wait(500);
say('changing prep reminders after the trial opens the short note', /Setting prep reminders is part of the unlock/.test(await page.locator('[role=dialog] [data-paid-note]').innerText()));
await page.keyboard.press('Escape'); await wait(400);
await page.screenshot({ path: shots + '/trial-prep-ended.png' });
await page.locator('[data-prep-off]').click(); await wait(900);
say('but they can always be taken off', !/Thaw the chicken/.test(await prep.innerText()) && (await page.locator('[data-prep-off]').count()) === 0);
await page.reload(); await wait(2000);
say('and they stay off', !/Thaw the chicken/.test(await prep.innerText()));
await page.goto(base + '/recipes'); await wait(1200);

// ---------- cooking mode after the trial: part of the unlock, said in words, and checked only when it opens ----------
await page.setViewportSize({ width: 375, height: 812 });
await page.getByText('Still free soup').first().click(); await wait(1200);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
const gate = page.locator('[role=dialog] [data-paid-note]');
say('cooking mode after the trial opens a short note, not the cooking screen', (await gate.isVisible()) && (await page.locator('[data-cooking]').count()) === 0);
say('the note says it is part of the unlock, the trial has ended, and nothing is lost', /Cooking mode is part of the unlock\. Your trial has ended\. Everything you entered is still here\./.test(await gate.innerText()) && (await gate.locator('[data-unlock-buttons]').count()) === 1);
await page.screenshot({ path: shots + '/trial-cooking-note.png' });
await page.keyboard.press('Escape'); await wait(500);
say('closing the note leaves the recipe as it was', /Still free soup/.test(await text()));
await page.setViewportSize({ width: 400, height: 900 });
await page.goto(base + '/manual'); await wait(1500);
say('after the trial the house manual can still be read', /Who to call/.test(await text()));
await page.getByRole('region', { name: 'Who to call' }).getByRole('button', { name: '+ Add' }).click(); await wait(400);
form = page.getByRole('dialog');
say('but adding to it opens the unlock dialog first, with no form', /free trial has ended/.test(await page.getByRole('dialog').innerText()) && (await page.getByLabel('Who *').count()) === 0);
await page.keyboard.press('Escape'); await wait(300);
await page.goto(base + '/settings/data'); await wait(1500);
const card = page.locator('[data-access]').filter({ hasText: 'Unlock' }).first();
say('settings say plainly where things stand', (await card.getAttribute('data-access')) === 'ended' && /You can still read what you added/.test(await card.innerText()) && /free for good/i.test(await card.innerText()));
say('and a backup can still be made', await page.getByRole('button', { name: 'Make a backup' }).isVisible());
// ---------- what's new after an update, on the phone: a note with a new name is the next release ----------
await page.setViewportSize({ width: 375, height: 812 });
await page.goto(base + '/'); await wait(1800);
say("someone new was never shown what's new", (await page.locator('[data-whats-new]').count()) === 0);
let renamed = 0;
await page.route('**/assets/*.js', async (route) => {
  const answer = await route.fetch(); const code = await answer.text();
  if (/2027-01/.test(code)) renamed += 1;
  await route.fulfill({ response: answer, body: code.replaceAll('2027-01', '2099-01') });
});
await page.goto(base + '/'); await wait(2500);
const fresh = page.locator('[data-whats-new]');
say("after an update what's new shows, and says these are part of the unlock", renamed > 0 && await fresh.isVisible() && /part of the unlock/.test(await fresh.innerText()));
await page.screenshot({ path: `${shots}/whats-new-phone.png` });
await fresh.getByRole('button', { name: 'Got it' }).click(); await wait();
await page.goto(base + '/'); await wait(2000);
say('and only once', (await fresh.count()) === 0);
await page.unroute('**/assets/*.js');

// ---------- unlocking from the note itself: cooking mode then opens ----------
await page.goto(base + '/recipes'); await wait(1200);
await page.getByText('Still free soup').first().click(); await wait(1200);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
await page.locator('[role=dialog] [data-paid-note]').getByRole('button', { name: 'Unlock Life Is' }).click(); await wait(2000);
say('buying from the note says it went through', /Your purchase went through/.test(await page.locator('[data-unlocked-said]').innerText()));
await page.goto(base + '/recipes'); await wait(1200);
await page.getByText('Still free soup').first().click(); await wait(1200);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
say('after Unlock, cooking mode opens', await page.locator('[data-cooking]').isVisible() && (await page.locator('[role=dialog] [data-paid-note]').count()) === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();
/** Now-and-then tools sit behind More: open it (once) before using one. */
async function openMore(p = page) {
  const more = p.getByRole('button', { name: 'More', exact: true });
  if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') { await more.first().click(); await p.waitForTimeout(250); }
}
