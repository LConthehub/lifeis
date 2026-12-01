/**
 * Every shortcut opens a real page. The installed web app's shortcuts (frontend/public/manifest.json) are checked
 * against the pages' own routes in App.jsx, and the phone app's own (frontend/android/.../res/xml/shortcuts.xml) against
 * the short requests Life Is knows (core/src/actions.ts) and the address the pages open them at. Nothing here edits the
 * Android project: it only reads it.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ACTION_LIST } from '../src/index.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The addresses the pages answer to, as patterns: "/things/:id" matches "/things/7". "*" (anything else) is left out on purpose. */
const routes = [...read('frontend/src/App.jsx').matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]!).filter((p) => p !== '*');
const opens = (address: string) => routes.some((p) => new RegExp(`^${p.replace(/:[A-Za-z]+/g, '[^/]+')}$`).test(address));

it('every shortcut in the installed web app opens a real page, and not the front page by mistake', () => {
  const manifest = JSON.parse(read('frontend/public/manifest.json')) as { start_url: string; shortcuts: { name: string; url: string }[] };
  expect(manifest.shortcuts.length).toBeGreaterThan(0);
  for (const shortcut of manifest.shortcuts) {
    expect(opens(shortcut.url), `${shortcut.name} opens ${shortcut.url}`).toBe(true);
    expect(shortcut.url, `${shortcut.name} should not open the front page`).not.toBe(manifest.start_url);
  }
  // "Recipes" opens the recipes (it opened the front page).
  expect(manifest.shortcuts.find((s) => s.name === 'Recipes')?.url).toBe('/recipes');
  // No two shortcuts open the same page.
  expect(new Set(manifest.shortcuts.map((s) => s.url)).size).toBe(manifest.shortcuts.length);
});

it('every shortcut in the phone app names a short request Life Is has, at an address the pages open', () => {
  const xml = read('frontend/android/app/src/main/res/xml/shortcuts.xml');
  const links = [...xml.matchAll(/android:data="living\.lifeis\.app:\/\/do\/([a-z-]+)"/g)].map((m) => m[1]!);
  expect(links.length).toBeGreaterThan(0);
  const known = new Set(ACTION_LIST.map((a) => a.id));
  for (const id of links) {
    expect(known.has(id), `the phone shortcut "${id}" is a request Life Is knows`).toBe(true);
    expect(opens(`/do/${id}`), `/do/${id} is a page`).toBe(true);
    expect(`/do/${id}`).toMatch(/^\/do\/[a-z-]{1,40}$/); // the app's own link reader (device/main.jsx) accepts it
  }
  expect(new Set(links).size).toBe(links.length);
  // The app answers to those links: its address is the one the shortcuts use.
  const manifestXml = read('frontend/android/app/src/main/AndroidManifest.xml');
  expect(manifestXml).toMatch(/android:host="do"/);
  expect(manifestXml).toMatch(/android\.app\.shortcuts/);
});
