/** Sentences Life Is itself writes are found in the Spanish lists, holes and all; what a person wrote is left alone. */
import { beforeAll, expect, it, vi } from 'vitest';

type Lang = { said: (english: unknown) => unknown };
let lang: Lang;
beforeAll(async () => {
  vi.stubGlobal('window', { localStorage: { getItem: () => 'es' } });
  // @ts-expect-error plain JavaScript, from the pages
  lang = await import('../../frontend/src/lang.js') as Lang;
});

it('says an error in Spanish, with the value kept', () => {
  expect(lang.said('That password is wrong')).not.toBe('That password is wrong');
  const wait = String(lang.said('Too many failed attempts. Try again in 30 seconds.'));
  expect(wait).toContain('30');
  expect(wait).not.toContain('attempts');
});

it('leaves a sentence nobody listed as it is, and anything that is not words', () => {
  expect(lang.said('A sentence nobody ever listed, about a walrus')).toBe('A sentence nobody ever listed, about a walrus');
  expect(lang.said(null)).toBe(null);
  expect(lang.said(undefined)).toBe(undefined);
});
