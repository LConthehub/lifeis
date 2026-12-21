/** The fridge sheet prints a pet's medicine steps as well as its feeding steps. */
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a page file written in plain JavaScript
import { feedingFrom } from '../../frontend/src/print/manualParts.js';

const routine = (times: { name: string; at_words?: string; steps: { words: string; item: string | null }[] }[]) => ([
  { for_pet: 7, who: 'Miso', times: times.map((t) => ({ at_words: '8:00 AM', ...t })) },
]);

describe('the fridge sheet keeps medicine steps', () => {
  it('keeps a pill step in a pet routine', () => {
    const got = feedingFrom(routine([{ name: 'Morning', steps: [{ words: 'Methimazole in a pill pocket', item: null }, { words: 'Brush teeth', item: null }] }]));
    expect(got).toEqual([{ pet: 'Miso', time: 'Morning', at: '8:00 AM', steps: ['Methimazole in a pill pocket'] }]);
  });

  it('keeps the other medicine words: medicine, meds, dose, tablet, drops, insulin, shot, injection, inhaler, ointment', () => {
    const words = ['Give medicine', 'Give the meds', 'Measure the dose', 'One tablet', 'Two drops in each eye', 'Insulin with breakfast', 'Flu shot', 'Injection in the back', 'Inhaler puff', 'Ointment on the ear'];
    const got = feedingFrom(routine([{ name: 'Evening', steps: [...words.map((w) => ({ words: w, item: null })), { words: 'Walk the dog', item: null }] }]));
    expect(got[0].steps).toEqual(words);
  });

  it('does not keep a step that is about neither food nor medicine', () => {
    const got = feedingFrom(routine([{ name: 'Night', steps: [{ words: 'Brush teeth', item: null }, { words: 'Check the door', item: null }] }]));
    expect(got).toEqual([]);
  });

  it('does not keep a pill word as part of another word', () => {
    const got = feedingFrom(routine([{ name: 'Day', steps: [{ words: 'Pillow fluff', item: null }] }]));
    expect(got).toEqual([]);
  });
});
