// Finding a setting by its name or another word for it: the search at the top and the box in Settings (frontend/src/findSetting.js).
import { expect, it } from 'vitest';

type Section = { id: string; title: string; words?: string; es?: string };
type Group = { id: string; label: string; sections: Section[] };
type Found = { group: Group; section?: Section };
type Finder = {
  searchSettings: (groups: Group[], query: string, options?: { spanish?: boolean }) => { page: boolean; first: Found[]; more: Found[] };
  filterSettings: (groups: Group[], query: string, options?: { spanish?: boolean }) => Found[] | null;
};
const { searchSettings, filterSettings } = (await import('../../frontend/src/findSetting.js' as string)) as Finder;

const groups: Group[] = [
  { id: 'home', label: 'Your home', sections: [
    { id: 'look', title: 'Look', words: 'theme dark mode light colour color language', es: 'tema modo oscuro color idioma' },
    { id: 'allergies', title: 'Allergies', words: 'allergy dairy eggs peanuts', es: 'alergia leche huevos' },
  ] },
  { id: 'calendars', label: 'Calendars', sections: [{ id: 'other-calendars', title: 'Other calendars', words: 'follow ical' }] },
  { id: 'account', label: 'Account & sign-in', sections: [
    { id: 'password', title: 'Password', words: 'change password' },
    { id: 'sign-out', title: 'Sign out', words: 'log out leave' },
  ] },
  { id: 'data', label: 'Your data', sections: [
    { id: 'recipe-web', title: 'Recipes from a website', words: 'import url link' },
    { id: 'backup', title: 'Backups', words: 'backup restore' },
  ] },
];
const ids = (found: Found[]) => found.map((f) => f.section?.id ?? `group ${f.group.id}`);
const top = (query: string, options = {}) => { const { first, more } = searchSettings(groups, query, options); return [ids(first), ids(more)]; };

it('puts a setting named outright above everything else, whatever is said around it', () => {
  expect(top('password')).toEqual([['password'], []]);
  expect(top('Change my password')).toEqual([['password'], []]);
  expect(top('backup')).toEqual([['backup'], []]);
  expect(top('sign out')).toEqual([['sign-out'], []]);
});

it('puts a setting found by another word, or by part of its name, below', () => {
  expect(top('turn on dark mode')).toEqual([[], ['look']]);
  expect(top('eggs')).toEqual([[], ['allergies']]);
  // Someone looking for a recipe should not get the settings about recipes first.
  expect(top('recipes')).toEqual([[], ['recipe-web']]);
});

it('counts a word from its start only, and every word has to fit', () => {
  expect(top('word')).toEqual([[], []]);
  expect(top('dark chocolate')).toEqual([[], []]);
  expect(top('duct tape')).toEqual([[], []]);
});

it('finds a whole group by its name, and the Settings page by the word settings', () => {
  expect(top('calendars')).toEqual([['group calendars'], ['other-calendars']]);
  expect(searchSettings(groups, 'settings')).toEqual({ page: true, first: [], more: [] });
  expect(searchSettings(groups, '  ')).toEqual({ page: false, first: [], more: [] });
});

it('knows the Spanish words only in Spanish, with or without accents', () => {
  expect(top('modo oscuro', { spanish: true })).toEqual([[], ['look']]);
  expect(top('modo oscuro')).toEqual([[], []]);
});

it('the box in Settings also finds a piece of a word, and every part of a group by its name', () => {
  expect(ids(filterSettings(groups, 'sword')!)).toEqual(['password']);
  expect(ids(filterSettings(groups, 'your data')!)).toEqual(['recipe-web', 'backup']);
  expect(filterSettings(groups, ' ')).toEqual(null);
});
