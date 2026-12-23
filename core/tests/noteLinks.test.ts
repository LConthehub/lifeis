// Web addresses in notes become links (frontend/src/noteLinks.js), and only those.
import { expect, it } from 'vitest';

type Part = { text: string; href?: string };
const { noteParts } = (await import('../../frontend/src/noteLinks.js' as string)) as { noteParts: (words: unknown) => Part[] };
const links = (words: string) => noteParts(words).filter((p) => p.href).map((p) => p.href);

it('finds an address in the middle of a note and keeps every other character', () => {
  const note = 'Full plan:\nhttps://example.com/plan/SjWD?x=1#top\nAdded by helper';
  expect(noteParts(note)).toEqual([
    { text: 'Full plan:\n' },
    { text: 'https://example.com/plan/SjWD?x=1#top', href: 'https://example.com/plan/SjWD?x=1#top' },
    { text: '\nAdded by helper' },
  ]);
  expect(noteParts(note).map((p) => p.text).join('')).toBe(note);
});

it('leaves what closes the sentence out of the address', () => {
  expect(links('See https://example.com/a.')).toEqual(['https://example.com/a']);
  expect(links('(see https://example.com/a), then http://example.org/b!')).toEqual(['https://example.com/a', 'http://example.org/b']);
  expect(links('Is it "https://example.com/a"? Or https://example.com/b...')).toEqual(['https://example.com/a', 'https://example.com/b']);
  expect(links('<https://example.com/a>')).toEqual(['https://example.com/a']);
});

it('keeps a bracket that belongs to the address', () => {
  expect(links('https://example.com/wiki/Pin_(sewing)')).toEqual(['https://example.com/wiki/Pin_(sewing)']);
  expect(links('(https://example.com/wiki/Pin_(sewing))')).toEqual(['https://example.com/wiki/Pin_(sewing)']);
});

it('makes a link of nothing else', () => {
  for (const words of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/hosts', 'ftp://example.com/x', 'lifeis.living', 'www.example.com', 'https://', 'http://.', 'xhttps://example.com', 'me@example.com']) expect(links(words)).toEqual([]);
  expect(noteParts('<b>bold</b> <a href="https://example.com/a">x</a>').filter((p) => p.href)).toEqual([{ text: 'https://example.com/a', href: 'https://example.com/a' }]);
});

it('takes an empty note', () => {
  expect(noteParts('')).toEqual([]);
  expect(noteParts(null)).toEqual([]);
  expect(noteParts(undefined)).toEqual([]);
});
