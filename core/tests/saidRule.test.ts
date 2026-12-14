/** How a holiday finds its day, in Spanish. */
import { beforeAll, expect, it, vi } from 'vitest';

let saidRule: (words: string) => string;
beforeAll(async () => {
  vi.stubGlobal('window', { localStorage: { getItem: () => 'es' } });
  // @ts-expect-error plain JavaScript, from the pages
  ({ saidRule } = await import('../../frontend/src/saidLines.js'));
});

it('says every kind of rule in Spanish', () => {
  const lines = ['July 4', 'Fourth Thursday of November', 'Last Monday of May, every 5 years', 'The first Tuesday on or after November 2', 'Day 15 of Second Month on the Chinese calendar', 'Set each year'].map(saidRule);
  expect(lines).toEqual(['4 de julio', 'Cuarto jueves de noviembre', 'Último lunes de mayo, cada 5 años', 'El primer martes a partir del 2 de noviembre', 'Día 15 del segundo mes del calendario chino', 'Se elige cada año']);
});
