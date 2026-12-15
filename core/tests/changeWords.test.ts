/** A kid or helper never sees a button that adds, edits or deletes, whatever language the app is in. */
import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, from the pages
import { changeTest } from '../../frontend/src/components/changeWords.js';

type Words = Record<string, string | Record<string, string>>;
const folder = new URL('../../frontend/src/lang/', import.meta.url);
async function spanish(): Promise<Words> {
  const files = ['es.js', ...readdirSync(new URL('es/', folder)).map((name) => `es/${name}`)];
  return Object.assign({}, ...await Promise.all(files.map(async (file) => (await import(new URL(file, folder).href)).default as Words)));
}

it('finds the controls that change something in English and in Spanish', async () => {
  const english = changeTest(undefined) as (text: string) => boolean;
  const theirs = changeTest(await spanish()) as (text: string) => boolean;
  for (const text of ['Add', '+ New', ' Edit ', 'Delete', 'Remove Milk', 'Share']) expect(english(text), text).toBe(true);
  for (const text of ['Agregar', 'Editar', 'Borrar', 'Quitar', 'Delete']) expect(theirs(text), text).toBe(true);
  for (const text of ['Done', 'Close', 'Search', 'Address']) expect(english(text), text).toBe(false);
  for (const text of ['Listo', 'Cerrar', 'Buscar', 'Atrás', 'Siguiente', 'Quitar filtros']) expect(theirs(text), text).toBe(false);
});

it('hides nothing in Spanish that stays in English, apart from words that mean the same', async () => {
  const words = await spanish();
  const english = changeTest(undefined) as (text: string) => boolean;
  const theirs = changeTest(words) as (text: string) => boolean;
  const extra = Object.entries(words).filter(([key, value]) => !english(key) && typeof value === 'string' && theirs(value))
    .filter(([key]) => !/^(Take |Unpin |Really delete|Put |Entry$|Check-out$)/.test(key)) // these change something too; the last two share a word with Move-in and Move-out, on pages for adults
    .map(([key, value]) => `${key} = ${String(value)}`);
  expect(extra).toEqual([]);
});
