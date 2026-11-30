/**
 * The one list of ready-made kinds of things. Setup, Settings, the Things page and Projects all read it.
 *
 * It has at most three levels: group > section > kind. A group may hold kinds directly, with no sections.
 * Nothing here is made for anyone ahead of time: a kind is made for a person the first time they use it
 * (inventory.ts, `makeReady`), and from then on it is theirs: rename it, add fields, take fields away.
 *
 * Every node has a key that never changes. A kind has two names: `label`, the short one shown inside its section in
 * the picker ("Patterns"), and `name`, the one stored and shown everywhere else ("Sewing patterns"). The stored name
 * is unique across the whole list, because a person's kinds are unique by name.
 */
import type { FieldInput, Guard } from './inventory.ts';
import { labelKey } from './small.ts';

/** A detail that shows only when another field has one of these values: `{ field: 'Material', is: ['Cast iron'] }`. */
export type ShownFor = { field: string; is: string[] };
export type ReadyField = FieldInput & { shown_for?: ShownFor };

export type ReadyKind = {
  key: string;
  label: string;
  name: string;
  icon: string | null;
  unit: string | null;
  fields: ReadyField[];
  /** Extra words that find this kind in the picker ("notions" finds thread, zippers, buttons). */
  search: string[];
  /** Private things: 'firearm' or 'ammo'. */
  guard: Guard | null;
  /** Things of this kind answer the "Safe for" questions (oven, microwave and so on). */
  safe_for: boolean;
  /** What things of this kind are for, as the name of a kind of project. Null for none (and for private kinds). */
  activity: string | null;
  group: string;
  section: string | null;
};
export type ReadySection = { key: string; name: string; /** The interest that shows it (life.ts), or null. */ area: string | null; kinds: ReadyKind[] };
export type ReadyGroup = {
  key: string; name: string; about: string;
  /** The interest that shows it (life.ts), or null when it always shows or is shown by its sections. */
  area: string | null;
  /** Shown to everyone, whatever they chose. */
  always: boolean;
  sections: ReadySection[];
  /** Kinds directly in the group (a group with no sections). */
  kinds: ReadyKind[];
};

const text = (name: string): FieldInput => ({ name, type: 'text' });
const number = (name: string, unit?: string): FieldInput => ({ name, type: 'number', unit });
const choice = (name: string, ...choices: string[]): FieldInput => ({ name, type: 'choice', choices });
const yesNo = (name: string): FieldInput => ({ name, type: 'yesno' });
const date = (name: string): FieldInput => ({ name, type: 'date' });
const link = (name: string): FieldInput => ({ name, type: 'link' });
const when = (field: FieldInput, shown_for: ShownFor): ReadyField => ({ ...field, shown_for });

type Options = { name?: string; icon?: string; unit?: string; search?: string; safe?: boolean; guard?: Guard };
type Draft = { label: string; fields: ReadyField[]; options: Options };
const kind = (label: string, fields: ReadyField[], options: Options = {}): Draft => ({ label, fields, options });

const slug = (words: string) => words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type SectionDraft = { key: string; name: string; area?: string; activity?: string | null; kinds: Draft[] };
type GroupDraft = { key: string; name: string; about: string; area?: string; always?: boolean; activity?: string | null; sections?: SectionDraft[]; kinds?: Draft[] };

/** Cast iron is the one material that has extra details, so these show only for it. */
const IRON: ShownFor = { field: 'Material', is: ['Cast iron'] };
const IRON_CONDITION = ['Daily user', 'Good', 'Needs restoring', 'Display only'];

const DRAFT: GroupDraft[] = [
  {
    key: 'arts', name: 'Arts and crafts', about: 'Sewing, yarn, art and woodworking.',
    sections: [
      { key: 'sewing', name: 'Sewing', area: 'sewing', kinds: [
        kind('Fabric', [choice('Type', 'Woven', 'Knit', 'Other'), text('Fiber'), number('Width', 'in'), text('Color'), text('Print'), yesNo('Prewashed'), text('Care')],
          { icon: '🧵', unit: 'yd', search: 'cloth, cotton, linen, wool, flannel, quilting' }),
        kind('Patterns', [text('Designer'), text('Pattern number'), text('Sizes'), text('Garment'), choice('Format', 'Paper', 'PDF', 'Traced'), yesNo('Cut out'), link('Link')],
          { name: 'Sewing patterns', icon: '✂️', search: 'pattern, simplicity, butterick, mccall' }),
        kind('Thread', [text('Brand'), text('Color'), text('Color number'), text('Material'), text('Size')], { name: 'Thread', search: 'notions, spool, bobbin' }),
        kind('Zippers', [number('Length', 'in'), text('Color'), choice('Type', 'Regular', 'Invisible', 'Separating', 'Other')], { search: 'notions, zip, zipper' }),
        kind('Buttons', [text('Size'), text('Color'), text('Material'), text('Holes')], { search: 'notions, snaps, fasteners' }),
        kind('Elastic', [number('Width', 'in'), choice('Type', 'Flat', 'Braided', 'Round', 'Other'), text('Color')], { search: 'notions, stretch' }),
        kind('Interfacing', [choice('Type', 'Sew-in', 'Fusible', 'Other'), choice('Weight', 'Light', 'Medium', 'Heavy'), number('Width', 'in'), text('Color')], { search: 'notions, stabilizer, fusible' }),
        kind('Bias tape', [number('Width', 'in'), text('Color'), text('Fabric')], { search: 'notions, binding, trim' }),
        kind('Needles', [choice('Type', 'Universal', 'Ballpoint', 'Denim', 'Hand', 'Quilting', 'Other'), text('Size'), text('Brand')], { name: 'Sewing needles', search: 'notions, pins, machine needles' }),
        kind('Machines and tools', [text('Maker'), text('Model'), text('How to use it'), text('Care'), date('Warranty until'), link('Manual')],
          { name: 'Sewing machines and tools', search: 'sewing machine, serger, iron, scissors, shears, rotary cutter, mat' }),
        kind('Other supplies', [text('Brand'), text('Color'), text('Used for')], { name: 'Other sewing supplies', search: 'notions, trim, stuffing, batting, ribbon, lace' }),
      ] },
      { key: 'yarn', name: 'Yarn', area: 'knitting', kinds: [
        kind('Yarn and cord', [text('Brand'), text('Colorway'), text('Fiber'),
          choice('Weight', 'Lace', 'Fingering', 'Sport', 'DK', 'Worsted', 'Aran', 'Bulky', 'Super bulky'), number('Length per skein', 'm'), text('Dye lot'), text('Care')],
          { name: 'Yarn and cord', icon: '🧶', unit: 'skein', search: 'knitting, crochet, macrame, wool, skein, rope' }),
        kind('Needles and hooks', [choice('Type', 'Straight', 'Circular', 'Double-pointed', 'Interchangeable', 'Crochet hook'), number('Size', 'mm'), number('Length', 'cm'), text('Material'), text('Brand')],
          { icon: '🥢', search: 'knitting needles, crochet hooks, dpn' }),
        kind('Patterns', [text('Designer'), text('For'), choice('Format', 'Paper', 'PDF', 'Book'), link('Link')], { name: 'Yarn patterns', icon: '📄', search: 'pattern, knitting pattern, crochet pattern' }),
        kind('Other supplies', [text('Brand'), text('Color'), text('Used for')], { name: 'Other yarn supplies', search: 'stitch markers, row counter, blocking, notions' }),
      ] },
      { key: 'art', name: 'Art', area: 'art', kinds: [
        kind('Paints and inks', [choice('Type', 'Watercolor', 'Acrylic', 'Oil', 'Gouache', 'Ink', 'Pastel', 'Other'), text('Brand'), text('Color'), text('Size'), date('Opened on')],
          { icon: '🖌️', unit: 'tube', search: 'paint, watercolor, acrylic, oil paint, ink' }),
        kind('Paper and canvas', [choice('Type', 'Watercolor paper', 'Drawing paper', 'Cardstock', 'Canvas', 'Panel', 'Sketchbook', 'Other'), text('Size'), number('Weight', 'lb'), text('Surface')],
          { icon: '🖼️', unit: 'sheet', search: 'sketchbook, cardstock' }),
        kind('Brushes and tools', [text('Type'), text('Size'), text('Brand'), text('Used for'), text('Care')], { name: 'Brushes and art tools', icon: '✏️', search: 'brush, pencil, pen, palette knife, easel' }),
        kind('Beads', [text('Material'), text('Size'), text('Color')], { search: 'jewelry, findings, craft' }),
        kind('Clay', [choice('Type', 'Polymer', 'Air dry', 'Ceramic', 'Other'), text('Color'), text('Brand'), text('How to use it')], { search: 'pottery, sculpt, polymer' }),
        kind('Resin', [choice('Type', 'Epoxy', 'UV', 'Other'), text('Brand'), text('Mix ratio'), text('Cure time'), date('Opened on')], { search: 'epoxy, mold, casting' }),
        kind('Wax', [choice('Type', 'Soy', 'Paraffin', 'Beeswax', 'Other'), text('Color'), text('Brand')], { search: 'candle, candles, encaustic' }),
        kind('Leather', [choice('Type', 'Veg tan', 'Chrome tan', 'Suede', 'Faux', 'Other'), text('Thickness'), text('Color'), text('Size')], { search: 'hide, leatherwork' }),
        kind('Other supplies', [text('Brand'), text('Color'), text('Used for')], { name: 'Other art supplies', search: 'glue, craft, glitter, markers' }),
      ] },
      { key: 'woodworking', name: 'Woodworking', area: 'woodworking', kinds: [
        kind('Wood', [text('Species'), number('Thickness', 'in'), number('Width', 'in'), choice('Form', 'Board', 'Sheet', 'Dowel', 'Offcut')], { icon: '🪵', unit: 'ft', search: 'lumber, plywood, board, oak, pine, maple' }),
        kind('Hardware', [choice('Type', 'Screws', 'Nails', 'Bolts', 'Hinges', 'Brackets', 'Other'), text('Size'), text('Finish')], { icon: '🔩', search: 'screws, nails, bolts, hinges' }),
        kind('Finishes and glue', [choice('Type', 'Stain', 'Oil', 'Varnish', 'Paint', 'Glue', 'Other'), text('Color'), date('Opened on'), text('How to use it')], { icon: '🧴', search: 'stain, varnish, wood glue, polyurethane' }),
        kind('Plans', [text('From'), link('Link')], { name: 'Woodworking plans', icon: '📐', search: 'plans, blueprint, project plans' }),
        kind('Other supplies', [text('Brand'), text('Used for')], { name: 'Other woodworking supplies', search: 'sandpaper, clamps, blades' }),
      ] },
    ],
  },
  {
    key: 'kitchen', name: 'Kitchen', about: 'Pots, pans, bakeware, tools and small appliances.', always: true, activity: 'Kitchen',
    kinds: [
      kind('Cookware', [
        choice('Material', 'Cast iron', 'Stainless steel', 'Non-stick', 'Carbon steel', 'Copper', 'Enamel', 'Aluminum', 'Ceramic', 'Glass', 'Other'),
        text('Maker'), text('Size'),
        when(text('Made'), IRON), when(choice('Condition', ...IRON_CONDITION), IRON), when(date('Last seasoned'), IRON),
        text('Care'),
      ], { icon: '🍳', safe: true, search: 'cast iron, skillet, frying pan, pot, pan, dutch oven, saucepan, stockpot, wok, griddle, grill pan, pots and pans' }),
      kind('Bakeware', [
        choice('Material', 'Glass', 'Ceramic', 'Metal', 'Stoneware', 'Silicone', 'Cast iron', 'Other'),
        text('Maker'), text('Size'),
        when(text('Made'), IRON), when(choice('Condition', ...IRON_CONDITION), IRON), when(date('Last seasoned'), IRON),
        text('Care'),
      ], { icon: '🥧', safe: true, search: 'cast iron, baking dish, casserole, sheet pan, cake pan, muffin tin, loaf pan, pie dish, baking' }),
      kind('Tools and utensils', [choice('Material', 'Stainless steel', 'Wood', 'Silicone', 'Plastic', 'Nylon', 'Other'), text('Maker'), text('Size or model'), text('Care')],
        { name: 'Kitchen tools and utensils', icon: '🔪', safe: true, search: 'knife, knives, spatula, whisk, ladle, tongs, peeler, grater, cutting board, measuring cups, utensils' }),
      kind('Small appliances', [text('Maker'), text('Model'), text('How to use it'), text('Care'), date('Warranty until'), link('Manual')],
        { safe: true, search: 'blender, mixer, toaster, air fryer, instant pot, slow cooker, crock pot, coffee maker, kettle, food processor, microwave' }),
    ],
  },
  {
    key: 'home', name: 'Home', about: 'Tools, clothes and linens, electronics, furniture and appliances.', always: true,
    sections: [
      { key: 'tools', name: 'Tools and repairs', kinds: [
        kind('Tools', [text('Brand'), text('Model'), date('Bought on'), text('Lent to'), date('Warranty until'), link('Manual')], { icon: '🧰', search: 'drill, hammer, saw, wrench, screwdriver, power tools, hand tools, ladder' }),
        kind('Paint', [text('Brand'), text('Color name'), text('Color code'), choice('Finish', 'Matt', 'Eggshell', 'Satin', 'Gloss'), text('Used in'), date('Opened on')], { icon: '🎨', search: 'wall paint, stain, primer, touch up' }),
        kind('Spares', [text('Fits'), text('Size or model')], { icon: '💡', search: 'light bulb, bulbs, filter, fuse, batteries, replacement, parts' }),
        kind('Other supplies', [text('Brand'), text('Used for'), text('Fits')], { name: 'Other repair supplies', search: 'tape, glue, screws, caulk, fasteners' }),
      ] },
      { key: 'clothes', name: 'Clothes and linens', activity: null, kinds: [
        kind('Clothes', [text('Size'), text('Whose'), choice('Type', 'Top', 'Bottom', 'Dress', 'Outerwear', 'Underwear', 'Sleepwear', 'Sportswear', 'Other'), text('Brand'), text('Color'),
          choice('Season', 'All year', 'Warm weather', 'Cold weather'), text('Care')], { icon: '👕', search: 'shirt, pants, jacket, coat, dress, jeans, sweater' }),
        kind('Shoes', [text('Size'), text('Whose'), text('Brand'), text('Color'), choice('Season', 'All year', 'Warm weather', 'Cold weather'), text('Care')], { icon: '👟', search: 'boots, sneakers, sandals' }),
        kind('Bedding', [choice('Size', 'Crib', 'Twin', 'Twin XL', 'Full', 'Queen', 'King', 'Cal King', 'Other'),
          choice('Type', 'Sheets', 'Duvet cover', 'Blanket', 'Pillowcase', 'Pillow', 'Comforter', 'Other'), text('For which bed or room'), text('Color'), text('Care')],
          { icon: '🛏', search: 'sheets, blanket, comforter, duvet, pillow, quilt, linens' }),
        kind('Towels and table linens', [choice('Type', 'Bath towel', 'Hand towel', 'Washcloth', 'Beach towel', 'Tablecloth', 'Napkins', 'Other'), text('Size'), text('Color'), text('Care')],
          { search: 'towel, tablecloth, napkins, linens, dish towel' }),
      ] },
      { key: 'electronics', name: 'Electronics', area: null, kinds: [
        kind('Devices', [text('Maker'), text('Model'), text('Serial number'), date('Bought on'), date('Warranty until'), text('Used by'), link('Manual')],
          { icon: '💻', search: 'computer, laptop, phone, tablet, tv, television, console, camera, monitor, router' }),
        kind('Cables and adapters', [choice('Type', 'USB', 'HDMI', 'Ethernet', 'Power', 'Audio', 'Video', 'Adapter', 'Other'), text('Connectors'), number('Length', 'ft')], { icon: '🔌', search: 'cord, usb, hdmi, charger cable' }),
        kind('Components', [choice('Type', 'Resistor', 'Capacitor', 'LED', 'Chip', 'Sensor', 'Board', 'Switch', 'Other'), text('Value'), text('Part number'), text('Where it is from')],
          { icon: '🎛️', unit: 'pc', search: 'resistor, capacitor, led, arduino, raspberry pi, parts' }),
        kind('Batteries', [choice('Type', 'AA', 'AAA', 'C', 'D', '9V', 'Coin cell', 'Rechargeable pack', 'Other'), text('Fits'), yesNo('Rechargeable')], { search: 'aa, aaa, 9v, coin cell, rechargeable' }),
        kind('Chargers', [text('Fits'), text('Connector'), text('Output')], { search: 'charging, power adapter, power brick, wall charger' }),
      ] },
      { key: 'furniture', name: 'Furniture and appliances', activity: null, kinds: [
        kind('Furniture', [text('Maker'), text('Material'), text('Size'), text('Care')], { search: 'couch, sofa, chair, table, desk, bed, shelf, bookcase, dresser, bench, doormat, rug' }),
        kind('Large appliances', [text('Maker'), text('Model'), text('How to use it'), text('Care'), date('Warranty until'), link('Manual')],
          { search: 'fridge, refrigerator, freezer, washer, dryer, washing machine, dishwasher, oven, stove, range, water heater, furnace, microwave' }),
        kind('Lamps and lighting', [text('Bulb'), text('Size'), text('Maker')], { search: 'lamp, light, bulb, fixture, chandelier' }),
        kind('Decor', [text('Maker'), text('Size'), text('Care')], { search: 'art, frame, vase, mirror, curtains, pillow, candle, doormat, rug' }),
      ] },
    ],
  },
  {
    key: 'car', name: 'Car', about: 'Vehicles, fluids, filters, parts and tools.', area: 'car',
    kinds: [
      kind('Vehicles', [text('Make'), text('Model'), number('Year'), text('VIN'), text('License plate'), text('Tire size'), text('Oil type'), date('Registration expires')],
        { icon: '🚗', search: 'car, truck, van, suv, motorcycle, trailer, boat' }),
      kind('Fluids', [choice('Type', 'Motor oil', 'Coolant', 'Brake fluid', 'Transmission fluid', 'Washer fluid', 'Other'), text('Grade or part number'), text('Fits'), text('Brand')],
        { icon: '🛢️', unit: 'qt', search: 'oil, coolant, antifreeze, brake fluid, washer fluid' }),
      kind('Filters', [choice('Type', 'Oil', 'Air', 'Cabin', 'Fuel', 'Other'), text('Part number'), text('Fits'), text('Brand')], { search: 'oil filter, air filter, cabin filter' }),
      kind('Parts and spares', [text('Part'), text('Part number'), text('Fits'), text('Brand'), yesNo('New'), date('Bought on')], { name: 'Car parts and spares', icon: '⚙️', search: 'brake pads, wipers, battery, spark plugs, tire, belt' }),
      kind('Car tools', [text('Brand'), text('Size'), choice('Type', 'Wrench', 'Socket', 'Jack', 'Jack stands', 'Diagnostic', 'Other'), text('Lent to')], { icon: '🔧', search: 'jack, wrench, socket, jumper cables, tire gauge' }),
    ],
  },
  {
    key: 'garden', name: 'Garden', about: 'Seeds, plants, soil, pots and tools.', area: 'gardening',
    kinds: [
      kind('Seeds', [text('Variety'), text('From'), date('Packed for'), text('Sow'), number('Days to harvest')], { icon: '🌱', unit: 'packet', search: 'seed, seed packet, vegetable seeds, flower seeds' }),
      kind('Plants', [text('Variety'), choice('Lives', 'Indoors', 'Outdoors', 'Greenhouse'), date('Planted on'), text('Light'), text('Watering')], { icon: '🪴', search: 'houseplant, tree, shrub, flowers, herbs' }),
      kind('Soil and feed', [choice('Type', 'Compost', 'Potting mix', 'Fertilizer', 'Mulch', 'Other'), text('Used for'), date('Opened on')], { icon: '🧑‍🌾', search: 'dirt, fertilizer, compost, mulch, potting soil' }),
      kind('Pots and planters', [text('Size'), text('Material'), yesNo('Has drainage holes')], { search: 'pot, planter, container, raised bed' }),
      kind('Garden tools', [text('Brand'), text('Used for'), text('Care'), text('Lent to')], { search: 'shovel, trowel, rake, hoe, pruners, hose, wheelbarrow, sprinkler' }),
    ],
  },
  {
    key: 'outdoors', name: 'Outdoors', about: 'Camping, fishing, hunting and shooting, sports and bikes.',
    sections: [
      { key: 'camping', name: 'Camping', area: 'camping', kinds: [
        kind('Tents', [text('Brand'), number('Sleeps'), text('Seasons'), number('Weight', 'lb'), date('Last checked'), text('How to use it'), text('Care')], { search: 'tent, shelter, tarp, camper' }),
        kind('Sleeping gear', [choice('Type', 'Sleeping bag', 'Pad', 'Pillow', 'Liner', 'Hammock', 'Other'), text('Brand'), text('Rating'), text('Size'), text('Care')], { search: 'sleeping bag, pad, hammock, cot' }),
        kind('Camp kitchen', [choice('Type', 'Stove', 'Cooler', 'Cookset', 'Utensils', 'Water', 'Other'), text('Brand'), text('Size'), text('Fuel'), text('How to use it'), text('Care')],
          { safe: true, search: 'camp stove, cooler, cook set, mess kit, fuel, propane, camping cookware' }),
        kind('Packs', [text('Brand'), text('Size'), number('Weight', 'lb'), text('Care')], { search: 'backpack, daypack, bag, hiking pack' }),
        kind('Other gear', [text('Type'), text('Brand'), text('Size'), date('Last checked')], { name: 'Other camping gear', search: 'lantern, headlamp, flashlight, hiking, knife, compass' }),
      ] },
      { key: 'fishing', name: 'Fishing', area: 'fishing', kinds: [
        kind('Rods and reels', [choice('Type', 'Rod', 'Reel', 'Combo'), text('Brand'), text('Model'), text('Length'), text('Line weight'), text('For which fish'), text('Care')], { search: 'fishing rod, reel, combo, pole, spinning, baitcasting' }),
        kind('Lures and hooks', [choice('Type', 'Lure', 'Hook', 'Jig', 'Fly', 'Other'), text('Brand'), text('Size'), text('Color'), text('For which fish')], { search: 'lure, hook, jig, fly, bait, tackle, spinner' }),
        kind('Line', [choice('Type', 'Mono', 'Fluoro', 'Braid', 'Other'), number('Test', 'lb'), text('Brand'), number('Length', 'yd')], { name: 'Fishing line', search: 'fishing line, braid, mono, leader' }),
        kind('Other gear', [choice('Type', 'Net', 'Tackle box', 'Tools', 'Waders', 'Other'), text('Brand'), text('Size')], { name: 'Other fishing gear', search: 'net, tackle box, waders, pliers, fishing' }),
      ] },
      { key: 'hunting', name: 'Hunting and shooting', area: 'hunting', kinds: [
        // The model, serial number, where and when it was bought, the price, the photo and the receipt are a thing's home records.
        kind('Firearms', [choice('Type', 'Rifle', 'Shotgun', 'Handgun', 'Muzzleloader', 'Air gun', 'Bow and crossbow'), text('Maker'), text('Caliber or gauge')], { icon: '🎯', guard: 'firearm', search: 'gun, rifle, shotgun, pistol, handgun, bow' }),
        kind('Ammunition', [text('Caliber or gauge'), text('Brand'), text('Load')], { icon: '📦', unit: 'rounds', guard: 'ammo', search: 'ammo, rounds, shells, bullets, cartridges' }),
        kind('Hunting gear', [choice('Type', 'Blind or stand', 'Clothing', 'Optics', 'Call', 'Knife', 'Pack', 'Game bags', 'Other'), text('Brand'), text('Size')], { icon: '🦌', search: 'blind, stand, camo, binoculars, scope, game calls' }),
      ] },
      { key: 'sports', name: 'Sports and bikes', area: 'sports', kinds: [
        kind('Bikes', [text('Maker'), text('Model'), text('Frame size'), text('Serial number'), text('Whose'), date('Last serviced')], { icon: '🚲', search: 'bicycle, bike, e-bike, scooter' }),
        kind('Sports gear', [text('Sport'), text('Whose'), text('Size'), text('Brand')], { icon: '⚽', search: 'ball, bat, glove, helmet, skates, skis, racket, balls' }),
      ] },
    ],
  },
  {
    key: 'music', name: 'Music', about: 'Instruments, strings, sheet music and audio gear.', area: 'music',
    kinds: [
      kind('Instruments', [text('Maker'), text('Model'), text('Serial number'), choice('Kind', 'Guitar', 'Bass', 'Keyboard', 'Violin', 'Winds', 'Brass', 'Drums', 'Other'), date('Bought on'), text('Played by'), text('Care')],
        { icon: '🎸', search: 'guitar, piano, violin, drums, trumpet, flute, ukulele' }),
      kind('Strings, reeds and supplies', [choice('Type', 'Strings', 'Reeds', 'Picks', 'Rosin', 'Sticks', 'Cables', 'Other'), text('Fits'), text('Gauge or strength'), text('Brand')], { icon: '🎵', search: 'strings, reeds, picks, rosin, drumsticks' }),
      kind('Sheet music', [text('Title'), text('Composer'), text('Instrument'), choice('Format', 'Paper', 'PDF', 'Book')], { icon: '🎼', search: 'music books, songbook, score' }),
      kind('Audio gear', [text('Maker'), text('Model'), text('Serial number'), date('Bought on'), date('Warranty until'), link('Manual')], { icon: '🎧', search: 'speaker, amp, microphone, headphones, mixer, turntable' }),
    ],
  },
  {
    key: 'writing', name: 'Writing and study', about: 'Notebooks, study materials, writing supplies and paper.', area: 'writing',
    kinds: [
      kind('Notebooks and journals', [text('Title'), text('Author'), choice('Kind', 'Notebook', 'Journal'), number('Pages'), yesNo('Filled or finished'), date('Started on')], { icon: '📚', search: 'diary, notepad, planner' }),
      kind('Study materials', [text('Subject'), text('Course or class'), choice('Format', 'Flash cards', 'Workbook', 'Printout', 'Digital'), text('Used by'), date('Due on')], { icon: '🎓', search: 'textbook, flash cards, homework, school' }),
      kind('Writing supplies', [choice('Type', 'Pen', 'Pencil', 'Ink', 'Marker', 'Other'), text('Color'), text('Brand')], { icon: '✒️', unit: 'pc', search: 'pen, pencil, ink, markers, highlighter' }),
      kind('Paper', [choice('Type', 'Printer', 'Notepad', 'Cardstock', 'Envelopes', 'Other'), text('Size'), text('Color')], { name: 'Writing paper', search: 'printer paper, notepad, envelopes, stationery' }),
    ],
  },
];

/** Project kinds that are not in Things: things people do, with no kind of thing of their own. */
export const PROJECT_ONLY_KINDS = ['Cooking and baking', 'Home repair'] as const;

// ---------- built from the drafts, and checked when the app starts ----------

function build(): { groups: ReadyGroup[]; all: ReadyKind[] } {
  const all: ReadyKind[] = [];
  const make = (draft: Draft, node: string, group: string, section: string | null, activity: string | null): ReadyKind => {
    const { label, fields, options } = draft;
    const guard = options.guard ?? null;
    const ready: ReadyKind = {
      key: `${node}.${slug(label)}`, label, name: options.name ?? label, icon: options.icon ?? null, unit: options.unit ?? null, fields,
      search: (options.search ?? '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean),
      guard, safe_for: Boolean(options.safe), activity: guard ? null : activity, group, section,
    };
    all.push(ready);
    return ready;
  };
  const groups = DRAFT.map((g): ReadyGroup => {
    const sections = (g.sections ?? []).map((s): ReadySection => {
      const activity = s.activity === undefined ? s.name : s.activity;
      return { key: s.key, name: s.name, area: s.area ?? null, kinds: s.kinds.map((k) => make(k, s.key, g.key, s.key, activity)) };
    });
    const activity = g.activity === undefined ? g.name : g.activity;
    return {
      key: g.key, name: g.name, about: g.about, area: g.area ?? null, always: Boolean(g.always), sections,
      kinds: (g.kinds ?? []).map((k) => make(k, g.key, g.key, null, activity)),
    };
  });
  return { groups, all };
}
const built = build();

/** Every group, in the order people see them. */
export const GROUPS: ReadyGroup[] = built.groups;
/** Every ready-made kind, in the order of the tree. */
export const READY_KINDS: ReadyKind[] = built.all;
/** The Things page headings, in order. The person's own kinds go under "Other", last. */
export const KIND_GROUPS: string[] = GROUPS.map((g) => g.name);

const byKey = new Map(READY_KINDS.map((k) => [k.key, k]));
const byName = new Map(READY_KINDS.map((k) => [labelKey(k.name), k]));

export const readyByKey = (key: string): ReadyKind | undefined => byKey.get(key);
/** The ready-made kind with this name (capitals and spacing don't matter), if there is one. */
export const readyByName = (name: string): ReadyKind | undefined => byName.get(labelKey(name));
export const groupNamed = (key: string): ReadyGroup | undefined => GROUPS.find((g) => g.key === key);
export const sectionOf = (kind: ReadyKind): ReadySection | undefined => GROUPS.flatMap((g) => g.sections).find((s) => s.key === kind.section);

/** Which Things heading a kind goes under, by its ready-made name; null for one of the person's own. */
export function groupOfKind(name: string): string | null {
  const found = readyByName(name);
  return found ? groupNamed(found.group)!.name : null;
}
/** The private kind a name is ("Firearms", "Ammunition"), however it was made. */
export const guardOfKindName = (name: string): Guard | null => readyByName(name)?.guard ?? null;

/**
 * The kinds of project, in order: each section's name, and the name of each group with no sections. Clothes and linens, and
 * Furniture and appliances, are left out (nothing is gear for them). Two project-only kinds follow.
 */
export const PROJECT_KINDS: string[] = [
  ...new Set([...READY_KINDS.filter((k) => k.activity).map((k) => k.activity!), ...PROJECT_ONLY_KINDS]),
];

/** Ready-made kinds whose words (name, label, section, group and the extra words) hold every word typed. */
export function searchReady(query: string): ReadyKind[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
  if (words.length === 0) return [];
  return READY_KINDS.filter((k) => {
    const hay = [k.name, k.label, groupNamed(k.group)!.name, sectionOf(k)?.name ?? '', ...k.search].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
