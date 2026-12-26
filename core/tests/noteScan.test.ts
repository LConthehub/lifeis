/** Scan a note: read words turned into lines, and the plain rule for groceries or to-do. */
import { describe, expect, it } from 'vitest';
import { decide, accessNow, isPaidPath } from '../src/access.ts';
import { kindOfNote, noteLines, readNote } from '../src/noteScan.ts';

describe('lines from a read note', () => {
  it('splits a line of commas into things, and keeps amounts with their item', () => {
    expect(noteLines('milk, 2 lb chicken thighs, eggs, black beans')).toEqual(['milk', '2 lb chicken thighs', 'eggs', 'black beans']);
    expect(noteLines('call the vet, fix the porch light, return library books')).toEqual(['call the vet', 'fix the porch light', 'return library books']);
  });
  it('puts back "lb" when the reader took it for "1b" or "Ib" after a number, and leaves other words alone', () => {
    expect(noteLines('2 1b chicken thighs\n3Ib ground turkey\n1.5 1bs rice')).toEqual(['2 lb chicken thighs', '3 lb ground turkey', '1.5 lb rice']);
    expect(noteLines('Ibuprofen\nroom 1b')).toEqual(['Ibuprofen', 'room 1b']);
  });
  it('drops bullets, dashes, numbers, check boxes, blank lines and headings', () => {
    const note = ['Shopping:', '- milk', '  * 2 lb chicken thighs', '', '1. eggs', '2) black beans', '[ ] bread', '☐ butter', '# Later', '   '].join('\n');
    expect(noteLines(note)).toEqual(['milk', '2 lb chicken thighs', 'eggs', 'black beans', 'bread', 'butter']);
  });
  it('keeps a whole sentence someone wrote among the marked lines', () => {
    expect(noteLines('- milk\n- eggs\nGet the good butter from the farm stand.\n- rice')).toEqual(['milk', 'eggs', 'Get the good butter from the farm stand.', 'rice']);
  });
  it('leaves one line alone when the comma is part of it', () => {
    expect(noteLines('tomatoes, diced')).toEqual(['tomatoes, diced']);
  });
  it('says nothing for nothing, and never throws', () => {
    expect(noteLines('')).toEqual([]);
    expect(noteLines('   \n\n ')).toEqual([]);
    expect(noteLines(undefined as unknown as string)).toEqual([]);
  });
  it('keeps at most 100 lines', () => {
    expect(noteLines(Array.from({ length: 150 }, (_, i) => `thing ${i}`).join('\n'))).toHaveLength(100);
  });
});

describe('groceries or to-do', () => {
  it('food words and amounts point to groceries', () => {
    expect(readNote('milk, 2 lb chicken thighs, eggs, black beans').kind).toBe('groceries');
    expect(kindOfNote(['2 lb chicken thighs', '1 dozen eggs'])).toBe('groceries');
    expect(kindOfNote(['3 cans tomatoes'])).toBe('groceries');
  });
  it('action words point to to-do', () => {
    expect(readNote('call the vet, fix the porch light, return library books').kind).toBe('todo');
    expect(kindOfNote(['feed George the dog', 'mow the lawn'])).toBe('todo');
  });
  it('is to-do when nothing is clear, or it is a tie', () => {
    expect(kindOfNote([])).toBe('todo');
    expect(kindOfNote(['porch light', 'library'])).toBe('todo');
    expect(kindOfNote(['milk', 'call the vet'])).toBe('todo');
  });
  it('lets the larger share win in a mixed note', () => {
    expect(kindOfNote(['milk', 'eggs', 'bread', 'call the vet'])).toBe('groceries');
    expect(kindOfNote(['call Loretta', 'fix the gate', 'return the drill', 'milk'])).toBe('todo');
  });
  it('treats one word alone as a thing, not a task', () => {
    expect(kindOfNote(['water', 'milk'])).toBe('groceries');
  });
});

describe('the AI reading is part of the trial', () => {
  const ended = accessNow({ trial_started: '2046-01-01T00:00:00Z', unlocked: false }, new Date('2046-03-05T00:00:00Z'));
  const unlocked = accessNow({ trial_started: null, unlocked: true }, new Date('2046-03-05T00:00:00Z'));
  it('is locked after the trial, and free for good to read the words without it', () => {
    expect(ended.state).toBe('ended');
    expect(isPaidPath('/api/assistant/read-note')).toBe(true);
    expect(decide(ended, 'POST', '/api/assistant/read-note')).toBe('read_only');
    expect(decide(unlocked, 'POST', '/api/assistant/read-note')).toBe('go');
    // Scanning a handwritten note is part of the unlock (owner, Dec 12, 2026). Pasting a list, and adding to groceries and
    // jottings, are never locked.
    expect(decide(ended, 'POST', '/api/kitchen/grocery/note/read')).toBe('read_only');
    expect(decide(ended, 'POST', '/api/kitchen/grocery/paste')).toBe('go');
    expect(decide(ended, 'POST', '/api/jottings')).toBe('go');
  });
});
