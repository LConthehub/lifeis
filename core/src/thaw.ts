/**
 * Frozen food and thawing. The few numbers the owner chose live here and nowhere else:
 *
 *   - Moving a batch out of a freezer to a fridge place: the use-by day counts from the day it is moved. Tofu 3 days, ground
 *     meat and poultry 1 day, roasts and chops 3 days. Anything else: no use-by is set (the person can type one).
 *   - Thaw reminders from the meal plan: a small item goes to the fridge the night before. A big one with a weight
 *     (5 pounds or more) takes about one day per 5 pounds, plus one spare day, rounded up.
 *   - The cold water way, shown once when the day to move it has passed: about 30 minutes a pound, change the
 *     water every 30 minutes, cook it right away.
 *
 * Life Is adds no other food-safety words.
 */
import * as units from './units.ts';

/** Words to look for in a food's name, in this order (the first that matches wins), and the days to use it after moving it. */
export const THAW_USE_BY: { words: RegExp; days: number }[] = [
  { words: /\btofu\b/i, days: 3 },
  { words: /\b(ground|minced?|mince|hamburger)\b/i, days: 1 },
  { words: /\b(roasts?|chops?)\b/i, days: 3 },
  { words: /\b(chicken|turkey|duck|goose|hen|poultry)\b/i, days: 1 },
];

/**
 * Days of use-by after moving a food from the freezer, or null when the owner's list has no number for it. A big item
 * (5 lb or more) first takes its days to thaw in the fridge (one per 5 lb), and the owner's days count from then, so a
 * 14 lb turkey moved today is not past its use-by while it is still thawing.
 */
export function thawUseByDays(name: string, quantity: number | null = null, unit: string | null = null): number | null {
  const hit = THAW_USE_BY.find((rule) => rule.words.test(name));
  if (!hit) return null;
  const lb = poundsOf(quantity, unit);
  return lb !== null && lb >= BIG_POUNDS ? hit.days + Math.ceil(lb / POUNDS_PER_DAY - 1e-9) : hit.days;
}

/** A big item: this many pounds or more is counted by weight; anything smaller goes to the fridge the night before. */
export const BIG_POUNDS = 5;
const POUNDS_PER_DAY = 5;
const MINUTES_PER_POUND = 30;

/** An amount in pounds when it is a weight, else null. */
export function poundsOf(quantity: number | null, unit: string | null): number | null {
  if (quantity === null || !(quantity > 0)) return null;
  const lb = units.convert(quantity, unit, 'lb');
  return unit && lb !== null && units.kindOf(unit) === 'mass' ? lb : null;
}

/** How far ahead to move an item to the fridge: the night before (days 1, small) or by weight (days of lead, big). */
export function thawLead(quantity: number | null, unit: string | null): { days: number; big: boolean } {
  const lb = poundsOf(quantity, unit);
  if (lb === null || lb < BIG_POUNDS) return { days: 1, big: false };
  return { days: Math.ceil(lb / POUNDS_PER_DAY - 1e-9) + 1, big: true };
}

/** The cold water way, in words. With a weight in pounds, the time it takes is said too. */
export function coldWaterWords(quantity: number | null, unit: string | null): string {
  const lb = poundsOf(quantity, unit);
  const hours = lb !== null ? (lb * MINUTES_PER_POUND) / 60 : null;
  const total = hours !== null ? ` (about ${hours >= 1 ? `${Number.isInteger(hours) ? hours : Math.round(hours * 2) / 2} ${hours === 1 ? 'hour' : 'hours'}` : `${Math.round(hours * 60)} minutes`} for ${units.amount(lb, 'lb')})` : '';
  return `Cold water way: about ${MINUTES_PER_POUND} minutes per pound${total}. Change the water every 30 minutes, and cook it right away.`;
}

/** A place's path is a freezer when any part of it says so ("Kitchen › Freezer", "Garage › Chest freezer › Top shelf"). */
export const isFreezerPath = (path: string | null | undefined) => /freezer/i.test(path ?? '');
/** A place's path is a fridge when any part of it says so. */
export const isFridgePath = (path: string | null | undefined) => /fridge|refrigerator/i.test(path ?? '');
