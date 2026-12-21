/** Catching made-up answers: the checker by itself, then long casual chats, which is where made-up things crept in. */
import { beforeEach, expect, it } from 'vitest';
import { checkAnswer, type Looked } from '../src/answerCheck.ts';
import { assistant, type Answer, type ChatTurn } from '../src/assistant.ts';
import type { Fetcher, Sealer } from '../src/connections.ts';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { media } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

const looked: Looked[] = [
  { where: 'Pantry', returned: { pantry: [{ name: 'eggs', amount: '6' }, { name: 'Peanut butter' }, { name: 'brown rice' }] } },
  { where: 'Recipes', returned: { recipes: [{ title: 'Omelette', ingredients: ['3 eggs', '1/4 cup milk'] }, { title: "Nana's Tomato Soup" }] } },
  { where: 'Media', returned: { media: [{ type: 'film', title: 'The Iron Giant', year: 1999, lists: ['To watch'] }] } },
];
const records = (text: string, question = 'What now?') => checkAnswer([{ from: 'records', text }], looked, question).doubts;

it('passes what was really looked up, however casually it is written', () => {
  for (const fine of [
    'You have **6 eggs** and **peanut butter**.',
    'Make the **Omelette** tonight, or **Nana\u2019s tomato soup**.',
    'You have **eggs and brown rice**.',
    '**Tonight:** the **Omelette**. You\u2019re all set for Tuesday.',
    '- eggs (6)\n- Peanut butter\n- brown rice',
    'On your **To watch** list: "The Iron Giant" (1999).',
    'Oh nice, you could watch The Iron Giant with it.',
    'Your **Iron Giant** is ready whenever. I hope Friday is a good one.',
    'You have **milk** in the Omelette ingredients.',
  ]) expect([fine, records(fine)]).toEqual([fine, { names: [], claim: false }]);
});

it('reports a name that was never looked up, in bold, in quotes, in a list or only capitalized', () => {
  expect(records('Try **Lasagne** tonight.').names).toEqual(['Lasagne']);
  expect(records('Your "Blade Runner" is waiting.').names).toEqual(['Blade Runner']);
  expect(records('- eggs\n- sour cream').names).toEqual(['sour cream']);
  expect(records('You could watch Spirited Away after.').names).toEqual(['Spirited Away']);
  // A longer name that only holds a real one is not that one.
  expect(records('Make the **Chocolate Omelette Cake**.').names).toEqual(['Chocolate Omelette Cake']);
  // One real and one made up in the same bold.
  expect(records('Use **eggs and saffron**.').names).toEqual(['eggs and saffron']);
});

it('lets an answer repeat a name from the question only to say it is not there', () => {
  expect(records("No, **Alien** isn't in your films.", 'Do I have Alien?').names).toEqual([]);
  expect(records('Yes, you have **Alien**.', 'Do I have Alien?').names).toEqual(['Alien']);
});

it('reports a general idea that talks about their things, but not an if', () => {
  const general = (text: string) => checkAnswer([{ from: 'general', text }], looked, 'q').doubts.claim;
  expect(general('You have basil, so add that.')).toBe(true);
  expect(general('There is a jar in your pantry.')).toBe(true);
  expect(general("It's on your To watch list.")).toBe(true);
  expect(general('If you have basil, add it.')).toBe(false);
  expect(general('**Basil** goes well with tomato. Try Fresh Mozzarella too.')).toBe(false);
});

it('names where a records answer came from', () => {
  expect(checkAnswer([{ from: 'records', text: '**Omelette** uses your **peanut butter**? No, your **eggs**.' }], looked, 'q').sources)
    .toEqual([{ where: 'Recipes', names: ['Omelette'] }, { where: 'Pantry', names: ['peanut butter', 'eggs'] }]);
  expect(checkAnswer([{ from: 'records', text: 'Nothing is planned.' }], [{ where: 'Meal plan', returned: { meals: [] } }], 'q').sources).toEqual([{ where: 'Meal plan', names: [] }]);
  expect(checkAnswer([{ from: 'general', text: 'Eggs freeze well.' }], looked, 'q').sources).toEqual([]);
});

it('a general tip with "you have to" is not about their things, and page names are not records', () => {
  const general = (text: string) => checkAnswer([{ from: 'general', text }], looked, 'q').doubts.claim;
  expect(general('You have to boil them 9 minutes.')).toBe(false);
  expect(general("You've got to let it rest first.")).toBe(false);
  expect(general('You have basil, so add that.')).toBe(true);
  expect(records('You can fix that in Settings, or on the Collection page.').names).toEqual([]);
  expect(records('- Use up the spinach first\n- Add a whole shelf from Jottings').names).toEqual([]);
});
// ---------- long casual chats ----------

let db: Db;
let ana: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const sealer: Sealer = { seal: (s) => `sealed:${s}`, unseal: (s) => s.slice(7) };
let replies: unknown[];
let sent: { messages: { role: string; content: unknown }[] }[];
const fetcher: Fetcher = async (_url, _headers, send) => {
  sent.push(JSON.parse(send!.body) as (typeof sent)[number]);
  const text = JSON.stringify(replies.shift() ?? { error: 'no reply left' });
  return { status: 200, type: 'application/json', json: async () => JSON.parse(text), bytes: async () => new TextEncoder().encode(text) };
};
const lookUp = (name: string) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `use-${name}`, name, input: {} }] });
const says = (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

beforeEach(async () => {
  db = await memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  await kitchen(db, ana, clock).addPantryAmount({ name: 'eggs', quantity: 6 });
  await kitchen(db, ana, clock).createRecipe({ title: 'Omelette', ingredients_text: '3 eggs', steps_text: 'Fry.', tags: [] });
  await media(db, ana, clock).create({ type: 'film', title: 'The Iron Giant' });
  replies = [];
  sent = [];
});

const start = async () => {
  const me = assistant(db, ana, clock, { fetcher, sealer });
  await me.save({ enabled: true, url: 'https://api.anthropic.com/v1', cloud_ok: true, key: 'sk-ant-test', model: 'claude-haiku-5-5', areas: ['kitchen', 'media'] });
  const history: ChatTurn[] = [];
  const say = async (question: string, ...next: unknown[]): Promise<Answer> => {
    replies = next;
    const got = await me.ask(question, history);
    history.push({ role: 'user', text: question }, { role: 'assistant', text: got.answer });
    return got;
  };
  return say;
};

it('a long casual chat: made-up things are sent back, put right, or shown with a warning', async () => {
  const say = await start();
  // Chatting, with look-ups, general help and a bit of both: nothing to report.
  const fine = [
    await say('hey, what have I got', lookUp('get_pantry'), says('[records]\nJust **6 eggs** right now.')),
    await say('lol ok. any trick for fluffier ones?', says('[general]\nA splash of water, and don\u2019t rush the heat.')),
    await say('cool. what do I make', lookUp('find_recipes'), says('[records]\nYour **Omelette**.')),
    await say('and a film?', lookUp('get_media'), says('[records]\n**The Iron Giant** is there.\n[general]\nIt goes nicely with popcorn.')),
    await say('haha thanks', says('[general]\nAny time.')),
  ];
  expect(fine.map((a) => a.doubts)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  expect(fine[3]!.sources).toEqual([{ where: 'Media', names: ['The Iron Giant'] }]);

  // Late in the chat it answers from memory and invents one: sent back once, and the second try is right.
  const before = sent.length;
  const fixed = await say('what else could I watch', says('[records]\nYou also have **Spirited Away**.'), lookUp('get_media'), says('[records]\nOnly **The Iron Giant** so far.'));
  expect(fixed.answer).toBe('Only **The Iron Giant** so far.');
  expect(fixed.doubts).toBeUndefined();
  expect(fixed.given.sent_back_to_fix).toEqual({ names: ['Spirited Away'], claim: false });
  expect(sent.length - before).toBe(3);
  expect(String(sent[before + 1]!.messages.at(-1)!.content)).toContain('Spirited Away');

  // It insists: shown, with the name that wasn't found, and not asked a third time.
  const kept = await say('you sure there is nothing else', lookUp('get_media'), says('[records]\n**Paddington** too.'), says('[records]\nYes, **Paddington**.'), says('never reached'));
  expect(kept.doubts).toEqual({ names: ['Paddington'], claim: false });
  expect(replies).toHaveLength(1);

  // A claim slipped into a general idea is caught as well.
  const claim = await say('anything for the eggs', says('[general]\nYou have chives in your fridge, snip some in.'), says('[general]\nChives are nice, if you have some.'));
  expect(claim.doubts).toBeUndefined();
  expect(claim.answer).toBe('Chives are nice, if you have some.');
});

it('does not accuse a model that forgets its marks of inventing what it looked up', async () => {
  const say = await start();
  const got = await say('eggs?', lookUp('get_pantry'), says('You have 6 eggs.'));
  expect(got.doubts).toBeUndefined();
  expect(got.parts![0]!.from).toBe('general');
});

it('shows the first answer with its warning when the second try cannot be had', async () => {
  const say = await start();
  const got = await say('what can I watch', says('[records]\nWatch **Heat**.'), { error: 'broken' });
  expect(got.answer).toBe('Watch **Heat**.');
  expect(got.doubts).toEqual({ names: ['Heat'], claim: false });
  expect(got.parts![0]!.from).toBe('general');
});

it('does not show the same suggestion twice when an answer is sent back', async () => {
  const say = await start();
  const add = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'g', name: 'add_groceries', input: { items: ['milk'], say: 'Add milk' } }] };
  const got = await say('add milk', add, says('[records]\nYou have **cream**.'), add, says('[general]\nTap Yes to add it.'));
  expect(got.suggestions).toHaveLength(1);
});
