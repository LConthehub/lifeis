/** After the 14 free days, finishing what is already there stays free; adding and changing still need the unlock (owner, Dec 18, 2026). */
import { expect, it } from 'vitest';
import { accessNow, decide, finishesProject, isFinishing, ENDED_MESSAGE } from '../src/access.ts';

const BEGAN = '2046-03-01T09:00:00.000Z';
const ended = accessNow({ trial_started: BEGAN, unlocked: false }, new Date('2046-06-01T00:00:00Z'));
const fresh = accessNow({ trial_started: null, unlocked: false }, new Date(BEGAN));

// [method, address, body]
const FINISHING: [string, string, Record<string, unknown>?][] = [
  ['POST', '/api/things/upkeep/4/done', {}],
  ['POST', '/api/things/upkeep/4/reading', { value: 100 }], // noting miles or hours stays free (owner, Dec 26, 2026)
  ['POST', '/api/things/upkeep/4/done', { day: '2046-05-30', note: 'late' }],
  ['DELETE', '/api/things/upkeep/done/9'],
  ['POST', '/api/things/upkeep/allowance/paid', { member_id: 2, through: '2046-05-31' }],
  ['DELETE', '/api/things/upkeep/allowance/paid/3'],
  ['POST', '/api/things/renting/jobs/5/fixed', {}],
  ['POST', '/api/things/items/5/dropped-off', { day: '2046-05-30' }],
  ['DELETE', '/api/things/items/5/dropped-off'],
  ['PUT', '/api/things/packing/boxes/5', { state: 'packed' }],
  ['PUT', '/api/things/packing/boxes/5', { state: 'moved' }],
  ['POST', '/api/things/packing/boxes/5/unpack', { place_id: 3 }],
  ['POST', '/api/garden/plants/6/water', {}],
  ['POST', '/api/projects/costs/7/pay', { actual_cents: 5200 }],
  ['POST', '/api/projects/costs/7/unpay', {}],
  ['PUT', '/api/projects/steps/7', { done: true }],
  ['POST', '/api/media/copies/8/check-in'],
  ['POST', '/api/media/turns/8/undo', { was: 'in' }],
  ['POST', '/api/splits/shares/2/settle', { settled: true }],
  ['POST', '/api/recalls/2/dismiss', {}],
  ['POST', '/api/recalls/2/restore', {}],
  ['POST', '/api/shopping/coupons/2/use', {}],
  ['POST', '/api/family-screen/grocery/2/tick', { done: true }],
  ['PUT', '/api/plans/items/3', { done: true }],
  ['PUT', '/api/plans/food-lines/3', { done: false }],
  ['PUT', '/api/plans/traditions/3', { done: true }],
  ['PUT', '/api/plans/holidays/people/3', { done: true }],
  ['PUT', '/api/plans/holidays/decor/3', { put_up: true }],
  ['PUT', '/api/plans/holidays/decor/3', { taken_down: true }],
  ['PUT', '/api/plans/holidays/decor/3', { boxed: true }],
  ['PUT', '/api/plans/holidays/years/3/ticks', { key: 'tree', done: true }],
  ['POST', '/api/plans/holidays/years/3/take-down-done', {}],
  ['POST', '/api/plans/holidays/years/3/finish', { notes: 'good year' }],
  ['POST', '/api/plans/trips/years/3/finish', {}],
  ['PUT', '/api/plans/trips/years/3', { returned: true }],
  ['PUT', '/api/plans/trips/gear/3', { packed: true }],
  ['PUT', '/api/plans/trips/plan-things/3', { returned: true }],
];

// Adding, changing and everything else about the same parts.
const REFUSED: [string, string, Record<string, unknown>?][] = [
  ['POST', '/api/things/upkeep', { name: 'Gutters' }],
  ['PUT', '/api/things/upkeep/4', { name: 'Gutters' }],
  ['DELETE', '/api/things/upkeep/4'],
  ['POST', '/api/things/items', { name: 'Drill' }],
  ['PUT', '/api/things/items/5/donate', { place: 'Goodwill' }],
  ['POST', '/api/things/packing/boxes', { count: 3 }],
  ['PUT', '/api/things/packing/boxes/5', { destination: 'Texas kitchen' }],
  ['PUT', '/api/things/packing/boxes/5', { state: 'packed', destination: 'Texas kitchen' }],
  ['POST', '/api/things/pets/2/care', { name: 'Brush' }],
  ['POST', '/api/garden/plants', { name: 'Basil' }],
  ['PUT', '/api/garden/plants/6', { name: 'Basil' }],
  ['POST', '/api/projects', { name: 'Shed' }],
  ['POST', '/api/projects/3/costs', { label: 'Paint' }],
  ['PUT', '/api/projects/costs/7', { planned_cents: 100 }],
  ['POST', '/api/media', { title: 'A book' }],
  ['POST', '/api/media/copies/8/check-out', {}],
  ['POST', '/api/money/entries', { cents: 500 }],
  ['POST', '/api/money/bills', { name: 'Water' }],
  ['POST', '/api/splits', { what: 'Pizza' }],
  ['POST', '/api/calendar/events', { title: 'Dentist' }],
  ['POST', '/api/plans', { name: 'Lunch' }],
  ['PUT', '/api/plans/items/3', { label: 'Napkins' }],
  ['PUT', '/api/plans/items/3', { done: true, label: 'Napkins' }],
  ['PUT', '/api/plans/items/3', {}],
  ['PUT', '/api/plans/holidays/people/3', { name: 'Sam' }],
  ['POST', '/api/plans/holidays/years/3/people', { name: 'Sam', role: 'guest' }],
  ['PUT', '/api/plans/holidays/decor/3', { put_up: true, spot: 'Porch' }],
  ['PUT', '/api/plans/trips/gear/3', { quantity: 2 }],
  ['PUT', '/api/plans/trips/years/3', { day: '2046-07-01' }],
  ['POST', '/api/plans/trips/years/3/gear', { label: 'Tent' }],
  ['POST', '/api/shopping/coupons', { label: '10% off' }],
  ['POST', '/api/manual/entries', { who: 'Plumber' }],
];

it('lets every finishing request through after the trial, and never starts the trial', () => {
  for (const [method, address, body] of FINISHING) {
    expect(isFinishing(method, address, body), `${method} ${address}`).toBe(true);
    expect(decide(ended, method, address, body), `${method} ${address}`).toBe('go');
    expect(decide(fresh, method, address, body), `${method} ${address} before anything is written`).toBe('go');
  }
});

it('still refuses adding and changing after the trial', () => {
  for (const [method, address, body] of REFUSED) {
    expect(isFinishing(method, address, body), `${method} ${address}`).toBe(false);
    expect(decide(ended, method, address, body), `${method} ${address}`).toBe('read_only');
  }
});

it('does not read a finishing address by another method, or a lookalike address', () => {
  expect(decide(ended, 'DELETE', '/api/things/upkeep/4/done')).toBe('read_only');
  expect(decide(ended, 'PUT', '/api/things/upkeep/4/done', {})).toBe('read_only');
  expect(decide(ended, 'POST', '/api/things/upkeep/4/done/extra', {})).toBe('read_only');
  expect(decide(ended, 'POST', '/api/projects/3/pay', {})).toBe('read_only');
});

it('counts setting a project Finished, or taking that back, only when nothing else about it changed', () => {
  const kept = { name: 'Shed', activity: null, status: 'active', due_on: null, notes: 'Paint it' };
  expect(finishesProject({ name: 'Shed', activity: null, status: 'done', due_on: null, notes: 'Paint it' }, kept)).toBe(true);
  expect(finishesProject({ name: 'Shed', activity: '', status: 'done', due_on: '', notes: 'Paint it' }, kept)).toBe(true);
  expect(finishesProject({ name: 'Shed', activity: null, status: 'active', due_on: null, notes: 'Paint it' }, { ...kept, status: 'done' })).toBe(true);
  // A new name or note with it is a change.
  expect(finishesProject({ name: 'Garden shed', activity: null, status: 'done', due_on: null, notes: 'Paint it' }, kept)).toBe(false);
  expect(finishesProject({ name: 'Shed', activity: null, status: 'done', due_on: null, notes: 'More' }, kept)).toBe(false);
  // Other statuses are not finishing, and neither is nothing changing.
  expect(finishesProject({ ...kept, status: 'paused' }, kept)).toBe(false);
  expect(finishesProject({ ...kept, status: 'active' }, kept)).toBe(false);
  expect(finishesProject({ ...kept, status: 'done' }, null)).toBe(false);
  // The request itself is still read-only for decide(); the phone's own answers check the kept project first.
  expect(decide(ended, 'PUT', '/api/projects/3', { ...kept, status: 'done' })).toBe('read_only');
});

it('words the end of the trial as one trial for Life Is, with finishing free and the kitchen free', () => {
  expect(ENDED_MESSAGE).toMatch(/14-day free trial of Life Is has ended/);
  expect(ENDED_MESSAGE).toMatch(/Finishing what is already here still works/);
  expect(ENDED_MESSAGE).toMatch(/Adding or changing needs the unlock \(\$14\.99, once\)/);
  expect(ENDED_MESSAGE).toMatch(/your pantry are yours for good/);
  expect(ENDED_MESSAGE).not.toMatch(/this part/);
});
