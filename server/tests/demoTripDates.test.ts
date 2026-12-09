/**
 * The demo household's three past trips must each be over, within the last year, and never in the same calendar
 * year as the trip that is coming (a year's plan is told by its calendar year, so a clash made the household fail
 * to build from Dec 7 to 13, 2026). Checked for every day of 800.
 */
import { expect, it } from 'vitest';
import { pastTrips } from '../src/demoYear.ts';

const days = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 864e5);
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

it('the past trips are over, within a year, and not in the coming trip\'s calendar year, on every day', () => {
  const bad: string[] = [];
  for (let i = 0; i < 800; i++) {
    const today = add('2026-01-01', i);
    const comingYear = add(today, 18).slice(0, 4);
    const p = pastTrips(today);
    for (const [name, trip] of Object.entries({ deer: p.deer, spot: p.spot, beach: p.beach })) {
      if (trip.day.slice(0, 4) === comingYear || days(today) - days(trip.day) > 365 || trip.end >= today) bad.push(`${today} ${name} ${trip.day}`);
    }
  }
  expect(bad).toEqual([]);
});
