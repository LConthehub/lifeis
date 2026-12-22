/** The ticker: off until a person turns it on, and short lines from only what it is handed. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import type { PlannedMeal } from '../src/kitchenTypes.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import type { Coming } from '../src/prep.ts';
import { lowLine, mealWhen, nextMeal, ticker, tickerLines } from '../src/ticker.ts';
import { memoryDb } from './memoryDb.ts';

const meal = (extra: Partial<PlannedMeal>): PlannedMeal => ({
  id: 1, owner_id: 1, day: '2046-03-05', meal: 'dinner', meal_name_id: null, meal_name: null, any_time: false, leftover: false, leftover_id: null,
  note: null, recipe_id: null, title: 'Turkey and mash', servings: null, cooked_on: null, created_at: '', recipe_title: null, recipe_servings: null, ...extra,
});
const step = (extra: Partial<Coming>): Coming => ({
  key: 'k', meal_id: 1, meal_day: '2046-03-06', meal: 'dinner', what: 'Stew', eat_time: '18:00', words: 'Marinate the beef', remind: true, source: 'recipe',
  due_day: '2046-03-05', due_time: '20:00', label: 'tonight 8 pm', ...extra,
});
const facts = (extra = {}) => ({ today: '2046-03-05', time: '09:00', meals: [], prep: [], low: [], ...extra });
const all = { meals: true, reminders: true, pantry: true };

let db: Db;
beforeEach(async () => { db = memoryDb(); expect(await migrate(db)).toBe(LATEST); });

it('is off for everyone, with the tip not yet dealt with, until they say', async () => {
  const id = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('a', 'x', 'adult', 'now')")).lastId;
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('b', 'x', 'adult', 'now')")).lastId;
  expect(await ticker(db, id).state()).toEqual({ on: false, tip_done: false, say: true });
  expect(await ticker(db, id).set({ tip_done: true })).toEqual({ on: false, tip_done: true, say: true });
  expect(await ticker(db, other).set({ on: true })).toEqual({ on: true, tip_done: true, say: true });
  expect(await ticker(db, id).state()).toEqual({ on: false, tip_done: true, say: true });
  expect(await ticker(db, other).set({ on: false })).toEqual({ on: false, tip_done: true, say: true });
});

it('words the next meal by when it is', () => {
  expect(mealWhen(meal({}), '2046-03-05')).toBe('Dinner tonight');
  expect(mealWhen(meal({ meal: 'lunch' }), '2046-03-05')).toBe('Lunch today');
  expect(mealWhen(meal({ day: '2046-03-06' }), '2046-03-05')).toBe('Dinner tomorrow');
  expect(mealWhen(meal({ day: '2046-03-08' }), '2046-03-05')).toBe('Thursday, dinner');
});

it('picks the first meal that is not cooked and not over', () => {
  const list = [meal({ id: 1, meal: 'breakfast', title: 'Eggs' }), meal({ id: 2, cooked_on: '2046-03-05', title: 'Soup', meal: 'lunch' }), meal({ id: 3, day: '2046-03-06', title: 'Pie' }), meal({ id: 4 })];
  expect(nextMeal(list, '2046-03-05', '09:00')?.id).toBe(1);
  expect(nextMeal(list, '2046-03-05', '12:00')?.id).toBe(4);
  expect(nextMeal(list, '2046-03-05', '22:00')?.id).toBe(3);
  expect(nextMeal([], '2046-03-05', '09:00')).toBeNull();
});

it('names a few low foods and counts the rest', () => {
  expect(lowLine([])).toBeNull();
  expect(lowLine(['Eggs'])).toBe('Running low: Eggs');
  expect(lowLine(['Eggs', 'Milk', 'Flour'])).toBe('Running low: Eggs, Milk and Flour');
  expect(lowLine(['a', 'b', 'c', 'd', 'e'])).toBe('Running low: a, b, c and 2 more');
});

it('makes the lines in order, and none when there is nothing', () => {
  const lines = tickerLines(facts({ meals: [meal({})], prep: [step({})], low: ['Eggs'] }), all);
  expect(lines).toEqual(['Dinner tonight: Turkey and mash', 'Marinate the beef: tonight 8 pm', 'Running low: Eggs']);
  expect(tickerLines(facts(), all)).toEqual([]);
  expect(tickerLines(facts({ prep: [step({ remind: false })] }), all)).toEqual([]);
});

it('uses only the parts it may reach', () => {
  const given = facts({ meals: [meal({})], prep: [step({})], low: ['Eggs'] });
  expect(tickerLines(given, { meals: false, reminders: false, pantry: true })).toEqual(['Running low: Eggs']);
  expect(tickerLines(given, { meals: false, reminders: false, pantry: false })).toEqual([]);
});

it('says what each thing is until the person turns that off, and then names nothing', async () => {
  const id = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('c', 'x', 'adult', 'now')")).lastId;
  expect((await ticker(db, id).state()).say).toBe(true);
  expect(await ticker(db, id).set({ say: false })).toEqual({ on: false, tip_done: false, say: false });
  expect((await ticker(db, id).set({ on: true })).say).toBe(false);
  const lines = tickerLines(facts({ meals: [meal({})], prep: [step({}), step({ key: 'j' })], low: ['Eggs', 'Milk', 'Eggs'], say: false }), all);
  expect(lines).toEqual(['Dinner tonight: on the plan', '2 things to get ready', '2 running low']);
  expect(lines.join(' ')).not.toMatch(/Turkey|Marinate|Eggs|Milk/);
  expect(tickerLines(facts({ prep: [step({})], low: ['Eggs'], say: false }), all)).toEqual(['1 thing to get ready', '1 running low']);
  expect(tickerLines(facts({ say: false }), all)).toEqual([]);
});
