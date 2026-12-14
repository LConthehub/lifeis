/** How a holiday finds its day, in Spanish. */
import { beforeAll, expect, it, vi } from 'vitest';

let saidRule: (words: string) => string;
beforeAll(async () => {
  vi.stubGlobal('window', { localStorage: { getItem: () => 'es' } });
  // @ts-expect-error plain JavaScript, from the pages
  ({ saidRule } = await import('../../frontend/src/saidLines.js'));
});

it('says every kind of rule in Spanish', () => {
  const lines = ['July 4', 'Fourth Thursday of November', 'Last Monday of May, every 5 years', 'The first Tuesday on or after November 2', 'Day 15 of Second Month on the Chinese calendar', 'Set each year', 'Third Sunday of December', 'First Monday of September'].map(saidRule);
  expect(lines).toEqual(['4 de julio', 'Cuarto jueves de noviembre', 'Último lunes de mayo, cada 5 años', 'El primer martes a partir del 2 de noviembre', 'Día 15 del segundo mes del calendario chino', 'Se elige cada año', 'Tercer domingo de diciembre', 'Primer lunes de septiembre']);
});

it('says a holiday card, a countdown step, an allergy check and a ticker line in Spanish', async () => {
  // @ts-expect-error plain JavaScript, from the pages
  const lines = await import('../../frontend/src/saidLines.js');
  expect(lines.saidNext('Everything is ready')).toBe('Todo está listo');
  expect(lines.saidNext('3 things left on the checklist')).toBe('3 cosas pendientes en la lista');
  expect(lines.saidNext('1 decoration to put up')).toBe('1 decoración por poner');
  expect(lines.saidNext("When is next year's Open House?")).toBe('¿Qué día es Open House el año que viene?');
  expect(lines.saidNext('Start cooking Chili: tomorrow morning 7 am')).toBe('Empieza a cocinar Chili: mañana por la mañana, 7 a. m.');
  expect(lines.saidWhen('tonight 8 pm')).toBe('esta noche, 8 p. m.');
  expect(lines.saidCheck('Checked on Dec 9: found milk (dairy)')).toMatch(/^Revisado el .+: se encontró milk \(lácteos\)$/);
  expect(lines.saidTicker('Dinner tonight: Soup')).toBe('Cena de esta noche: Soup');
  expect(lines.saidTicker('Running low: eggs, milk and flour')).toBe('Se está acabando: eggs, milk y flour');
  expect(lines.saidSavings('$4 off in March, July and November')).toBe('$4 de descuento en marzo, julio y noviembre');
  expect(lines.saidTripWords('You bring 20 and have 10: 10 short.')).toBe('Llevas 20 y tienes 10: faltan 10.');
});
