/** Test helper: make a person's ready-made kinds (catalog.ts) the way the pages do, one use at a time. */
import type { Inventory, Kind } from '../src/inventory.ts';

/** The keys of the kinds in each old "set", to keep a test that just needs some kinds short. */
export const SETS = {
  cookware: ['kitchen.cookware', 'kitchen.bakeware', 'kitchen.tools-and-utensils', 'kitchen.small-appliances'],
  hunting: ['hunting.firearms', 'hunting.ammunition', 'hunting.hunting-gear'],
  home: ['tools.tools', 'tools.paint', 'tools.spares'],
  sewing: ['sewing.fabric', 'sewing.patterns', 'sewing.thread', 'sewing.zippers', 'sewing.buttons'],
  car: ['car.vehicles', 'car.fluids', 'car.filters', 'car.parts-and-spares', 'car.car-tools'],
  clothing: ['clothes.clothes', 'clothes.shoes', 'clothes.bedding'],
  outdoors: ['camping.tents', 'camping.sleeping-gear', 'camping.camp-kitchen', 'fishing.rods-and-reels', 'fishing.lures-and-hooks', 'sports.bikes', 'sports.sports-gear'],
} as const;

/** Makes each kind by key (once; again makes nothing) and returns all the person's kinds. */
export async function ready(things: Inventory, ...keys: readonly string[]): Promise<Kind[]> {
  for (const key of keys) await things.makeReady(key);
  return things.listKinds();
}
