/** Sentences Life Is itself writes are found in the Spanish lists, holes and all; what a person wrote is left alone. */
import { beforeAll, expect, it, vi } from 'vitest';

type Lang = { tIn: (m: string, e: string) => string; said: (english: unknown) => unknown; saidDate: (english: unknown) => unknown };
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

it('writes a short date in the chosen language, and leaves anything else in a hole alone', () => {
  expect(lang.said('Was due Dec 3')).toBe('Era para el 3 dic');
  expect(lang.said('Past due since Nov 17')).toBe('Vencido desde el 17 nov');
  expect(lang.said('was due Dec 3, 2025')).toBe('era para el 3 dic 2025');
  expect(lang.said('Past due since Feb 29')).toBe('Vencido desde el 29 feb');
  expect(lang.said('Was due Feb 30')).toBe('Era para el Feb 30');
  expect(lang.said('Was due last Tuesday')).toBe('Era para el last Tuesday');
});

it('turns the date of a lease or a trip into words, with a weekday and a long month when it came that way', () => {
  expect(lang.saidDate('Dec 3')).toBe('3 dic');
  expect(lang.saidDate('Thu, December 3')).toBe('jue, 3 de diciembre');
  expect(lang.saidDate('Thursday, December 3')).toBe('jueves, 3 de diciembre');
  expect(lang.saidDate('Dec 3, 2026')).toBe('3 dic 2026');
  expect(lang.saidDate('Costco')).toBe('Costco');
});

it('says a few sentences with the right words for one and for many', () => {
  expect(lang.said('untouched for 3 weeks')).toBe('sin tocar hace 3 semanas');
  expect(lang.said('untouched for 2 months')).toBe('sin tocar hace 2 meses');
  expect(lang.said('due in 1 day')).toBe('vence en 1 día');
  expect(lang.said('due in 3 days')).toBe('vence en 3 días');
  expect(lang.said('due in 300 miles')).toBe('vence en 300 millas');
  expect(lang.said('1 day left')).toBe('queda 1 día');
  expect(lang.said('4 days left')).toBe('quedan 4 días');
  expect(lang.said('use by this day')).toBe('usar este día');
  expect(lang.said('day 1 of 12')).toBe('día 1 de 12');
  expect(lang.said('Past its 5,000 miles')).toBe('Pasó 5,000 millas');
});

it('keeps a name that was typed as it was typed, inside a sentence', () => {
  expect(lang.said('Warranty: Television')).toBe('Garantía: Television');
  expect(lang.said('Checkup: Dentist (Dec 3)')).toBe('Chequeo: Dentist (Dec 3)');
  expect(lang.said('Time to start planning Fourth of July')).toBe('Es hora de empezar a planear Fourth of July');
});

it('says what a service is sent, with the address kept', () => {
  const sent = String(lang.said('Sends to hooks.example.com: which part of Life Is changed, whether something was added, changed or deleted, its number, and when. Never names, notes or amounts. The one exception is a reminder that a chore is due or food is low: it has the name, and the due day or amount left. Never money.'));
  expect(sent).toContain('hooks.example.com');
  expect(sent).toContain('Nunca dinero.');
  expect(sent).not.toContain('Never');
});

it('says the setup summary and the clear-examples message, keeping a typed title as typed', async () => {
  const lines = await import(/* @vite-ignore */ String('../../frontend/src/saidLines.js')) as { saidSetup: (t: string) => string; saidCleared: (t: string) => string };
  expect(lines.saidSetup('You’re set up with 2 pets and 14 upkeep jobs, and the parts you asked for are showing.')).toBe('Todo listo con 2 mascotas y 14 tareas de mantenimiento, y las partes que pediste ya se ven.');
  expect(lines.saidSetup('You’re set up, and the parts you asked for are showing.')).toBe('Todo listo, y las partes que pediste ya se ven.');
  expect(lines.saidCleared('Cleared the examples: 1 recipe, 2 dinners and 1 thing. Kept “Soup is good” because you have changed it.')).toBe('Ejemplos borrados: 1 receta, 2 cenas y 1 cosa. Se conservó “Soup is good” porque lo cambiaste.');
  expect(lines.saidCleared('Nothing was cleared.')).toBe('No se borró nada.');
  expect(lines.saidSetup('Something else entirely')).toBe('Something else entirely');
});

it('says weather words only where they mean weather', () => {
  expect(lang.tIn('weather', 'Clear')).toBe('Despejado');
  expect(lang.tIn('weather', 'Thunderstorm')).toBe('Tormenta');
});
