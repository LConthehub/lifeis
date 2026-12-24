/**
 * The website's "Things to ask" page (docs/site-src/things-to-ask.html): each request must work with the boxes it names.
 * A request says its boxes in data-boxes and the connection's tools it relies on in data-tools.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { CONNECTOR_SECTIONS, EDIT_TICK, connectionTools, type SectionId } from '../src/connector.ts';

const html = readFileSync(fileURLToPath(new URL('../../docs/site-src/things-to-ask.html', import.meta.url)), 'utf8');
/** The boxes that are not a section, by the page's short names, with the words Settings uses. */
const TICKS: Record<string, string> = { add: 'It may add things', edit: EDIT_TICK, pantry: 'It may change pantry amounts' };
const title = (box: string) => CONNECTOR_SECTIONS.find((s) => s.id === box)?.title ?? TICKS[box];

const cards = [...html.matchAll(/<article class="card" id="([^"]+)" data-boxes="([^"]+)" data-tools="([^"]+)">([\s\S]*?)<\/article>/g)]
  .map((m) => ({ id: m[1]!, boxes: m[2]!.split(' '), tools: m[3]!.split(' '), body: m[4]! }));
/** The tools a connection has with exactly these boxes checked. */
const toolsWith = (boxes: string[]) => connectionTools({
  sections: boxes.filter((b) => !(b in TICKS)) as SectionId[],
  may_add: boxes.includes('add'), may_edit: boxes.includes('edit'), may_change_pantry: boxes.includes('pantry'),
}).map((t) => t.name);

it('has requests, each with an id of its own and words to copy', () => {
  expect(cards.length).toBeGreaterThanOrEqual(15);
  expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  for (const c of cards) expect(/<p class="ask">[^<]*\S/.test(c.body) || /<p class="ask"><u>/.test(c.body), c.id).toBe(true);
});

it('names boxes that are enough for every tool a request uses, and none for nothing', () => {
  for (const c of cards) {
    const has = toolsWith(c.boxes);
    for (const tool of c.tools) expect(has, `${c.id} needs ${tool}`).toContain(tool);
    for (const box of c.boxes) {
      const without = toolsWith(c.boxes.filter((b) => b !== box));
      expect(c.tools.some((tool) => !without.includes(tool)), `${c.id} does not need "${box}"`).toBe(true);
    }
  }
});

it('says each box the way Settings does', () => {
  for (const c of cards) {
    const shown = [...c.body.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
    expect(shown, c.id).toEqual(c.boxes.map(title));
  }
});

it('keeps "Only looking" to requests that only read, and uses no tool that removes', () => {
  const looking = /aria-labelledby="looking"([\s\S]*?)<\/section>/.exec(html)![1]!;
  const every = connectionTools({ sections: CONNECTOR_SECTIONS.map((s) => s.id), may_add: true, may_edit: true, may_remove: true, may_change_pantry: true });
  const reads = every.filter((t) => t.annotations.readOnlyHint).map((t) => t.name);
  const removes = every.filter((t) => t.annotations.destructiveHint).map((t) => t.name);
  const inside = cards.filter((c) => looking.includes(`id="${c.id}"`));
  expect(inside.length).toBeGreaterThan(0);
  for (const c of inside) for (const tool of c.tools) expect(reads, c.id).toContain(tool);
  for (const c of cards) for (const tool of c.tools) expect(removes, c.id).not.toContain(tool);
});
