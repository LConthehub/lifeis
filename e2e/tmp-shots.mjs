import { chromium } from 'playwright-core';
import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { browserChoice } from './browser.mjs';
const b = await chromium.launch({ ...browserChoice, headless: true });
const at = (f) => pathToFileURL(path.resolve('docs/site', f)).href;
for (const [n, w, h, scheme, full, f] of [['phone-top',375,812,'light',false,'things-to-ask.html'],['ipad-land',1180,820,'light',false,'things-to-ask.html'],['phone-dark',375,812,'dark',true,'things-to-ask.html'],['guide',820,1180,'light',true,'docs/ai-app.html'],['meal',375,500,'light',false,'meal-prompt.html']]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 })).newPage();
  await p.goto(at(f)); await p.waitForTimeout(300); await p.screenshot({ path: `e2e/shots/site-things-to-ask-${n}.png`, fullPage: full });
}
await b.close();
