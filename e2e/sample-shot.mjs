// Takes a full-page picture of the Groceries page at 375px wide, light theme, on a throwaway demo.
// node e2e/sample-shot.mjs <before|after>   (starts its own demo Life Is on a free port, like run.mjs)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2] ?? 'after';
const port = await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const data = mkdtempSync(path.join(tmpdir(), 'lifeis-shot-'));
const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, stdio: 'ignore',
  env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: 'frontend/dist', DEMO_MODE: '1', DEMO_PASSWORD: 'a-demo-password-for-walk-throughs' } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 300; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
try {
  const browser = await chromium.launch({ ...browserChoice, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  await page.goto(base + '/'); await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.waitForSelector('main'); await page.waitForTimeout(800);
  if (await page.getByRole('dialog').isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await page.goto(base + '/groceries'); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(800);
  console.log('sideways scroll:', await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1));
  mkdirSync(path.join(root, 'e2e', 'shots'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'e2e', 'shots', `targets-sample-${which}.png`), fullPage: true });
  await browser.close();
} finally { server.kill(); await new Promise((r) => setTimeout(r, 500)); rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
