/**
 * A year of made-up life for the demo household, ending today.
 *
 * Everything here is worked out from "today" and a fixed seed, never from the clock or from chance, so the same day
 * always builds the same year, and two days a whole number of weeks apart (52 weeks, to be exact) build the same year
 * shifted. Seasons come from `phase`, a day's place in a 52-week turn of the year, not from the calendar month, for
 * that reason. All names are made up; nothing here reaches outside; money is whole cents.
 */
import type { Db } from '../../core/src/index.ts';
import { addDays, dayNumber } from '../../core/src/small.ts';

export type Clock = () => Date;

// ---------- chance that always comes out the same ----------

/** A small random-number maker with a fixed start (mulberry32). The same seed gives the same numbers, always. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** A whole number from `low` up to and including `high`. */
    between: (low: number, high: number) => low + Math.floor(next() * (high - low + 1)),
    /** True about `p` of the time. */
    chance: (p: number) => next() < p,
    pick: <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
  };
}
export type Rng = ReturnType<typeof seeded>;

// ---------- days and seasons ----------

/** A Monday, the start of the 52-week turn that `phase` counts from. */
const ANCHOR = dayNumber('2024-01-01');
const mod = (n: number, m: number) => ((n % m) + m) % m;
/** Where a day sits in a 364-day turn of the year: 0 is about January 1, 182 about July 1. Its weekday is `phase % 7` (0 is Monday). */
export const phase = (day: string) => mod(dayNumber(day) - ANCHOR, 364);
/** The weeks around the end of the year, when more is spent and more is planned. */
export const bigSeason = (day: string) => phase(day) >= 332 || phase(day) < 3;
/** 1 in the middle of the winter, 0 in the middle of the summer: for the heating and the cooling. */
export const coldness = (day: string) => Math.abs(mod(phase(day) + 182, 364) - 182) / 182;
/** The latest day on or before `by` that sits at `at` in the turn of the year. */
export const lastWith = (by: string, at: number) => addDays(by, -mod(phase(by) - at, 364));

/** The day rent was last due: told by the turn of the year, up to 29 days back, so the same year comes out each night. */
export const rentDue = (today: string) => addDays(today, -(phase(today) % 30));

/** The next day, today included, that sits at `at` in the turn of the year. */
export const nextWith = (from: string, at: number) => addDays(from, mod(at - phase(from), 364));

/**
 * The year's three trips, each on its own days in its own season (a spot run in the fall, a beach week in the
 * summer, a deer hunt in the cold months), the latest one that is already over. The days are the ones the
 * demo's trips start on, so they belong with the real date but are never the same as the coming trip.
 */
export function pastTrips(today: string) {
  const by = addDays(today, -3);
  // The turn of the year is 364 days, so a trip can land a day or two more than a year back: then it moves a week on.
  const inYear = (day: string) => (dayNumber(today) - dayNumber(day) > 365 ? addDays(day, 7) : day);
  // The trip that is coming gets a year of its own, in the calendar year it falls in. A trip already over in that same
  // calendar year (a deer hunt on Dec 4, with the next one on Dec 26) would be taken for the coming year, not last
  // year's, so it moves back to the year before, then forward by weeks while it is still more than a year ago.
  const comingYear = addDays(today, 18).slice(0, 4);
  const lastYear = (day: string) => {
    if (day.slice(0, 4) !== comingYear) return day;
    let d = addDays(day, -364);
    while (dayNumber(today) - dayNumber(d) > 365 && addDays(d, 7).slice(0, 4) !== comingYear) d = addDays(d, 7);
    return d;
  };
  const spotDay = lastYear(inYear(lastWith(by, 271)));
  const beachDay = lastYear(inYear(lastWith(by, 194)));
  const deerDay = lastYear(inYear(lastWith(by, 340)));
  return {
    spot: { day: spotDay, end: addDays(spotDay, 1) },
    beach: { day: beachDay, end: addDays(beachDay, 7) },
    deer: { day: deerDay, end: addDays(deerDay, 2) },
    /** The spring week the kids are off school: everyone is home and the routines slip. */
    springBreak: { day: lastWith(addDays(today, -2), 74), end: addDays(lastWith(addDays(today, -2), 74), 6) },
  };
}

// ---------- the sample recipes ----------

const METHODS: Record<string, string> = {
  soup: 'Soften the onion in a little oil.\nAdd everything else and simmer for 25 minutes.\nTaste and add salt.',
  skillet: 'Heat a large skillet over medium heat.\nCook the main ingredients until done, stirring now and then.\nAdd the rest and cook until hot.',
  bake: 'Heat the oven to 375°F.\nMix everything in a baking dish.\nBake for 30 to 40 minutes, until set.',
  slow: 'Put everything in the slow cooker.\nCook on low for 6 to 8 hours.\nStir and serve.',
  salad: 'Chop everything.\nToss with the dressing or mayonnaise.\nChill for 20 minutes before serving.',
  grill: 'Heat the grill.\nSeason and grill until cooked through.\nRest for 5 minutes, then serve.',
};

// title | servings | ingredients | method | tag
const RECIPES = `Chicken and rice casserole|6|2 cups rice;1.5 lb chicken breast;1 can cream of mushroom soup;2 cups broth;1 cup frozen peas|bake|weeknight
Black bean chili|6|2 cans black beans;1 can diced tomatoes;1 onion;2 tbsp chili powder;1 tsp cumin|soup|winter
Spaghetti with meat sauce|6|1 lb spaghetti;1 lb ground beef;1 jar marinara;1 onion;2 cloves garlic|skillet|weeknight
Veggie fried rice|4|3 cups cooked rice;2 eggs;1 cup frozen mixed vegetables;3 tbsp soy sauce;2 scallions|skillet|weeknight
Pancakes|4|2 cups flour;2 tbsp sugar;2 tsp baking powder;1.5 cups milk;1 egg|skillet|breakfast
Baked potato bar|4|4 large potatoes;1 cup shredded cheese;1/2 cup sour cream;4 strips bacon;2 scallions|bake|weeknight
Chicken noodle soup|6|2 chicken breasts;3 carrots;3 celery stalks;8 oz egg noodles;8 cups broth|soup|winter
Tuna salad sandwiches|4|2 cans tuna;1/4 cup mayonnaise;1 celery stalk;8 slices bread|salad|lunch
Beef and broccoli|4|1 lb flank steak;3 cups broccoli;3 tbsp soy sauce;1 tbsp cornstarch;2 cloves garlic|skillet|weeknight
Mac and cheese|6|1 lb macaroni;3 cups shredded cheddar;2 cups milk;3 tbsp butter;2 tbsp flour|bake|comfort
Banana bread|10|3 ripe bananas;2 cups flour;3/4 cup sugar;1 egg;1/3 cup melted butter|bake|baking
Oatmeal with apples|4|2 cups oats;4 cups milk;2 apples;1 tsp cinnamon;2 tbsp brown sugar|skillet|breakfast
Greek salad|4|2 cucumbers;3 tomatoes;1/2 red onion;1 cup feta;1/2 cup olives|salad|summer
Grilled chicken thighs|4|2 lb chicken thighs;2 tbsp olive oil;1 tsp paprika;1 tsp garlic powder;1 lemon|grill|summer
Corn on the cob|6|6 ears corn;3 tbsp butter;1 tsp salt|grill|summer
Coleslaw|8|1 head cabbage;2 carrots;1/2 cup mayonnaise;2 tbsp vinegar;1 tbsp sugar|salad|summer
Peach cobbler|8|6 peaches;1 cup flour;1 cup sugar;1 cup milk;1/2 cup butter|bake|dessert
Red beans and rice|6|1 lb red beans;1 onion;1 bell pepper;1 lb sausage;2 cups rice|slow|comfort
Pulled pork sandwiches|8|3 lb pork shoulder;1 cup barbecue sauce;8 buns;1 onion|slow|sunday
Slow cooker beef stew|6|2 lb stew beef;4 potatoes;4 carrots;1 onion;4 cups broth|slow|winter
Breakfast burritos|6|8 eggs;6 tortillas;1 cup shredded cheese;1 cup black beans;1/2 cup salsa|skillet|breakfast
Lentil soup|6|1.5 cups lentils;2 carrots;1 onion;2 cloves garlic;6 cups broth|soup|winter
Caprese pasta|4|12 oz pasta;2 cups cherry tomatoes;8 oz mozzarella;1/2 cup basil;3 tbsp olive oil|salad|summer
Turkey meatballs|6|1 lb ground turkey;1/2 cup breadcrumbs;1 egg;1/4 cup parmesan;1 jar marinara|bake|weeknight
Sweet potato fries|4|3 sweet potatoes;2 tbsp olive oil;1 tsp paprika;1/2 tsp salt|bake|side
Tomato basil soup|4|1 can crushed tomatoes;2 cups broth;1/2 cup cream;1/4 cup basil;1 onion|soup|winter
Egg salad|4|6 eggs;3 tbsp mayonnaise;1 tsp mustard;1 celery stalk|salad|lunch
Quesadillas|4|4 tortillas;2 cups shredded cheese;1 can black beans;1 bell pepper|skillet|weeknight
Chocolate chip cookies|24|2.25 cups flour;1 cup butter;3/4 cup sugar;3/4 cup brown sugar;2 eggs;2 cups chocolate chips|bake|baking
Roast chicken with vegetables|6|1 whole chicken;4 potatoes;4 carrots;2 tbsp olive oil;1 lemon|bake|sunday
Shrimp and grits|4|1 lb shrimp;1 cup grits;4 cups water;1 cup shredded cheese;4 strips bacon|skillet|weeknight
Cornbread|8|1 cup cornmeal;1 cup flour;1 tbsp baking powder;1 cup milk;1 egg;1/4 cup oil|bake|side
Collard greens|6|2 bunches collards;4 strips bacon;1 onion;2 cups broth;1 tbsp vinegar|slow|side
Fish tacos|4|1 lb white fish;8 tortillas;2 cups shredded cabbage;1 lime;1/2 cup sour cream|skillet|weeknight
Chicken salad|4|2 cups cooked chicken;1/3 cup mayonnaise;1 apple;1/4 cup pecans;1 celery stalk|salad|lunch
Stuffed peppers|6|6 bell peppers;1 lb ground beef;1 cup cooked rice;1 can diced tomatoes;1 cup shredded cheese|bake|weeknight
French toast|4|8 slices bread;4 eggs;1 cup milk;1 tsp cinnamon;1 tsp vanilla|skillet|breakfast
Hamburgers|4|1.5 lb ground beef;4 buns;4 slices cheese;1 tomato;lettuce|grill|summer
Potato salad|8|3 lb potatoes;3 eggs;1/2 cup mayonnaise;1 tbsp mustard;1 celery stalk|salad|summer
Vegetable stir fry|4|3 cups mixed vegetables;3 tbsp soy sauce;1 tbsp ginger;2 cloves garlic;2 cups cooked rice|skillet|weeknight
Baked ziti|8|1 lb ziti;1 jar marinara;15 oz ricotta;2 cups mozzarella|bake|comfort
Applesauce|6|6 apples;1/2 cup water;1 tsp cinnamon;2 tbsp sugar|slow|side
Hot chocolate|4|4 cups milk;1/3 cup cocoa;1/3 cup sugar;1 tsp vanilla|skillet|winter
Lemonade|8|6 lemons;1 cup sugar;8 cups water|salad|summer
Deviled eggs|12|6 eggs;3 tbsp mayonnaise;1 tsp mustard;paprika|salad|side
Chicken and dumplings|6|3 cups cooked chicken;6 cups broth;2 cups flour;2/3 cup milk;2 carrots|soup|comfort
Zucchini bread|10|2 cups grated zucchini;2 cups flour;3/4 cup sugar;2 eggs;1/2 cup oil|bake|baking
Chili cheese dogs|6|6 hot dogs;6 buns;1 can chili;1 cup shredded cheese|grill|weeknight
Taco soup|6|1 lb ground beef;1 can corn;1 can black beans;1 can diced tomatoes;2 tbsp taco seasoning|soup|winter
Pizza night|4|1 lb pizza dough;1 cup pizza sauce;2 cups mozzarella;pepperoni|bake|friday
Egg drop soup|4|4 cups broth;2 eggs;1 tbsp cornstarch;2 scallions|soup|lunch
Pasta salad|8|1 lb rotini;1 cucumber;1 cup cherry tomatoes;1/2 cup Italian dressing;1 cup cheese cubes|salad|summer
Baked salmon|4|4 salmon fillets;2 tbsp olive oil;1 lemon;1 tsp dill|bake|weeknight
Pumpkin muffins|12|1 can pumpkin;2 cups flour;3/4 cup sugar;2 eggs;1/3 cup oil;1 tsp cinnamon|bake|baking`.split('\n').map((line) => {
  const [title, servings, ingredients, method, tag] = line.split('|') as [string, string, string, string, string];
  return { title, servings: Number(servings), ingredients_text: ingredients.split(';').join('\n'), steps_text: METHODS[method]!, tags: [tag] };
});

// ---------- the sample collection: made-up shelves of real, well-known titles ----------

const BOOKS = `To Kill a Mockingbird|Harper Lee|1960
Charlotte's Web|E.B. White|1952
Where the Wild Things Are|Maurice Sendak|1963
Matilda|Roald Dahl|1988
Holes|Louis Sachar|1998
The Giver|Lois Lowry|1993
Hatchet|Gary Paulsen|1986
Bridge to Terabithia|Katherine Paterson|1977
Charlie and the Chocolate Factory|Roald Dahl|1964
The Phantom Tollbooth|Norton Juster|1961
Dune|Frank Herbert|1965
The Martian|Andy Weir|2011
Ender's Game|Orson Scott Card|1985
Fahrenheit 451|Ray Bradbury|1953
1984|George Orwell|1949
Pride and Prejudice|Jane Austen|1813
Jane Eyre|Charlotte Brontë|1847
Little Women|Louisa May Alcott|1868
The Great Gatsby|F. Scott Fitzgerald|1925
Of Mice and Men|John Steinbeck|1937
The Old Man and the Sea|Ernest Hemingway|1952
Sula|Toni Morrison|1973
Beloved|Toni Morrison|1987
The Color Purple|Alice Walker|1982
Born a Crime|Trevor Noah|2016
The Glass Castle|Jeannette Walls|2005
Braiding Sweetgrass|Robin Wall Kimmerer|2013
The Omnivore's Dilemma|Michael Pollan|2006
Mastering the Art of French Cooking|Julia Child|1961
Simple|Yotam Ottolenghi|2018
Atomic Habits|James Clear|2018
The Hunger Games|Suzanne Collins|2008
Harry Potter and the Sorcerer's Stone|J.K. Rowling|1997
The Hitchhiker's Guide to the Galaxy|Douglas Adams|1979
Gone Girl|Gillian Flynn|2012
Rebecca|Daphne du Maurier|1938
The Westing Game|Ellen Raskin|1978
The Hound of the Baskervilles|Arthur Conan Doyle|1902
Treasure Island|Robert Louis Stevenson|1883
Anne of Green Gables|L.M. Montgomery|1908
Little House on the Prairie|Laura Ingalls Wilder|1935
Winnie-the-Pooh|A.A. Milne|1926
The Wind in the Willows|Kenneth Grahame|1908
Watership Down|Richard Adams|1972
Island of the Blue Dolphins|Scott O'Dell|1960
Wonder|R.J. Palacio|2012
Diary of a Wimpy Kid|Jeff Kinney|2007
Dog Man|Dav Pilkey|2016
The Wild Robot|Peter Brown|2016
Sapiens|Yuval Noah Harari|2011`;
const FILMS = `The Princess Bride|Rob Reiner|1987
Back to the Future|Robert Zemeckis|1985
E.T. the Extra-Terrestrial|Steven Spielberg|1982
Jaws|Steven Spielberg|1975
Jurassic Park|Steven Spielberg|1993
The Goonies|Richard Donner|1985
Ghostbusters|Ivan Reitman|1984
Toy Story|John Lasseter|1995
Finding Nemo|Andrew Stanton|2003
The Incredibles|Brad Bird|2004
Up|Pete Docter|2009
Inside Out|Pete Docter|2015
Moana|Ron Clements|2016
Frozen|Chris Buck|2013
The Lion King|Roger Allers|1994
My Neighbor Totoro|Hayao Miyazaki|1988
Kiki's Delivery Service|Hayao Miyazaki|1989
Howl's Moving Castle|Hayao Miyazaki|2004
Ponyo|Hayao Miyazaki|2008
WALL-E|Andrew Stanton|2008
Ratatouille|Brad Bird|2007
Spider-Man: Into the Spider-Verse|Bob Persichetti|2018
The Wizard of Oz|Victor Fleming|1939
Singin' in the Rain|Stanley Donen|1952
Casablanca|Michael Curtiz|1942
Rear Window|Alfred Hitchcock|1954
Some Like It Hot|Billy Wilder|1959
Raiders of the Lost Ark|Steven Spielberg|1981
Star Wars|George Lucas|1977
The Empire Strikes Back|Irvin Kershner|1980
Apollo 13|Ron Howard|1995
Hidden Figures|Theodore Melfi|2016
The Sandlot|David Mickey Evans|1993
Field of Dreams|Phil Alden Robinson|1989
Groundhog Day|Harold Ramis|1993
Paddington 2|Paul King|2017
Knives Out|Rian Johnson|2019
Mrs. Doubtfire|Chris Columbus|1993`;
const MUSIC = `Abbey Road|The Beatles|1969
Rubber Soul|The Beatles|1965
Blue|Joni Mitchell|1971
Kind of Blue|Miles Davis|1959
Thriller|Michael Jackson|1982
Purple Rain|Prince|1984
Born to Run|Bruce Springsteen|1975
Graceland|Paul Simon|1986
Tapestry|Carole King|1971
Songs in the Key of Life|Stevie Wonder|1976
What's Going On|Marvin Gaye|1971
Court and Spark|Joni Mitchell|1974
Hotel California|Eagles|1976
Bridge over Troubled Water|Simon & Garfunkel|1970
Harvest|Neil Young|1972
Exile on Main St.|The Rolling Stones|1972
Nevermind|Nirvana|1991
Jagged Little Pill|Alanis Morissette|1995
Lemonade|Beyoncé|2016
1989|Taylor Swift|2014
Folklore|Taylor Swift|2020
Pet Sounds|The Beach Boys|1966
Legend|Bob Marley and the Wailers|1984
Greatest Hits|Dolly Parton|1982
At Folsom Prison|Johnny Cash|1968
Wildflowers|Tom Petty|1994
Sweet Baby James|James Taylor|1970
Blue Train|John Coltrane|1958`;
const GAMES = `Catan||1995
Carcassonne||2000
Pandemic||2008
Codenames||2015
Azul||2017
Uno||1971
Monopoly||1935
Scrabble||1948
Clue||1949
Jenga||1983
Sorry!||1934
Candy Land||1949
Connect Four||1974
Mario Kart 8|Nintendo|2014
Stardew Valley|ConcernedApe|2016`;
const SHOWS = `Bluey||2018
Mister Rogers' Neighborhood||1968
Sesame Street||1969
The Great British Baking Show||2010
Planet Earth||2006
Cosmos||1980
Avatar: The Last Airbender||2005
Gilmore Girls||2000
Parks and Recreation||2009
The Office||2005
Ted Lasso||2020
Schitt's Creek||2015
Brooklyn Nine-Nine||2013`;

const lines = (text: string) => text.split('\n').map((l) => l.split('|') as [string, string, string]);

/** The titles of a type, each with a year; creator left blank when the line has none. */
export const SHELVES = {
  book: lines(BOOKS), film: lines(FILMS), music: lines(MUSIC), game: lines(GAMES), show: lines(SHOWS),
};
export const SAMPLE_RECIPES = RECIPES;
export type { Db };

/** What the year needs to know about the household that `fill` in demo.ts has already made. */
export type YearContext = {
  db: Db; me: number; today: string; clock: Clock;
  hankUser: number; hank: number; loretta: number; george: number; pepper: number;
  places: Record<string, number>;
  /** The trip that has a coming year already, by its name, so its past year can be told. */
  comingTrip: string;
};


export type Ago = (n: number) => string;
export type Away = (day: string) => boolean;
export type Factor = (daysAgo: number) => number;
