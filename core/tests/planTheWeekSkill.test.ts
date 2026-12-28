/**
 * The Claude skill people can add (docs/skills/life-is-plan-the-week/SKILL.md, a zip on the website): the tools and boxes it
 * names must be real, it must add and never change or remove, and it must keep to what Claude accepts in a skill's heading.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { CONNECTOR_SECTIONS, connectionTools, type SectionId } from '../src/connector.ts';

const NAME = 'life-is-plan-the-week';
const words = readFileSync(fileURLToPath(new URL(`../../docs/skills/${NAME}/SKILL.md`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const [, heading, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(words)!;
const every = connectionTools({ sections: CONNECTOR_SECTIONS.map((s) => s.id), may_add: true, may_edit: true, may_remove: true, may_change_pantry: true });
const named = [...new Set([...body!.matchAll(/`((?:get|find|add|change|remove|check|uncheck|mark)_[a-z_]+)`/g)].map((m) => m[1]!))];
const toolsWith = (sections: SectionId[], may_add: boolean) => connectionTools({ sections, may_add }).map((t) => t.name);

it('has a heading Claude accepts', () => {
  const lines = heading!.split('\n');
  expect(lines.map((l) => l.split(':')[0])).toEqual(['name', 'description']);
  expect(lines[0]).toBe(`name: ${NAME}`);
  const description = lines[1]!.slice('description: '.length);
  expect(description.length).toBeLessThanOrEqual(1024);
  // A colon and a space, or an angle bracket, would break the heading.
  expect(description).not.toMatch(/: |[<>]/);
});

it('names real tools, and only ones that look or add', () => {
  expect(named.length).toBeGreaterThan(5);
  for (const name of named) {
    const tool = every.find((t) => t.name === name);
    expect(tool, name).toBeDefined();
    expect(tool!.annotations.readOnlyHint || name.startsWith('add_'), name).toBe(true);
  }
});

it('says the right boxes', () => {
  const kitchenOnly = toolsWith(['kitchen'], false);
  for (const name of ['get_pantry', 'find_recipes', 'get_meals', 'get_grocery_list']) expect(kitchenOnly).toContain(name);
  const adding = named.filter((n) => n.startsWith('add_'));
  expect(adding.sort()).toEqual(['add_groceries', 'add_meals']);
  for (const name of adding) { expect(kitchenOnly).not.toContain(name); expect(toolsWith(['kitchen'], true)).toContain(name); }
  // Calendar is a help, not a need: it is the only other section used.
  for (const name of named) expect(toolsWith(['kitchen', 'calendar'], true), name).toContain(name);
});

it('gives each tool only what that tool takes', () => {
  const takes = (name: string) => JSON.stringify(every.find((t) => t.name === name)!.inputSchema);
  for (const key of ['from', 'days']) expect(takes('get_meals')).toContain(`"${key}"`);
  expect(takes('find_recipes')).toContain('"go_to_only"');
  for (const key of ['recipe', 'title', 'servings']) expect(takes('add_meals')).toContain(`"${key}"`);
});

it('asks about allergies while the connection does not share them', () => {
  expect(every.some((t) => /allerg/i.test(t.name + t.description))).toBe(false);
  expect(body).toContain('Ask this every time');
});

it('has no long dashes', () => expect(words).not.toMatch(/[\u2013\u2014]/));
