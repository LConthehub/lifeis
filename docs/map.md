# A map of the Life Is code

This map is for the owner. Its job is simple: when something breaks, you find the few files it lives in and tell a
helper (a person you hire, or an AI model) where to look. You do not need to read any code.

All paths are from the top folder of the project. A "helper" can open any path below as written.

## The big picture

Life Is has four parts.

1. **core** (`core/src`). All the logic. What a recipe is, how a grocery list is made, when a chore is due. Each file
   starts with a short comment in plain words saying what it does.
2. **server** (`server/src`). The program that runs in Docker. It answers the pages over the web, and it signs
   people in. It holds almost no logic of its own. It passes requests to core.
3. **frontend** (`frontend/src`). The pages people see and tap. Built with React (a tool for making web pages).
   `frontend/src/pages` has one file per page. `frontend/src/components` has the pieces pages share.
4. **The phone app** (`frontend/src/device` and `frontend/android`). The same pages, wrapped as an Android app. It
   can keep all data on the phone, with no server at all.

How a tap travels:

1. You tap a button on a page (a file in `frontend/src/pages`).
2. The page asks for an address that starts with `/api/...` (for example `/api/kitchen/grocery`).
3. A "routes" file in `server/src` answers that address. It reads what was sent and passes it on.
4. A file in `core/src` does the real work and reads or writes the database.
5. The database is one SQLite file (SQLite is a small database kept in a single file). It is locked with
   encryption.

In the phone app, steps 3 and 4 happen inside the phone. `frontend/src/device/answer.js` hands the page's request
to the same routes files the server uses.

Where data lives: on the server, in one encrypted database file under the data folder (in Docker, the volume
`lifeis_data`). The key that opens it is kept apart, in its own volume (`lifeis_keys`). Never run
`docker compose down -v`, because the `-v` deletes those volumes. On the phone, the database is on the phone.

## Where things live, by what people see

Each entry gives the page, the routes file, the core file, the tests, and the walk-throughs (a walk-through is a
script that opens a real browser and clicks through the app like a person).

Test files are in `core/tests` (logic) and `server/tests` (addresses). Walk-throughs are in `e2e/specs`, and each
name below is a file there ending in `.mjs`.

Many routes live in one big file, `server/src/everydayRoutes.ts`. It also hands out to the smaller routes files.

### Home (the front page)

- Page: `frontend/src/pages/Home.jsx`. Pieces: `frontend/src/components/DontForget.jsx`, `JotLine.jsx` ("Jot it down"),
  `GardenCard.jsx`, `FirstStep.jsx`
- Routes: `server/src/everydayRoutes.ts` (`/api/home`, `/api/home/cards` for what each person saves in
  Customize Home: hidden cards, order, and Wide or Normal in the `home_card_wide` setting)
- Core: `core/src/home.ts` (gathers cards from every section, in the order the person chose),
  `core/src/dontForget.ts` (the three quiet "don't forget" lines), `core/src/weather.ts` (off until the person
  turns it on)
- Tests: `core/tests/home.test.ts`, `dashboard.test.ts`, `dontForget.test.ts`; `server/tests/homeQueries.test.ts`
  (how many database queries the front page costs on the phone)
- Quick buttons (Shop, Cook, the project being worked on): `frontend/src/components/QuickButtons.jsx`, in the top bar on
  Home (beside "Life is home" from 768px up, a second line on a phone) and one gold button on every other page, adults only. `GET /api/home/quick` (`core/src/quick.ts`) says which
  buttons a person gets and what they lead to; `frontend/src/quickCook.js` picks today's meal by the hour. Their gold
  icon is `quick` in `components/Icon.jsx`, a stand-in until the owner draws one. Tests: `core/tests/quick.test.ts`,
  walk-through `quick-buttons`
- Walk-throughs: `home`, `dont-forget`, `home-order`

### Recipes and cooking

- Stars on recipes (go-to for the household, plus each person's own): `core/src/kitchen.ts` (`setStar`, `suggestMeals`, the `starred`
  filter of `listRecipes`), table `recipe_stars` and column `recipes.go_to` (migration 123), `components/RecipeStars.jsx`,
  the "Suggest a meal" button in `pages/Week.jsx`, the connector's `find_recipes` (`household_go_to`). Test `core/tests/staples.test.ts`.
- Pages: `frontend/src/pages/Recipes.jsx`. Pieces: `frontend/src/components/CookingView.jsx`, `CookTimers.jsx`,
  `RecipeFile.jsx`, `unpackRecipes.js`, `MealBoardPaste.jsx` (recipes and lists pasted from MealBoard's emails)
- Routes: `server/src/everydayRoutes.ts` (`/api/kitchen/recipes`), `server/src/cookingTimerRoutes.ts` and
  `server/src/cookTimers.ts` (cooking timers; they live in the server's memory, so a restart loses running ones)
- Core: `core/src/kitchen.ts` (recipes, week, pantry and groceries are all linked here), `recipeText.ts` (splitting
  typed recipes into lines and steps), `recipeFiles.ts` (recipes from other apps' files), `mealBoardPaste.ts`
  (reading text pasted from MealBoard's emails or messages), `recipeWeb.ts` (a recipe
  from a web page), `units.ts` (reading "1 1/2 cups"), `cookTimer.ts` (reading "simmer 12 minutes")
- Tests: `core/tests/kitchen.test.ts`, `recipeText.test.ts`, `recipeFiles.test.ts`, `mealBoardPaste.test.ts`, `recipeWeb.test.ts`,
  `units.test.ts`, `cookTimer.test.ts`, `recipePhotos.test.ts`; `server/tests/cookingTimers.test.ts`
- Walk-throughs: `cooking`, `recipe-photos`, `bring-in`
- Cooking mode (Start cooking: one big step, your place kept, a tab for each dish): pieces
  `frontend/src/components/CookingDish.jsx` and `frontend/src/cookingKeep.js` (the place kept on the device),
  routes `server/src/cookingModeRoutes.ts` (`/api/cooking`), core `core/src/cookingMode.ts`, tables `cooking_places`
  and `cooking_step_fixes`, tests `core/tests/cookingMode.test.ts`, walk-through `cooking-mode`. The dishes that
  stay on screen after the idle sign-out are held in `frontend/src/App.jsx`. Which
  layout fits (a phone upright, a phone sideways, a tablet) is decided in `frontend/src/cookShape.js`. What "Cook this meal" on
  the Week opens is `frontend/src/weekCook.js` (test `core/tests/weekCook.test.ts`); a meal with no recipe shows `MealAlone` in
  `CookingDish.jsx`, and no place is kept for it.
- Nutrition from ingredients (the Nutrition box on a recipe, Your portion, Check the matches, calories and protein beside a
  planned meal, and a pantry food's Nutrition, weighed in grams, ounces, cups or servings): pieces
  `frontend/src/components/NutritionBox.jsx`, `FoodPicker.jsx` (count a food as a USDA food, one of your recipes, or its label,
  read from its words or a photo on the device) and `FoodNumbers.jsx` (in the pantry's food view), routes
  `server/src/nutritionRoutes.ts` (`/api/kitchen/nutrition`), core `core/src/nutrition.ts` with the food table
  `core/src/foodTable.json` (USDA FoodData Central SR Legacy, public domain; rebuilt by
  `node scripts/food-table.mjs <folder of the USDA CSV files>`), the checked list `core/src/nutritionNames.ts` and label
  reading `core/src/nutritionLabel.ts`, tables `food_nutrition` (a person's match for a food, used by every recipe and the
  pantry: a USDA food, a label, or a recipe and how much it makes) and `recipe_nutrition_skips` (a food left out of one
  recipe), tests `core/tests/nutrition.test.ts` and `server/tests/nutrition.test.ts`, walk-through `nutrition`. A food with
  the name of one of your recipes counts as that recipe. Worked out each time from the lines as they are; nothing is sent
  anywhere. API keys reach these addresses as part of "recipes" (another app reads a recipe's numbers that way).
  Changing a match is part of the unlock (`PAID_KITCHEN` in `core/src/access.ts`).

### The week and prep reminders

- Page: `frontend/src/pages/Week.jsx`. Piece: `frontend/src/components/WeekTools.jsx`, `PrepSteps.jsx`, `DragToDay.jsx` (drag a meal or
  a calendar date to another day, and the Move button's day picker)
- Routes: `server/src/everydayRoutes.ts` (`/api/kitchen/plan`, `/api/prep/...`)
- Core: `core/src/kitchen.ts` (the week's meals), `core/src/prep.ts` ("thaw the chicken the night before")
- Tests: `core/tests/week.test.ts`, `prep.test.ts`
- Walk-throughs: `kitchen-week`, `prep`, `move-days`

### Groceries and shopping

- Page: `frontend/src/pages/Groceries.jsx`. Pieces: `frontend/src/components/groceryText.js`, `PasteList.jsx`,
  `ArrangeAisles.jsx`, `Scanner.jsx`, `BulkScan.jsx`
- Routes: `server/src/everydayRoutes.ts` (`/api/kitchen/grocery`), `server/src/shoppingRoutes.ts` (`/api/shopping`:
  prices, coupons, the running total, the trip budget, tax and treat money, and the price per pound)
- Core: `core/src/kitchen.ts` (the list itself), `core/src/shopping.ts` (prices, total, coupons), `core/src/trips.ts`
  (done shopping at a store: checkout puts what is in the buggy into the pantry once, through `kitchen.putAwayLines`, then it becomes spending, and the card after it with use-by days), `core/src/keepTimes.ts`
  (suggested use-by days), `core/src/receipt.ts` (reading a receipt)
- The list ready for the store: `/groceries?shop=1` (the Shop button) is the same page with `shopping` on: the stores to
  tap, the find box, big boxes to check (`storeRow`) and the way to finish. The find box (`data-find-box`) matches with
  `frontend/src/findOnList.js`; `/groceries?find=milk` opens with it filled in, which is where the top search leads.
  Test: `core/tests/quick.test.ts`, walk-through `quick-buttons`
- Tests: `core/tests/shopping.test.ts`, `groceryText.test.ts`, `aisles.test.ts`, `receipt.test.ts`,
  `receipts.test.ts`, `budgetTrips.test.ts`, `atHomeAndTripCard.test.ts`, `tripUseBy.test.ts`, `checkout.test.ts`
- In the store (price tag button, price per pound, the trip budget bar, treat money): `frontend/src/pages/Groceries.jsx`
  (`PriceTag`, `TripMoneyForm`, the buggy bar), `frontend/src/components/priceTag.js` (reads a tag's words),
  `core/src/shopping.ts` (`trip`, `setTripBudget`, `setMarks`, `setPrice` with `per_lb_cents`, migration 118)
- SNAP tags (off by default, free): `core/src/snap.ts` holds the general rules (`snapRule`: home food counts; hot food, alcohol, tobacco, vitamins and
  non-food do not; unknown is null), the household setting (`settings` key `snap_on`, only a person in charge changes it) and the hand fix
  (`ingredients.snap` 'yes' or 'no', migration 128). `shopping.ts` puts `snap`, `snap_fix` and `snap_food` on each line and `trip.snap` (the SNAP / Other split) on
  the summary; `trips.ts` puts the split on the checkout plan and the after-trip card; `kitchen.ts` puts `snap` on pantry rows. Addresses
  `/api/shopping/snap`, `snap-fix/:id`, `snap-food/:id` in `server/src/shoppingRoutes.ts`. Pages: `frontend/src/components/SnapTag.jsx`, `SnapSetting` in
  `Settings.jsx`, `Groceries.jsx`, `Pantry.jsx`, `TripCard.jsx`. Tests: `core/tests/snap.test.ts`, `server/tests/snap.test.ts`, walk-through `snap-tags`
- Next trip and wishlists from the price tag: the sheet's "Put it" choice is in `PriceTag` in `Groceries.jsx`. The next-trip list is
  `core/src/nextTrip.ts` (`/api/kitchen/next-trip`, `server/src/nextTripRoutes.ts`). A wishlist for each person (a gift with price, store and
  sale day) is `core/src/wishlist.ts` (`wishlist_items`, migration 120) over `/api/wishlist` in `server/src/wishlistRoutes.ts`: a wish for an adult who
  signs in is hidden from that adult (list, change, remove and reminders), adults only in `server/src/kinds.ts`, in no API key part
  (`apiReach.ts`), never sent by webhooks (`webhooks.ts`) and reached by the AI connector only through its own tick (see the connector entry). A wish
  also has a link, a note and a got day (`wishlist_items.link`, `note`, `got_on`, migration 124); a got wish is left out of the sale reminder. A sale ending in two days is a line in the morning digest
  (`core/src/reminders.ts`, the coupons cover). Tests: `core/tests/wishlist.test.ts`, `server/tests/wishlist.test.ts`, walk-through `next-trip`
- "You have this" (the pantry already has it): `atHome`, `haveAtHome` and `dismissAtHome` in `core/src/kitchen.ts` (same food only, so
  "milk" is not "Milk chocolate"; `grocery.home_ok`, migration 119), `GET /api/kitchen/grocery/at-home`, `GET /api/kitchen/grocery/have`,
  `POST /api/kitchen/grocery/:id/have-ok`; the note on each line and in `PriceTag` in `Groceries.jsx`
- Learned aisle order: `core/src/aisleLearn.ts` keeps a row in `aisle_ticks` (migration 121) each time a line with an aisle and no cold food is checked off
  at the store being shopped at (`tick` in `core/src/kitchen.ts`), reads them trip by trip with newer trips counting more, and `summary` in
  `core/src/shopping.ts` uses it only when no hand-set order exists (`aisle_order_from: 'learned'`). The one line and **Set it by hand** are in
  `Groceries.jsx` (`data-learned-note`). Tests: `core/tests/aisleLearn.test.ts`, walk-through `aisle-learned`
- Shopping for a real trip (Dec 19, 2026, from the Dec 18 trip; migration 143):
  - Which meal each line is for, and lines left over: `groceryNeeds` and `keepGrocery` in `core/src/kitchen.ts` (`mealFoods` reads planned meals with
    a recipe, not cooked, from 2 days back to 35 ahead; `markForMeals` sets `grocery.for_meals` on a line typed by hand or by the AI connector while a
    meal needs its food). A line is `meal_gone` when it was for meals (`from_plan` or `for_meals`) and none needs it now, and `old` when it was put on by
    hand 14 days ago or more (`STALE_DAYS`, counted from `grocery.kept_on` once kept) and no meal needs it. Nothing is taken off by itself: **Take off**
    is the usual delete, so the line goes to the trash. Addresses `GET /api/kitchen/grocery/needs`, `POST /api/kitchen/grocery/:id/keep`. Page: the
    "For Tamale pie on Tue, Dec 23" line (`data-needed-for`) and the **Left over on the list?** box (`data-stale`) in `Groceries.jsx`
  - Only one store: the **Only {store}** box in `Groceries.jsx` (`justHere`, remembered on the device as `grocery-just-here`), in both layouts. Lines
    with no store are folded at the end (`data-no-store`); other stores are counted with **Show all** (`data-elsewhere`)
  - The checkout check: `left` on the plan in `core/src/trips.ts` (still to get at this store, then lines with no store), shown first in `TripDone`
    (`data-left`, **Got it** ticks it into the buggy). The buggy bar names what is still to get where you are (`data-left-here`)
  - Off budget: `off_budget` on `ingredients` (or `grocery` for a line with no food), set through `setMarks` (`PUT /api/shopping/marks/:id`). The summary
    gives `trip.outside_cents` and counts the trip budget without it; `trips.ts` gives the plan's `outside_cents`, an `outside` part for the split, and
    keeps `shopping_trips.outside_cents`. Page: the **Off budget** mark on lines in the buggy and the box in `UsualForm`
  - The pay period plan: `setPeriod` in `core/src/shopping.ts` (`user_settings` key `shopping_period`, `{ cents, days, start }`), `period` on the
    summary (`PayPeriod`: trips written down in this period less what they kept out, plus the buggy). `PUT /api/shopping/period`. Page: `TripMoneyForm`
    and the line in the buggy bar (`data-period-line`)
  - The receipt check: `tieCounts` in `core/src/receipt.ts` ties a second receipt line for the same thing to a list line that asks for a count;
    `count` on each plan line (`trips.ts`). `frontend/src/components/receiptGaps.js` (pure) names lines checked off but not matched and counts that came
    short; shown under **Check what was read** (`data-receipt-gaps`). Two receipt lines for one list line add up to its price.
  - Tests: `core/tests/shoppingTrip.test.ts`, `server/tests/shoppingTrip.test.ts`
- Download everything also holds `everything.json`: every CSV in the zip as rows keyed by column, one table per CSV, named by the file without ".csv" (`Out.json()` in `core/src/exportAll.ts`; read only, bring-in still uses the CSVs). Test: "puts every spreadsheet in everything.json too" in `core/tests/exportAll.test.ts`
- The house wishlist (Dec 23, 2026, migration 148): one list of what the household wants for the house, apart from gifts, in
  `core/src/houseWishlist.ts` (`house_wishes`) over `/api/house-wishlist` in `server/src/houseWishlistRoutes.ts`. Page:
  `frontend/src/pages/HouseWishlist.jsx` at `/things/wishlist`, opened from Things, and a choice on the price tag sheet. Adults
  change anything and mark things bought; a bought one goes into Things with the usual form and keeps its number (`item_id`). A
  kid adds, changes only their own, and sees no prices (held in core). Deletes go to the trash. No API key, webhook or AI app
  reaches it. Tests: `core/tests/houseWishlist.test.ts`, `server/tests/houseWishlist.test.ts`, walk-through `house-wishlist`
- What's new after an update (Dec 23, 2026, migration 149): a small dialog over Home, once for each adult, never for a new sign-in and
  never in the demo. **For each release, change the `id` and the lines in `frontend/src/whatsNew.js`** and their Spanish in
  `lang/es/whats-new.js`; the same id shows nobody anything. Dialog: `frontend/src/components/WhatsNewDialog.jsx`. The last note a
  person closed is their setting `whats_new` (`core/src/whatsNew.ts`, `/api/whats-new` in `server/src/whatsNewRoutes.ts`).
  Tests: `core/tests/whatsNew.test.ts`, `server/tests/whatsNew.test.ts`, walk-through `whats-new`
- Download everything holds wishlists as `wishlists.csv` (and the house one as `house-wishlist.csv`) (`core/src/exportAll.ts`, not importable, never a wish for the person downloading). Test: `core/tests/exportWishlist.test.ts`
- Walk-throughs: `kitchen-week`, `grocery-line-scan`, `receipts`, `budget-trips`, `shopping-store`, `shopping-tools`, `you-have-this`, `next-trip`, `aisle-learned`

### Pantry and prices

- Pages: `frontend/src/pages/Pantry.jsx`, `frontend/src/pages/Prices.jsx`. Pieces: `ScanToPantry.jsx` ("Scan to add"
  keeps the camera open can after can, with an Undo on each line), `UseItUp.jsx` (food past its date is never
  suggested)
- Routes: `server/src/everydayRoutes.ts` (`/api/kitchen/pantry`, `/api/kitchen/pantry/scan`,
  `/api/kitchen/pantry/scan/undo`), `server/src/shoppingRoutes.ts` (`/api/shopping/stores`, `/api/shopping/trends`)
- Core: `core/src/kitchen.ts`, `core/src/shopping.ts`
- Tests: `core/tests/pantry.test.ts`, `quickUse.test.ts`, `shopping.test.ts`
- Walk-throughs: `kitchen-week`, `pantry-scan-row`, `barcode-lookups` (barcode lookups go online)

### Things and places

"Things" are what a person keeps (tools, fabric, anything). "Places" are where they are kept.

- A thing's unfinished projects: `itemProjects` in `core/src/inventory.ts`, `GET /api/things/items/:id/projects`, the **Projects** box on
  `frontend/src/pages/Thing.jsx` (`data-section="on-projects"`). Tests: `core/tests/thingProjects.test.ts`, walk-through `thing-projects`
- Pages: `frontend/src/pages/Things.jsx`, `Thing.jsx`, `Places.jsx`, `FillPlace.jsx`, `InOut.jsx` and `components/ReceiptIn.jsx` (putting in from a store receipt, with supplies kept as "Household supplies" things via `stock` in `core/src/inventory.ts`; a place sticker for a fridge, freezer or cupboard: Putting in and Taking out, with `inOut.js`; the server side is `putIn` in `core/src/kitchen.ts` and `POST /api/kitchen/pantry/put-in`), `WalkThrough.jsx`,
  `ThingStickers.jsx`, `SharedThing.jsx`, `HomeReport.jsx`, `GunList.jsx`, `Packing.jsx`. Pieces:
  `components/DonatePile.jsx` (the Donate form, the To donate list by place, the Donated list),
  `components/Batteries.jsx` (a thing's batteries: size and count, Add to grocery list, and the Batteries view on Things;
  `items.battery_size` and `battery_count`, migration 144; the line goes through `kitchen.addGroceryOnce`, route `POST /api/kitchen/grocery/once`),
  `components/ListPicker.jsx` (the one picker for a kind of thing or a recipe), `SafeFor.jsx` (oven, microwave,
  dishwasher and so on), `ThingPieces.jsx` (a thing's small parts that go missing)
- Routes: `server/src/makingRoutes.ts` (`/api/things`, `/api/things/catalog` for the shared list of kinds)
- Core: `core/src/inventory.ts` (things, kinds, places), `catalog.ts` (the one list of ready-made kinds: group,
  section, kind), `catalogView.ts` (what the picker shows one person), `readyKinds.ts` (a kind is made the first time
  it is used, never ahead of time), `safeFor.ts`, `pieces.ts`, `collectionThings.ts` (copies in the Collection seen
  as things, with nothing copied), `history.ts` (what happened to a thing), `whereabouts.ts` (what a scanned
  sticker was), `homebox.ts` (bringing things in from HomeBox), `packing.ts` (numbered boxes for a move)
- Tables: `item_safe_for`, `item_pieces` (the rest of things are `items`, `kinds`, `places`)
- Donate pile (migration 125): `donate_places` (name and note, typed once, offered again) and `item_donations` (one row per
  marked thing; `dropped_on` and `dropped_to` set by "Dropped off"). A marked thing stays in Things. "Dropped off" also marks the
  item gone as "given" (the way `letGo` does), so it leaves lists and search but the row is kept; undo or "I have it again"
  clears it. Core: `markDonate`, `clearDonate`, `dropOff`, `undoDropOff`, `donatePile`, `donated` in `inventory.ts`. Routes:
  `/api/things/donate`, `/donated`, `/donate/places`, and `/items/:id/donate` and `/dropped-off`. The connector's `find_things`
  adds `to_donate`. Test: `core/tests/donatePile.test.ts`, walk-through `e2e/specs/donate-pile.mjs`. Not in the all-data download yet.
- The owner's manual of a thing (migration 153): `item_manuals` keeps the Internet Archive's name for the one picked, and its
  title. Core: `thingManual.ts` (the make and model, keep, remove; never a gun or ammunition), `findManuals` in `lookups.ts`
  (what is sent; off until turned on). Routes: `/api/things/items/:id/manual` and `/manual/find` in `everydayRoutes.ts`.
  Piece: `components/ThingManual.jsx`, inside `Records.jsx`; the switch is `ManualLookupService` in `Settings.jsx`. Tests:
  `core/tests/thingManual.test.ts`, `server/tests/ownersManual.test.ts` (hosted and phone), walk-through `manual-lookup`
  with the stand-in `e2e/fixtures/archive.mjs`, and `lookups-phone`. Held back in the phone app keeping its own data:
  `noManuals`, set in `frontend/src/device/answer.js` (the Archive's terms are unclear for an app that is sold). A link
  already kept still shows there and can be removed. Not the House Manual (`manual.ts`), and not a thing's papers.
- Room map (migration 132): a room keeps `map_cols` and `map_rows` (up to 7 across so boxes stay tappable on a phone, 12 down); each spot (a child place) keeps
  `map_x`, `map_y`, `map_w`, `map_h` in boxes from the top left. Null means no map, or not on it. Moving a spot to another
  place, or removing its room, takes it off the map (`updatePlace`, `deletePlace` in `inventory.ts`). Core:
  `core/src/roomMap.ts`. Routes: `/api/things/places/:id/map` (read, lay out), `/map/spot` (place a spot), `/map/find`
  (search lights spots), `/api/things/maps` (rooms with a map, for the House Manual). The spot route shows House Manual
  notes, so API keys never reach it (`server/src/apiReach.ts`). Page: `frontend/src/pages/RoomMap.jsx`. In the download
  as six more columns of `places.csv`. Test: `core/tests/roomMap.test.ts`, walk-through `e2e/specs/room-map.mjs`.
- Tests: `core/tests/thingsKept.test.ts`, `records.test.ts`, `whereabouts.test.ts`, `homebox.test.ts`,
  `packing.test.ts`, `guns.test.ts`, `starters.test.ts` (the Things headings from the shared list), `safeFor.test.ts`,
  `pieces.test.ts`, `collectionThings.test.ts`, `hobbies.test.ts`, `cookware.test.ts`
- Typed words kept (`core/tests/typedWordsKept.test.ts`): `frontend/src/placeMatch.js` says which one spot typed words mean
  (`PlacePicker.jsx` uses it when the box is left; words that fit none or several stay in the box with a line, and
  the Add form will not save until they are settled). `inventory.namedLike` (route `/api/things/same-name`) finds what is
  already owned under a typed name: "Fill this place" and box packing move it instead of adding a copy. `updateItem` takes
  `kind_id`: details the new kind also has carry over, and the rest become the thing's own fields.
- Vague scan names: `frontend/src/components/vagueName.js` (the guess) and `NameNowChoice.jsx` (Name it now / Save, rename
  later). Saved for later sets `needs_name` (migration 122, columns on `items` and `ingredients`); a new name clears it.
  Shown as a "Needs a name" chip on `Things.jsx` and `Pantry.jsx`. Walk-through: `name-it-now`
- Walk-throughs: `books-and-places`, `fill-a-place`, `scan-in-out`, `things-kept`, `gear-and-copy-history`, `homebox-in`, `packing`,
  `records`, `guns`, `kinds-list`, `things-pieces`, `collection-things`

### Upkeep and chores

- Pages: `frontend/src/pages/Upkeep.jsx` (also holds the single job page), `ChoreChart.jsx`, `Activities.jsx`
- Routes: `server/src/makingRoutes.ts` (`/api/things/upkeep`)
- Core: `core/src/upkeep.ts` (jobs that come round again, and each time they were done; the ready-made sets,
  among them Cleaning, made room by room by `cleaningJobs`; chores that take turns, kept as `upkeep_jobs.turns`,
  migrations 146 and 150, with the rule in `core/src/turnKeys.ts`: passed on in `done`, given back in `undo`, set by hand in `setTurn` by any adult, who sees only the `TurnOnly` part of a chore that is not theirs). Home shows only today's cleaning (`isCleaning` in `core/src/home.ts`).
- Tests: `core/tests/upkeep.test.ts`, `upkeepChart.test.ts`, `upkeepSets.test.ts`, `cleaning.test.ts`, `choreTurns.test.ts`
- Walk-throughs: `upkeep`, `cleaning`, `chore-turns`, `household`, `family`

### Routines and measures

- Pages: `frontend/src/pages/Routines.jsx`, `Measures.jsx`. Piece: `frontend/src/components/Routines.jsx`
- Routes: `server/src/routineRoutes.ts` (`/api/routines`, `/api/routine-day`), `server/src/measureRoutes.ts`
- Core: `core/src/routines.ts` (checklists for parts of the day), `core/src/measures.ts` (a person's own numbers
  over time; private to that person)
- Tests: `core/tests/routines.test.ts`, `measures.test.ts`; `server/tests/routines.test.ts`, `measures.test.ts`
- Walk-throughs: `routines`, `pet-routines`, `workouts`, `measures`
- Android: Measures is held back there (see "The phone app"). Workouts stay.

### Day counts

- Page: `frontend/src/pages/DayCounts.jsx` at `/day-counts`, a chip on Routines. The card on Home is in `Home.jsx` (card key
  `counters`, offered only once there is one to show). The words around the number: `frontend/src/dayCounts.js`
- Routes: `server/src/dayCounterRoutes.ts` (`/api/day-counters`; `POST` and `DELETE /api/day-counters/:id/again` are Again today and its undo)
- Core: `core/src/dayCounters.ts`. `howFar` works out the count and its unit from calendar days in the person's own time zone. `just_me` starts on; a shared
  one is changed by any adult and looked at by a kid. No reminders, and no API key, webhook or AI app reaches it
- Tables: `day_counters` (migration 151). In the download as `day-counts.csv`, brought back in by name. Deletes go to the trash
- Part of the unlock, except Again today and its undo (`core/src/access.ts`)
- Tests: `core/tests/dayCounters.test.ts`, `server/tests/dayCounters.test.ts`
- Walk-throughs: `day-counts`

### Just the first step

- Piece: `frontend/src/components/FirstStep.jsx` (one small step of a chore, project or routine, shown alone)
- Routes: `server/src/firstStepRoutes.ts` (`/api/first-step`; "Break it down for me" works only once the assistant is on)
- Core: `core/src/firstStep.ts` (keeps nothing new; reads the step from where it lives)
- Tests: `core/tests/firstStep.test.ts`
- Walk-throughs: `first-step`

### Medicines

- Page: `frontend/src/pages/Medicines.jsx`
- Routes: `server/src/medicineRoutes.ts` (`/api/medicines`)
- Core: `core/src/medicines.ts` (for a person, a child or a pet; a reminder is a routine step, and checking it is
  taking the dose; gives no advice and checks no dose)
- Tables: `medicines`, `medicine_shares`
- Tests: `core/tests/medicines.test.ts`; `server/tests/medicines.test.ts`
- Walk-throughs: `medicines`
- Android: held back there (see "The phone app").

### Caring for a parent

- Pages: `frontend/src/pages/Care.jsx` (the list, one person, and the printed care sheet)
- Routes: `server/src/careRoutes.ts` (`/api/care`)
- Core: `core/src/care.ts` (a person you look after, with their visits, contacts, papers and a dated log; shared with
  adults only)
- Tables: `care_people`, `care_shares`, `care_visits`, `care_contacts`, `care_papers`, `care_log`
- Tests: `core/tests/caring.test.ts`
- Walk-throughs: `caring`
- Android: held back there.

### Checkups, check-in and the incident log

Three private lists. Each belongs to one person and nobody else reads it.

- Pages: `frontend/src/pages/Checkups.jsx`, `CheckIn.jsx`, `IncidentLog.jsx` (and `IncidentPrint.jsx` for paper)
- Routes: `server/src/recordRoutes.ts` (`/api/checkups`, `/api/check-ins`, `/api/incidents`)
- Core: `core/src/checkups.ts` (the dentist, the eyes, the vet: how often, the last one, what is due),
  `checkins.ts` (the daily sleep, water, energy and one line), `incidents.ts` (dated entries for a break-in or a
  dispute, with a 24 hour rule for changing them)
- Tables: `checkups`, `checkins`, `incidents`, `incident_additions`
- Tests: `core/tests/privateRecords.test.ts`; `server/tests/privateRecords.test.ts`
- Walk-throughs: `checkups`, `check-in`, `incident-log`
- Android: Checkups and Check-in are held back there.

### Jot it down

- Page: `frontend/src/pages/Jottings.jsx`. Piece: `frontend/src/components/JotLine.jsx` (the one line on Home)
- Routes: `server/src/jottingRoutes.ts` (`/api/jottings`)
- Core: `core/src/jottings.ts` (a person's own scratch list; no way to share it)
- Tables: `jottings`
- Tests: `core/tests/jot.test.ts`; `server/tests/jot.test.ts`
- Walk-throughs: `jot`

### A home that remembers

- Ties: a jotting can be tied to a project, thing, recipe, plan or pet. Life Is asks "Tie this to ...?" when a jotting
  names one, and ties only on a Yes. Core: `core/src/ties.ts`. Piece: `frontend/src/components/JotTies.jsx`.
  Route: `PUT /api/jottings/:id/ties`. Table: `jotting_ties`. Ties go out in `jottings.csv` by name.
- Its story: one list of what happened to a thing, recipe, project, plan or pet, read from what is already kept, plus
  the reader's own tied jottings. Core: `core/src/story.ts`. Piece: `frontend/src/components/Story.jsx` (on the thing,
  recipe, project and pet pages; a plan shows its tied jottings). Route: `GET /api/story/:kind/:id`.
- Look back: any past day, today's date in earlier years, and the year in review. Core: `core/src/lookBack.ts`.
  Pages: `frontend/src/pages/LookBack.jsx` (`/look-back`), `YearRecap.jsx` (`/look-back/year/:year`). Home card:
  `frontend/src/components/LookBackCard.jsx` (card key `lookback` in `core/src/home.ts`, offered once there is an
  earlier year). The year in review's name is in `frontend/src/recapName.js`.
- Pass it on: a book of stories to print or save. Page: `frontend/src/pages/PassItOn.jsx` (`/pass-it-on`). Nothing is
  stored on the server; the picks are kept on the device.
- Dates that repeat: `core/src/repeats.ts`, `events.repeats` and `events.repeat_until`.
- Routes for stories and looking back: `server/src/rememberRoutes.ts`. Adults only: no kid, helper or API key reaches them.
- Search also reads jottings (the writer's own), the house manual, project steps and work notes, and a plan's
  traditions: `core/src/search.ts`.
- Left out on purpose: money, medicines, checkups, check-ins, the people someone looks after, followed calendars, and
  guns and ammunition. A note on a calendar event is never read by an AI app.
- Tests: `core/tests/ties.test.ts`, `story.test.ts`, `lookBack.test.ts`, `repeats.test.ts`, `connectorRemembers.test.ts`;
  `server/tests/remembers.test.ts`
- Walk-throughs: `remembers`

### Calendar

- Page: `frontend/src/pages/Calendar.jsx`. Pieces: `frontend/src/components/BusyLink.jsx`, `DragToDay.jsx` (drag a date to another
  day; Move button)
- Routes: `server/src/enjoyingRoutes.ts` (`/api/calendar`; `GET /api/calendar/events?start=&days=`, the events and reminders
  in a stretch of up to 62 days, each once, for scripts and Home Assistant through an API key with Calendar; and `POST /api/calendar/events/:id/move`, which changes only the day:
  a several-day date shifts whole, a yearly date takes the new month and day every year); `server/src/everydayRoutes.ts` (`/api/busy/link`)
- Core: `core/src/calendar.ts` (gathers each day from other sections), `feed.ts` (the link a phone's calendar app
  reads), `follow.ts` (other calendars shown busy-only), `busy.ts` (a link of busy and free blocks and nothing else,
  to give someone planning around you)
- Tables: `calendar_feeds`, `followed_calendars`, `followed_events`, `busy_shares`
- Tests: `core/tests/feed.test.ts`, `follow.test.ts`, `enjoying.test.ts`, `busy.test.ts`
- Walk-throughs: `calendar-link`, `calendar-remove`, `busy-link`, `move-days`

### Plans, holidays and trips

- Pages: `frontend/src/pages/Plans.jsx`, `Holidays.jsx`, `Trips.jsx`. Pieces: `components/HolidayCard.jsx`,
  `PlanCards.jsx`, `DatePlan.jsx` (a birthday or yearly date opened as a plan)
- Routes: `server/src/planRoutes.ts` (`/api/plans`, `/api/photos`), `holidayRoutes.ts`, `outdoorTripRoutes.ts`
- Core: `core/src/plans.ts`, `planList.ts` (every plan in one list by date), `holidays.ts`, `holidayDates.ts`
  (when a holiday falls), `outdoorTrips.ts`, `photos.ts` (an Immich photo library, off until connected)
- Tests: `core/tests/plans.test.ts`, `planList.test.ts`, `planFood.test.ts`, `holidays.test.ts`,
  `holidayDates.test.ts`, `outdoorTrips.test.ts`;
  `server/tests/holidays.test.ts`, `outdoorTrips.test.ts`, `photos.test.ts`
- Walk-throughs: `holidays`, `trips`, `plan-parts`, `plain-plan-parts`, `photo-library` (needs Docker test setup)

### Money and budget

- Pages: `frontend/src/pages/Money.jsx`, `Budgeting.jsx`. Pieces: `components/Budget.jsx`, `Goals.jsx`,
  `BankReading.jsx`, `Statement.jsx`
- Routes: `server/src/moneyRoutes.ts` (`/api/money`). A new bill or goal keeps the person's own day it was made
  (`made_on`), and the month it counts in follows that day.
- Core: `core/src/money.ts` (planned and spent), `budget.ts` (income, bills, savings), `goals.ts`,
  `goalFigures.ts`, `bankStatement.ts` (a bank's CSV file brought in), `simplefin.ts` (bank accounts through
  SimpleFIN, off until turned on)
- Tests: `core/tests/money.test.ts`, `budget.test.ts`, `goals.test.ts`, `bankStatement.test.ts`,
  `simplefin.test.ts`; `server/tests/bank.test.ts`
- Walk-throughs: `spending`, `budget`, `goals`, `bank-reading`
- Rule: money is whole cents, never decimals.

### Bill splits and savings pots

- Pages: `frontend/src/pages/Splits.jsx` (`/money/splits`); the pots are a piece, `frontend/src/components/Pots.jsx`,
  on `Budgeting.jsx`
- Routes: `server/src/splitRoutes.ts` (`/api/splits`, `/api/pots`)
- Core: `core/src/splits.ts` (who owes whom; Life Is only keeps score and moves no money), `pots.ts` (money set
  aside with no target; a pot cannot go below nothing)
- Tables: `splits`, `split_shares`, `money_pots`, `money_pot_shares`, `money_pot_lines`
- Tests: `core/tests/splits.test.ts`, `pots.test.ts`; `server/tests/splits.test.ts`
- Walk-throughs: `splits`

### Media and collection (films, shows, music, books, games)

- Pages: `frontend/src/pages/Media.jsx` (the collection), `Lists.jsx` (lists of titles), `Servers.jsx` (media
  servers), `CollectionPrint.jsx`. Pieces: `components/MediaList.jsx`, `BookList.jsx`, `BookServers.jsx`,
  `LetterboxdIn.jsx`
- Routes: `server/src/enjoyingRoutes.ts` (`/api/media`), `server/src/connectionRoutes.ts` (`/api/connections`)
- Core: `core/src/media.ts`, `mediaLists.ts`, `connections.ts` (Jellyfin and Emby), `libraries.ts` (book servers),
  `letterboxd.ts`, `bookList.ts`, `lookups.ts` (looking a title up from a barcode; off until turned on),
  `digest.ts` (one way of signing in to a book server)
- Tests: `core/tests/mediaCheckout.test.ts`, `mediaLists.test.ts`, `libraries.test.ts`, `letterboxd.test.ts`, `audiobooks.test.ts`,
  `lookups.test.ts`, `enjoying.test.ts`; `server/tests/connections.test.ts`, `libraries.test.ts`,
  `letterboxd.test.ts`
- Checking out (a copy lent to a household member or a typed name): `media.ts` `checkOut`, `checkIn`, `scan` (one
  barcode of a stack), `undoTurn`, `setDue`, `loanDays`, `history`, `checkedOut`, `borrowers`;
  `media_copies.lent_member` (migration 126; `lent_to` keeps the name); due days in `media_copies.due_on` and the
  turns in `media_turns` (migration 141, written on every way out and back, the copy form too); the household's number
  of days is `media_loan_days` in `settings`. Addresses: `GET /api/media/out`, `GET /api/media/borrowers`,
  `POST /api/media/copies/:id/check-out` and `check-in`, `PUT /api/media/copies/:id/due`, `GET /api/media/loan-days`
  (all open to API keys with Media); `POST /api/media/scan`, `POST /api/media/turns/:id/undo`, `GET /api/media/history`,
  `GET /api/media/:id/history`, `PUT /api/media/loan-days` (shut to keys). Pages: `frontend/src/pages/Checkout.jsx`
  (Checked out at `/media/out`, the stack at `/media/out/stack`, Who had what before, Who had it); the one-tap picker
  and the scan offer are in `Media.jsx`; the heading colors are `co-` in `index.css`; the past-due reminder is in
  `reminders.ts`. The download has `checkout-history.csv` and a "Due back" column in `copies.csv`. Tests:
  `core/tests/mediaCheckout.test.ts`, `server/tests/grownUps.test.ts`, walk-through `movie-checkout`.
- Grown-ups only (migration 127, `media.grown_ups`): `media.ts` `setGrownUps`, `GROWN_UPS_ONLY`, the kid view
  (`media(db, owner, clock, {kid})` filters every read and refuses every other method); `POST /api/media/grown-ups`
  (bulk, adults only); `mediaLists.ts` and `letterboxd.ts` take an `asKid` flag. A kid sign-in reaches only the
  addresses in `kinds.ts` `kidPaths` for `media` (read, cover, barcode, out, check out, check in and scan for themselves,
  and their own turns). Tests:
  `core/tests/grownUps.test.ts`, `server/tests/grownUps.test.ts`, walk-through `grown-ups`.
- Shelves view (migration 135, `media_copies.shelf_order`; a copy's place is the existing `media_copies.place_id`): `media.ts`
  `shelves`, `shelfMove`, `shelfAdd`; addresses `GET /api/media/shelves`, `POST /api/media/shelves/:id/add`,
  `POST /api/media/copies/:id/shelf-move` (adults only; open to API keys with Media). The page is
  `frontend/src/components/Shelves.jsx`, opened by the Titles / Shelves buttons in `Media.jsx`. `roomMap.ts` `find` also
  lights the spot a title is kept in. The download keeps it in `copies.csv` ("Order on the shelf"). Tests:
  `core/tests/mediaShelves.test.ts`, `exportAll.test.ts`, `server/tests/grownUps.test.ts`; walk-through `media-shelf`.
- Reading the spines (no migration): "Add from a photo" on a shelf's section in `Shelves.jsx` opens `SpineReader.jsx`. A photo goes
  to the model the person chose in Settings (`POST /api/assistant/read-spines`, `assistant.ts` `readSpines`, same rules as the
  recipe and store-sign photos: assistant on, an address model, a cloud model only when allowed; the photo alone goes). With no
  model, the on-device reader (`readPhoto.js`) gives lines that become candidate titles. Matching is in `spines.ts`
  (`matchSpines`: article and punctuation ignored, small typos forgiven, one copy per spine, this shelf's copies first) and is
  never sent out: `POST /api/media/shelves/:id/spines/match`. `POST /api/media/shelves/:id/spines` (`spineSave`) puts the
  approved copies and new titles on the shelf in the order read, the rest of the shelf after them. Both shut to API keys.
  The model is asked for the order a person reads a shelf (a row left to right; flat stacks or rack columns top to bottom, then
  the next column), plus `type`, `format` (Cassette included) and `column`. A spine may show only an artist (title empty).
  `matchSpines` gives each spine a `status`: match, check (weak match, several copies of an artist, or no title) or new. The
  review (`SpineReader.jsx`) shows "Check these", a folded "Matched", and "New" with a "New ones are" type and format for all.
  Things lying across the top or flat in front are marked `lying`, shown under "Lying flat" and saved after the row. An answer cut off at its length keeps the whole items read (`spinesRead`) and says to read the rest in a second photo; most 200.
  Tests: `core/tests/spines.test.ts`, `assistant.test.ts`, `server/tests/spineReading.test.ts`; walk-through `spine-reading`.
- Walk-throughs: `collection`, `movie-checkout`, `book-servers`, `media-servers`, `letterboxd`, `film-lookup`, `bring-in`, `media-shelf`, `spine-reading`

### Pets

- Page: `frontend/src/pages/Pets.jsx`
- Routes: `server/src/makingRoutes.ts` (`/api/things/pets`)
- Core: `core/src/pets.ts` (a pet's care is upkeep, so it comes due like any job)
- Tests: `core/tests/pets.test.ts`
- Walk-throughs: `pets`, `pet-routines`

### House manual

- Pages: `frontend/src/pages/Manual.jsx`, `HomeServices.jsx`, `Meters.jsx`. Printing: `frontend/src/print/ManualSheets.jsx`,
  `manualParts.js`
- Routes: `server/src/everydayRoutes.ts` (`/api/manual`, `/api/home-services`). The shared link that needs no
  sign-in is served from `server/src/app.ts`.
- Core: `core/src/manual.ts`, `core/src/homeServices.ts`
- Tests: `core/tests/manual.test.ts`, `homeServices.test.ts`
- Walk-throughs: `manual`, `home-services`, `printouts`, `meters`
- Meters (Dec 25, 2026, migration 152: `meters`, `meter_readings`, `meter_seen`): the home's power, water and gas readings, at
  `/manual/meters`. All of it is `core/src/meters.ts`: use between two readings, a dial that rolled over or was replaced, and the
  whole rule for a jump in one commented place (`lookAtUse`). Routes: `server/src/meterRoutes.ts` (`/api/meters`). A reading that
  doesn't follow on is not saved: the answer is `{ saved: false, question }`, and the page sends it again with what happened. The chart
  is `frontend/src/components/MeterChart.jsx`. A jump is a `meter-<id>` line in `core/src/dontForget.ts`; Done or Not now there
  is the same as **Seen it**, for that person. Adults only (`server/src/kinds.ts`); no API key, webhook, AI app or search reaches it. In
  Download everything as `meters.csv`, and importable. Not the same as `readings`, which is a car's or a job's own in `upkeep.ts`.
  Tests: `core/tests/meters.test.ts`, `server/tests/meters.test.ts`

### Projects

- Page: `frontend/src/pages/Projects.jsx`
- Routes: `server/src/makingRoutes.ts` (`/api/projects`)
- Piece: `frontend/src/components/ProjectPictures.jsx`. Kinds of project come from the shared list
  (`core/src/catalog.ts`) through `frontend/src/projectKinds.js`.
- Core: `core/src/projects.ts`
- Tables: `projects`, `project_items`, `project_sessions`, `project_costs`, `project_pictures`, `project_steps`, `project_templates`
- The job planner (Dec 21, 2026, migration 147): a step can carry a `spec` ("25 ft-lb"). `projects.job_id` ties a project
  to one of the person's own upkeep jobs (a plain number; a job that is gone reads as none). `finishJob` in
  `core/src/projects.ts` logs it on the upkeep job (`upkeep().done`, with the day and a reading such as the mileage),
  which sets when it is next due, then finishes the project; it stays free after the trial (`FINISHING` in
  `core/src/access.ts`). `saveTemplate` keeps a project's steps and what it uses by name in `project_templates`;
  `useTemplate` starts a new project from one. Addresses: `PUT /api/projects/:id/job`, `POST /api/projects/:id/finish-job`,
  `POST /api/projects/:id/template`, `GET /api/projects/templates`, `POST /api/projects/templates/:id/use`,
  `DELETE /api/projects/templates/:id`. Page: the **Upkeep job** box (`UpkeepJob`, `data-upkeep-job`), **Save as
  template** in the header, and **Start from a template** in the new project window (`FromTemplate`). The connector's
  `add_project` takes `steps` with a `spec` each, and `get_projects` reads them back. Templates are in the download as
  `project-templates.csv` (not brought in again); specs are a column of `project-steps.csv`.
- Tests: `core/tests/making.test.ts`, `projectPictures.test.ts`, `jobPlanner.test.ts`, walk-through `job-finish`
- Walk-throughs: `project-pictures`; `things-kept` and `gear-and-copy-history` touch projects too (not checked in
  detail)

### Garden

- Pages: `frontend/src/pages/Garden.jsx` (the garden and one plant). Pieces: `components/GardenCard.jsx` (on Home),
  `GardenBits.jsx`
- Routes: `server/src/gardenRoutes.ts` (`/api/garden`)
- Core: `core/src/garden.ts` (a plant is a thing in a place; what to do this week, watering, harvests, frost dates)
- Tables: `plants`, `plant_harvests`, `plant_photos`, `garden_frost`
- Tests: `core/tests/garden.test.ts`; `server/tests/garden.test.ts`
- Walk-throughs: `garden`

### Renting

- Pages: `frontend/src/pages/Renting.jsx`, `RentingPrint.jsx`
- Routes: `server/src/renterRoutes.ts` (`/api/things/renting`)
- Core: `core/src/renters.ts` (the lease, the landlord's repairs, the move-in and move-out record)
- Tables: `leases`, `landlord_notes`, `rental_rooms`, `rental_photos`
- Tests: `core/tests/renters.test.ts`
- Walk-throughs: `renters`

### Licenses and permits

- Page: `frontend/src/pages/Licenses.jsx`
- Routes: `server/src/licenseRoutes.ts`
- Core: `core/src/licenses.ts` (a license can set up a renewal in upkeep)
- Tests: `core/tests/licenses.test.ts`
- Walk-throughs: `licenses`

### Car recalls

- Piece: `frontend/src/components/Recalls.jsx`
- Routes: `server/src/recallRoutes.ts`
- Core: `core/src/recalls.ts` (asks the U.S. government's recall service; off until turned on)
- Tests: `core/tests/recalls.test.ts`; `server/tests/recalls.test.ts`
- Walk-throughs: `recalls`

### Mail

- Page: `frontend/src/pages/Mail.jsx`
- Routes: `server/src/mailRoutes.ts`; `server/src/postbox.ts` is what really talks to the mail provider
- Core: `core/src/mail.ts` (no message is ever stored)
- Tests: `core/tests/mail.test.ts`; `server/tests/postbox.test.ts`
- Walk-throughs: `mail` (needs the Docker test setup)

### Reminders (the morning digest and notifications)

- Piece: `frontend/src/components/Reminders.jsx` (shown inside Settings)
- Routes: `server/src/everydayRoutes.ts` (`/api/reminders`); `server/src/push.ts` (browser notifications)
- Core: `core/src/reminders.ts`, `core/src/prep.ts`
- Phone: `frontend/src/device/phoneReminders.js` makes the reminders on the phone itself; `phoneWords.js` holds
  the words of every reminder the phone shows by itself
- A reminder on a locked screen says only how many things are due, unless the person turns on "Say what each thing
  is" (off to begin with, for browser notifications, the phone and ntfy alike)
- Tests: `core/tests/reminders.test.ts`, `prep.test.ts`, `privateReminders.test.ts`, `phoneReminders.test.ts`
- Walk-throughs: `reminders`

### Settings

- Page: `frontend/src/pages/Settings.jsx` (one big page that holds many groups). The list of groups and parts, with the
  words that find each, is `frontend/src/settingsList.js`; what each part draws is `DRAWS` in `Settings.jsx`, by the same id.
  A new part needs a line in both.
- Routes: many, since Settings calls the address of whatever it shows (reminders, backups, the assistant, mail,
  the calendar link and more)
- Groups, each at `/settings/<group>`: home, people (`/settings/people`: Your household and People in this Life Is),
  reminders, calendars, connections, account, data. One search box at the top of every Settings page finds a part
  by its name. A link with `#part` opens that part's group; on Connections it also opens that service's row
  (`frontend/src/components/ServiceRow.jsx` folds each outside service to a name, one line and its On/Off badge).
- Walk-throughs: `settings`, `household`
- Also: `frontend/src/pages/PrivacyCheck.jsx` (the privacy check-up: what other people who sign in could see, from
  `server/src/privacyRoutes.ts`, `/api/privacy/people`, and `core/src/privacyCheck.ts`; test
  `core/tests/privacyCheck.test.ts`; walk-through `privacy-check`) and `frontend/src/pages/WhatSends.jsx` (every
  outside connection, on or off, and what it sends). In the Android app both pages also show one line with no switch,
  from `frontend/src/device/googleCode.js`: Google's own purchase and built-in AI code reports to Google by itself
  (the long account is in `docs/privacy.md`; where each fact comes from is in `docs/store-listing.md`, under Data
  safety). When a Google or Apple package is added to or taken out of a phone app, check those three. `core/src/paused.ts` and `server/src/pausedRoutes.ts`
  (`/api/paused`) switch a connection off and keep its setup; test `core/tests/paused.test.ts`.
- Also: `core/src/displayName.ts` (the name shown for a person), `core/src/life.ts` (what a person wants Life Is to
  look after, which decides which sections show)
- Also: "Life Is on Reddit", a link to r/lifeisliving under the Settings menu (below the list of groups on a phone,
  under the side menu on wider screens), for adults only. It opens in the browser; in the phone app it
  leaves the app. `REDDIT` and `RedditLink` in `Settings.jsx`; the website's footer uses the same address.

### Sign-in and security

- Pages: `frontend/src/pages/Login.jsx`; piece `frontend/src/components/Security.jsx`, `passkeys.js`
- Server: `server/src/auth.ts` (passwords and sessions), `securityRoutes.ts`, `secondStep.ts` (authenticator codes),
  `passkeys.ts`, `vault.ts` (locks saved keys), `keys.ts` (the key files kept apart from the database),
  `database.ts` (the encrypted database file)
- Kinds of sign-in (Adult, Kid, Helper): `server/src/kinds.ts` is the one place that says what each may reach, and
  `server/src/pages.ts` is the same for pages. Pieces: `components/KindsOfSignIn.jsx`, `HouseholdPeople.jsx`
  (the adults, children and pets of a household). Core: `core/src/signins.ts`, `household.ts`. Routes:
  `server/src/householdRoutes.ts` (`/api/household`). Tables: `household_members`, `helper_shares`, `kid_services`.
  A helper sees only the chores and routines an adult gave them: table `helper_gives` (migration 134) and the `scoped`
  column on `helper_shares` (an older helper sees all until one is given). The rule is in `core/src/upkeep.ts` (`others`)
  and `core/src/routines.ts` (`visibleTo`); the choices are `choicesFor` in `core/src/signins.ts`; the boxes are in
  `KindsOfSignIn.jsx`; test `core/tests/helperScope.test.ts`; walk-through `helper-scope`.
- Single sign-on (OpenID Connect): `server/src/singleSignOn.ts` (`/api/auth/sso`, `/begin`, `/callback`, `/link`: PKCE,
  state, nonce and a browser-binding cookie; checks the ID token's signature against the provider's keys with
  node:crypto). Its settings are the `single_sign_on` row in `settings` (client secret sealed by `vault.ts`); each
  person's link is `sso_link` in `user_settings` (`issuer|sub`). No table of its own. Piece
  `frontend/src/components/SingleSignOn.jsx` (Settings > Account & sign-in); the sign-in button is in `Login.jsx`;
  `frontend/src/ssoWords.js` holds the words for each `?sso=` code (the same as the server's, a test checks). Test
  `server/tests/singleSignOn.test.ts`; walk-through `single-sign-on` with the stand-in provider `e2e/fixtures/oidc.mjs`.
- Tests: `server/tests/security.test.ts`, `server/tests/app.test.ts`, `server/tests/kinds.test.ts` (fails when an
  address has no row in `kinds.ts`), `server/tests/proxy.test.ts`; `core/tests/household.test.ts`,
  `householdWide.test.ts`
- Walk-throughs: `security`, `single-sign-on`, `household-people`, `household-wide`, `kinds-of-signin`, `kid-helper`, `helper-scope`

### The family screen (a photo frame or a spare computer in a shared room)

- A fourth kind of sign-in, `family`, made only by a person in charge (Settings > Account & sign-in, under the kids
  and helpers). It is never an adult, never in charge and never an admin. It reaches one page and nothing else:
  `FAMILY_REACHES` in `server/src/kinds.ts` is the whole list, so a new address is refused to it by default.
- It shows the week (household events, meals, food to use up, the maker's chores and home jobs; never just-me events,
  notes, bills, renewals or amounts), the shared grocery list (add and check off), "Where is it?" (only what the maker
  shares with the screen: their own things and media, never other adults' own things, guns or ammo, gone things,
  or places the maker leaves out; owner, Dec 13, 2026), and the weather when both the maker's
  weather and the screen's own switch are on. It rests after 3 minutes without a touch: a big clock over flat arcs,
  or the owner's picture in the `familyScreen` slot of `frontend/src/art.js`.
- It never signs out by itself (`idle_minutes` 0), and its session slides forward while the screen is in use
  (`userForToken` in `server/src/auth.ts`). A person in charge ends it with "Sign the screen out".
- Part of the one-time unlock (`family-screen` in `PAID_PARTS`, `core/src/access.ts`; owner, Dec 13, 2026). Today it
  runs only on a Life Is someone hosts, where nothing is locked, so this takes effect once it reaches the app.
- Self-hosted only: the routes are in `server/src/familyScreenRoutes.ts` (`/api/family-screen`, `/find`, `/grocery`,
  `/grocery/<id>/tick`), which the phone app does not load.
- Core: `core/src/familyScreen.ts` (what the screen shows), `core/src/familySettings.ts` (its places left out and
  weather switch, kept as the `family_screen` row in `user_settings`; no table of its own); `core/src/signins.ts`
  makes and changes the sign-in.
- Pages: `frontend/src/pages/FamilyScreen.jsx` (the whole screen; `App.jsx` shows only this page to a family sign-in);
  piece `frontend/src/components/FamilyScreenSettings.jsx`.
- Tests: `server/tests/familyScreen.test.ts`. Pictures: `node e2e/family-screen-shots.mjs` (needs Chrome or Chromium;
  `--fill-only` starts a filled copy to look at by hand).

### Clearing the screen

- Pieces: `frontend/src/components/ScreenGuard.jsx`, `LeaveServer.jsx`; `frontend/src/screenGuard.js` (what a tab keeps
  and tells other tabs). The Hide button is in the top bar, from `frontend/src/App.jsx`.
- Server: `server/src/auth.ts` (a session ends when it has been idle longer than the person's chosen time; the
  page says "I am here" while someone reads or types).
- A running cooking timer (`components/CookTimers.jsx`) counts as use.
- Settings: "Signing out by itself" and "Hide now". A notice asks "Still there?" a minute before. On the phone app that
  keeps its data on the phone there is no sign-in, so Hide only covers the screen.
- A kid's or helper's last day lasts through the end of that day in the time zone of the adult who made the sign-in.
  `frontend/src/timeZone.js` sends the person's time zone with each request, only to their own Life Is.
- Tests: `core/tests/screenGuard.test.ts`, `localDays.test.ts`, `localMonths.test.ts`; `server/tests/screenIdle.test.ts`
- Walk-throughs: `privacy-screen`, `privacy-screen-phone`, `privacy-screen-fails`, `privacy-screen-leave`,
  `privacy-screen-demo`

### Backups and export

- Pieces: `frontend/src/components/YourFiles.jsx` (Export everything, and bring a zip back in), `AutoBackup.jsx`,
  `SecondCopy.jsx` (a second, locked copy sent off this computer each night; off until the person in charge turns it
  on; never in the phone app)
- Routes: `server/src/exportRoutes.ts` (`/api/export`), `server/src/backupCopyRoutes.ts` (`/api/backup-copy`: carries
  the copy to a WebDAV folder or a second drive)
- Core: `core/src/backup.ts` (one locked file, opened only by a passphrase), `core/src/exportAll.ts` (everything
  as open files: spreadsheets, recipes, pictures; the README's words come out in the page's language when it is Spanish:
  the page sends `?lang=` on `/api/export/everything.zip`, the Spanish lines are in `core/src/exportAllEs.ts`, keyed by the
  English sentence, and a test fails when an English line has no Spanish), `core/src/backupCopy.ts` (the second copy; the newest three are kept)
- Tables: `backup_copy`
- Phone: `frontend/src/device/autoBackup.js`, `handOver.js`
- Tests: `core/tests/backup.test.ts`, `exportAll.test.ts`; `server/tests/backupCopy.test.ts`, `exportLanguage.test.ts`
- Walk-throughs: `backup` (on the phone app's pages), `export`, `backup-copy`

### The first-run start

- Pieces: `frontend/src/components/Start.jsx` (the short questions for a new household);
  `frontend/src/device/Welcome.jsx` (the phone app's first screen)
- Routes: `server/src/startRoutes.ts` (`/api/start`)
- Core: `core/src/start.ts`, `life.ts`, `catalog.ts` (the shared list of kinds)
- Also: `components/LifeAreas.jsx` and `HobbyLines.jsx` show the choices of what Life Is looks after
- Parts on and off (Things and Places, Pantry, Meals, Calendar, House Manual; household-wide, only a person in charge
  changes them): `core/src/features.ts` (kept in the `settings` table as `features_off`, no migration), `/api/features`
  in `everydayRoutes.ts`, read with the profile at `/api/life`. Used by `home.ts` (cards), `search.ts`,
  `server/src/tickerRoutes.ts` and `frontend/src/App.jsx` (`TAB_FEATURE`: the bottom bar and menus). The ticks are in
  `components/Start.jsx` (step 2) and `components/PartsSwitches.jsx` (Settings, Your home). Test `core/tests/staples.test.ts`
- Tests: `core/tests/start.test.ts`, `life.test.ts`, `hobbies.test.ts`
- Walk-throughs: `start`, `easing-in`

### The assistant, the AI connector and voice

- Assistant: `frontend/src/components/Assistant.jsx`, `server/src/assistantRoutes.ts`, `core/src/assistant.ts`,
  `frontend/src/device/phoneModel.js` (the phone's own AI); test `core/tests/assistant.test.ts`; walk-through
  `assistant`, `ask-photo`. The camera button is in the search window (`components/PhotoSearch.jsx`, used by `components/Search.jsx`), for every adult, AI or not. It reads a photo on the device first (`components/photoKind.js` decides receipt, recipe,
  note or unsure from the words; test `core/tests/photoKind.test.ts`). When unsure, the person is asked; the photo goes to an AI only when they tap "Ask my AI what it is" or "Price sign or item" (offered only with an AI at an address turned on and not hidden), once, to `POST /api/assistant/read-photo` (`readPhoto`, `photoReading` in `core/src/assistant.ts`; test
  `server/tests/readPhoto.test.ts`), which says what it is; a price sign or item is offered for Wanted (`/api/media/wanted`,
  `core/src/mediaLists.ts` `wish`; the choice row still uses `/api/assistant/read-sign`). An answer about a price sign goes into the shared chat and the chat button opens (`OPEN_CHAT`). The choice row is `components/PhotoChoice.jsx`.
  **Hide AI** (Settings, AI) saves the assistant's `show: 'hidden'` (`core/src/assistant.ts`); every place that shows AI asks the one hook in `components/useAi.js` (`useAi`, `visibleAi`), and keeps the setup. A receipt, recipe or note is handed, with the words already read, in memory only (`frontend/src/photoHandoff.js`, cleared by `clearChat`) to the reader that
  already exists: `TripDone` in `pages/Groceries.jsx`, `FromPhoto` in `pages/Recipes.jsx`, `components/ScanNote.jsx`. `components/AiBadge.jsx` is the one AI mark on every AI action.
  The chat uses the connector's own tools (`assistantTools` in `core/src/connector.ts`): reads run at once, and every
  add, change or remove comes back as a `tool` suggestion the person must tap Yes on, which calls
  `POST /api/assistant/do` (`doTool`). With Claude it uses `/messages` tools; with an address model (LM Studio and
  other OpenAI-style servers) `toolChat` uses `/chat/completions` tools, and falls back to the one-shot answer when
  the server says it has no tools. Bring your own AI: nothing is included with the app.
- Ask my AI app (no server and no key: a request goes out by Share or Copy, and the answer comes back by pasting): the sheet
  `frontend/src/components/AskMyApp.jsx`, opened from More on `pages/Week.jsx` ("Dinners from my AI app") and `pages/Things.jsx`
  ("List what's on a shelf"); the words of the request `frontend/src/askAppText.js`; reading, adding and Undo
  `core/src/askApp.ts`; addresses `server/src/askAppRoutes.ts` (`/api/assistant/app/dinners`, `read`, `add`, `undo`, adults only).
  The answer's labels (`DINNER:`, `GROCERY:`, `THING:`, `END`) are the same in every language and there is none that changes or
  removes. Looking an answer over is free; adding is covered by the trial and the unlock (`access.ts`). Spanish
  `lang/es/ask-app.js`. Tests `core/tests/askApp.test.ts`, `server/tests/askApp.test.ts`; walk-through `ask-app`.
- Use Life Is from your AI app: `frontend/src/pages/Connect.jsx`, `components/Connector.jsx`,
  `server/src/connectorRoutes.ts`, `connectorAuth.ts` (the sign-in an AI app does), `core/src/connector.ts`; tests
  `core/tests/connector.test.ts`, `server/tests/connector.test.ts`; walk-through `connector`. Every tool is in the
  `TOOLS` list in `core/src/connector.ts`: reads, then adds (grocery lines, events, reminders, list titles, pantry,
  meals with `add_meals`, recipes with `add_recipe`), then the separately ticked checking off and pantry changes.
  Undo for each kind of add is in `undo()` at the bottom of the same file. `remove_from_pantry` and `remove_groceries`
  file what they remove in the trash (`core/src/trash.ts`); the "It may move pantry items to the trash" tick is
  `ai_connections.may_trash_pantry` (migration 116, on by default). The wishlist has its own section (`wishlist`) and its
  own tick, `ai_connections.may_change_wishlist` (migration 124, off by default): `get_wishlist` reads, `add_wish`,
  `change_wish` and `mark_wish_got` write, all through `core/src/wishlist.ts` so a wish for the connection's own person is
  neither read nor changed. No tool takes a wish off. Undo of `add_wish` is the `'wish'` branch of `undo()`.
  Change and remove for events, reminders, meals, recipes, things, projects, list titles, jottings and spending
  have two ticks, `ai_connections.may_edit` and `may_remove` (migration 140, both off by default). Tools flagged
  `edit` or `remove` are checked in `refused()`. Every remove goes to the trash, and `noteRemoval` writes one
  `ai_removals` row (kept 90 days); `core/src/dontForget.ts` shows the person in charge an "AI removals" line on
  Home for 7 days. Test `core/tests/connectorChanges.test.ts`.
  Projects can be set up whole: `add_project` takes `steps`, `uses` and `costs`, `add_to_project` adds more, `get_project`
  reads one back with the ids, `change_project_step`, `change_project_use` and `change_project_cost` change one, and
  `remove_from_project` removes some. The lists are checked in `partsOf` and put on in one go by `createProject` and
  `addParts` in `core/src/projects.ts`, so a bad part adds nothing. A link to a thing, and where it is kept, needs Things
  checked too. No tool marks a cost paid or touches a paid one. What an AI app is told on connecting, with how to set up
  a repair, is `connectorInstructions`. Test `core/tests/connectorProjects.test.ts`.
  Places: `add_place` (Things and "It may add things") makes a room or a spot inside one through `addPlacePath` in
  `core/src/inventory.ts`, which uses a place that is already there, whatever its capitals, and makes all of a path or
  none. `find_things` lists every place under `places`. `add_thing` and `change_thing` never make a place (`placeOf`):
  their refusal names `add_place`. No tool renames, moves or removes a place. Test `core/tests/connectorPlaces.test.ts`.
  Stickers: `make_stickers` (Things and "It may add things") takes thing ids and gives each thing its sticker code (`thingStickers`
  in `core/src/inventory.ts`, the same code the app's sticker page uses). Core only says what to print (`Done.stickers`,
  `callToolFull`); `server/src/connectorRoutes.ts` draws the sheet (`server/src/stickerSheet.ts`: pdf-lib and the `qrcode`
  package, level H code with the owner's heart from `server/src/stickerHeart.ts`, traced from `stickers/qr-code-cream-heart-1800px.png`),
  lettered in the promo fonts (Fraunces soft bold and Nunito bold, cut from `docs/site-src` into `server/src/fonts/` with their OFL files; kept in `server/src` because the Docker image copies only that), keeps it in memory for an hour under a random 32-character address (`/connector-file/<code>.pdf`, public, 404 when the
  household switch is off) and puts the link in the answer. A connection can only return text, so a link is the way a file
  reaches the chat. Sizes: large 3.5 x 2 in (ten to a Letter page), small 2 x 1 in (thirty), tiny 1 x 1 in (seventy; the code is 0.72 in wide, so an address over about 55 characters is too dense to print small); wide or tall except tiny. `theme` makes the sticker a piece of that app theme: its colors (`core/src/stickerThemes.ts` and `frontend/src/stickerLooks.js`, both made by `frontend/scripts/themes.mjs`, which also checks each code keeps 7 to 1), its fonts and its touches (`server/src/stickerStyles.ts`: a bar with "Life Is" over a card, ruled paper, scan lines, rivets, rings, pixel edges; flat shapes only, the owner's heart or the app's pixel heart; the stripe is the classic look's only; fonts in `server/src/fonts/`, each cut at one weight from `frontend/src/fonts`). `show` turns the name, place and asset number on and off. The sticker maker page (`frontend/src/pages/StickerMaker.jsx`, `/things/stickers/maker`, walk-through `sticker-maker`) picks all of these with a preview. The in-app assistant is
  not offered it (`file: true`). The pages get the same PDF from `POST /api/things/stickers/pdf` (`server/src/stickerRoutes.ts`,
  kept out of `makingRoutes.ts` because that file is built into the phone app) through the Save as PDF button on
  `frontend/src/pages/ThingStickers.jsx` (not in the phone app or the browser demo). The pages draw the heart
  code in `frontend/src/qr.js` (`qrPicture(..., { heart: true })`) from `frontend/src/qrHeart.js`; a test in
  `server/tests/stickerSheet.test.ts` checks it holds the same heart as the server. Tests `core/tests/connectorStickers.test.ts`,
  `server/tests/connector.test.ts`, `server/tests/stickerSheet.test.ts`.
- Short requests and voice shortcuts: `frontend/src/pages/DoAction.jsx`, `server/src/actionRoutes.ts`,
  `keyRoutes.ts`, `personalKeys.ts`, `core/src/actions.ts`, `voice.ts`; tests `core/tests/actions.test.ts`,
  `voice.test.ts`, `server/tests/keys.test.ts`; walk-through `keys`

### Webhooks and their reminders

`core/src/webhooks.ts` (`announce` for changes, `remindHooks` for reminders), `server/src/webhookRoutes.ts`, tables `webhooks`,
`webhook_deliveries` and `webhook_reminders` (migration 111). `remindHooks` runs from the 5 minute timer in `server/src/main.ts`; no other
timer. It sends `chores.due` (due on its day), `chores.late` (past its day) and `pantry.low`, each once per hook per due day or low crossing
(the mark in `webhook_reminders`; a failed send is tried again). The body adds the name, `due_on` (chores) or `amount`, `unit` and `low_at`
(food). Bills and renewals are left out and no money is ever sent. A person picks them with the Chores and upkeep and Pantry parts in
Settings, Your own tools, Webhooks (`frontend/src/components/Webhooks.jsx`). Tests: `server/tests/webhooks.test.ts`, walk-through `webhooks`.

### Home Assistant (a separate piece, in Python)

This part is not inside the app. It runs inside a person's Home Assistant (a smart home program) and reads their Life
Is with an API key, over the same `/api/...` addresses the pages use. It changes only the grocery list and what is checked out, and only when the key has Change on groceries or Media. It shows the calendar's events and reminders too, read only.

- The integration: `custom_components/lifeis` (Python). `config_flow.py` is the setup screen, `api.py` talks to Life Is (reads, plus the grocery add, tick and delete),
  `coordinator.py` asks every 5 minutes and counts chores due, groceries left and low pantry foods (grown-ups only titles are counted, never named), `sensor.py` and
  `binary_sensor.py` show them, `todo.py` is the grocery to-do list (Change on groceries is found by asking to tick off line 0), `calendar.py` is the calendar (it reads 14 days on each check for the next event and the Today on the calendar sensor, and asks Life Is for a calendar card's stretch in pieces of 62 days, a year at most; Only me events are left out), `services.py` adds the `lifeis.check_out` and `lifeis.check_in` actions (find a movie by title, say which ones fit when more than one does), `strings.json` holds every word on its screens (copy it to `translations/en.json`).
- `hacs.json` at the top folder lets HACS (Home Assistant's add-on store) install it from this project.
- What it reads: `server/src/apiKeys.ts` and `server/src/apiReach.ts` decide what a key may read; the answers come
  from `core/src/upkeep.ts` (chores), `core/src/kitchen.ts` (grocery list and pantry), `core/src/calendar.ts` (`events`: the events and reminders).
- Guide: `docs/guide/home-assistant.md`. Tests: `home-assistant-tests` (run with a Python that has Home Assistant:
  `python -m unittest discover -s home-assistant-tests`); `home-assistant-tests/live_check.py` tries it against a real
  Life Is and prints what the sensors show.

### Search

- Piece: `frontend/src/components/Search.jsx` (one answer shows as a big card with the full place path from `place` in
  the result; the mic shows only when the browser says its voice typing runs on the device, `SpeechRecognition.available`
  with `processLocally`. No cloud service there. In the phone apps the mic uses the phone itself, and the sound stays on
  it: `frontend/src/device/listenHere.js`, with `LifeIsListen.swift` on iPhone and `LifeIsListen.java` on Android 12 on.
  An Android phone that can't do that is offered its usual voice typing through
  `frontend/src/device/phoneVoice.js` and the plugin `@capacitor-community/speech-recognition`; that may send the sound
  to Google, so it is off until turned on from the mic or in Settings (`frontend/src/components/PhoneVoice.jsx`,
  section `voice-search`), kept per phone in this app's storage, and listed on What this app sends and the privacy check-up)
- Settings in the answers: `frontend/src/settingsList.js` (every part of Settings with the words that find it, English and
  Spanish) and `frontend/src/findSetting.js` (the looking). It happens on the screen, not on the server.
- Routes: `server/src/everydayRoutes.ts` (`/api/search`)
- Core: `core/src/search.ts` (the grocery list and the next trip are the kind `grocery`); how a search box reads what was typed (plain words, and AND, OR, NOT, + and -, and
  "quotes") is `core/src/searchQuery.ts`, shared with the boxes that narrow one list (`listRecipes` in `kitchen.ts`,
  `list` in `media.ts`, `listItems` in `inventory.ts`), the family screen's find, the AI-app tools `find_recipes` and
  `find_things` in `connector.ts`, and the assistant's `get_media`. A plain search there still matches as it did.
- Tests: `core/tests/search.test.ts`, `core/tests/searchQuery.test.ts`, `core/tests/connectorSearch.test.ts`
- Walk-throughs: `search`, `friendly-search` (the phone part uses a stand-in for the plugin, `window.lifeisTryPhoneVoice`)

### Tags

- Page: `frontend/src/pages/Tags.jsx`. Piece: `frontend/src/components/tags.jsx`
- Routes: `server/src/tagRoutes.ts`
- Core: `core/src/tags.ts` (the `KINDS` list says what can be tagged; `food` is a pantry food, so the tag sits on
  the food itself; `joinInto` in `kitchen.ts` moves a food's tags when two foods are joined)
- Tests: `core/tests/tags.test.ts`, `foodTags.test.ts`
- Walk-throughs: `tags`

### Free versus unlocked

- Core: `core/src/access.ts` (what is free, and what the one-time unlock covers; the 14-day trial, counted from the
  first write in a covered part; after it, nothing is hidden, it just cannot be changed). Applies only when Life
  Is keeps its data on the device.
- Phone: `frontend/src/device/unlock.js` (the one-time unlock bought through Google Play Billing, answered by
  `LifeIsBilling.java`; a refund shows up the next time Google Play is asked), `pcCode.js` (the code that unlocks
  a Windows version, kept for later: the Windows add-on is paused, Dec 15, 2026, and nothing offers it)
- Pieces: `frontend/src/components/AccessNote.jsx`, `UnlockButtons.jsx`; Settings group "Unlocking Life Is", with its words in
  `UnlockWords.jsx`. The unlock covers what is in Life Is today: don't call it "everything"
- Easy to find (owner, Dec 22, 2026): `components/UnlockSpots.jsx` has the first row in Settings and the line on Home, which can be closed
- After a purchase, a restore, or one approved later: `frontend/src/unlocked.js` holds the message and `components/UnlockedDialog.jsx`
  shows it until it is closed. `device/unlock.js` is what says it
- iPhone and iPad only: the trial starts with a tap, as a $0 App Store purchase (`trial_14_day`). `trialStart.js` holds the question,
  `device/adapter.js` holds the change that waits for the answer, `components/TrialStartDialog.jsx` and `TrialWords.jsx` are the step, and
  `startTrial` in `device/unlock.js` keeps Apple's first day. Everywhere else the first change starts it. More in `docs/iphone.md`,
  "The free trial". Test: `server/tests/iphoneTrial.test.ts`. Walk-through: `trial-iphone`
- Free recipes (owner, Dec 12 and Dec 17, 2026): `core/src/recipeLimit.ts` keeps 25 recipes before the unlock, only in the app
  keeping data on the phone (`frontend/src/device/answer.js` sets it and takes it off once unlocked; the 14-day trial does not lift it).
  `GET /api/access` also answers `recipes: { kept, free, warn_from }`. The pages' side is `frontend/src/components/PaidGate.jsx`:
  `useAccess`, `useRecipeRoom` (the quiet "{n} free recipes left" line from 20, in `pages/Recipes.jsx`; at 25 adding and importing open
  the note with `UnlockButtons`; a refused save keeps the form and its words), `TooMany` (a file or MealBoard paste that would go over,
  said before the import), and `useFeatureGate` / `PaidNote` for features with no request behind them (print a recipe, print the week,
  importing from a photo, cooking mode): open while the state is unstarted or trial, a short note once ended. Cooking mode checks only
  when it opens (`CookingView.jsx`), never mid-cook. The kitchen's everyday pages show no trial banner; its paid tools (Prices, Plan 2 weeks,
  Preserving, Batches) show `AccessNote` inside their own sheet or page. The paid/free split by address is `PAID_KITCHEN` in `access.ts`.
- Walk-throughs: also `free-recipes`
- Tests: `core/tests/access.test.ts`, `core/tests/finishingAfterTrial.test.ts`, `server/tests/deviceFinishing.test.ts`
- Walk-throughs: `trial`, `unlock`
- Store words: `docs/store-listing.md`

### The look

- The ticker (off by default, a switch in Settings, Look): lines are made in `core/src/ticker.ts`, answered at `/api/ticker`
  by `server/src/tickerRoutes.ts` (kinds.ts row `ticker`), and the switch lives in `user_settings` (`ticker_on`; older
  apps also keep `ticker_tip_done` for a tip they showed on Home), so there is no table. The band is `TickerBand` in `frontend/src/components/Ticker.jsx`
  (styles `.life-ticker` in `frontend/src/index.css`, shared state in `frontend/src/tickerStore.js`), and the switch is
  `TickerSwitch` in Settings. Tests: `core/tests/ticker.test.ts`, the ticker test
  at the end of `server/tests/kinds.test.ts`. Walk-through: `ticker`.
- The top bar and the flat stripe under it: `frontend/src/App.jsx` and `BarStripe` in
  `frontend/src/components/Art.jsx`. The sign-in card has its own stripe in the same file.
- The look's stripe, headings and soft boxes are in `frontend/src/look.css`: headings and boxes change under any element
  with `data-look`, the box itself is `cardClass` in `frontend/src/components/ui.jsx` (marked `app-box`), and
  `frontend/src/components/look.js` makes section headings take turns, green then plum.
- Pictures are only the owner's own files, listed in `frontend/src/art.js`. A slot with no file shows nothing.
- Printing: `frontend/src/print` (`PrintFrame.jsx`, `printStyle.js`, the sheets). The trial line stays off paper.
- Tests: `core/tests/zine.test.ts`, `printParts.test.ts`. Walk-throughs: `printouts`, `filled-prints`,
  `accessibility`, `touch-targets`, `screen-sizes`, `voice-samples` (phone pictures of pages for the voice rules)

### The demo copy

- Server: `server/src/demo.ts` (turned on with `DEMO_MODE=1`, see `docker-compose.demo.yml`; it fills the made-up
  household from `demoFill.ts`, `demoYear*.ts`). `server/src/bigHousehold.ts` (with `DEMO_BIG=1`) is a much
  bigger made-up household for checking that pages stay fast.
- The public demo no longer runs on a server. It runs in each visitor's browser, as plain files: the phone app's
  build, started already filled (`frontend/src/device/demo.jsx`, `frontend/src/browserDemo.js`,
  `frontend/vite.demo.config.js`, note at the top from `components/BrowserDemoNote.jsx`), built by
  `scripts/build-browser-demo.mjs` and published with the website at `/demo/`.
- Tests: `server/tests/demo.test.ts`
- Walk-throughs: `demo`, `browser-demo`, `big-household`

## The phone app

The phone app runs the same pages as the website. `frontend/src/device` is what makes it work with no server.

| File | What it does |
|---|---|
| `main.jsx` | Where the app starts. Decides whether requests are answered on the phone or sent to a Life Is you host. |
| `Welcome.jsx` | The first screen: Start, "I have a backup", or the address of a Life Is you host. |
| `answer.js` | Answers the pages' `/api/...` requests inside the app, using the server's own routes files. |
| `adapter.js` | Hands every request the pages make to `answer` in place of going out. |
| `phoneAnswer.js` | Turns what the phone hands back from an outside address (already-read JSON, or an error) into what Life Is expects. |
| `nativeDatabase.js` | The database on the phone (encrypted). The key is made on the phone and kept in its keystore. |
| `database.js` | A stand-in database for trying the phone app in a browser. Not the real one on the phone. |
| `kept.js` | The few settings the app must remember: where Life Is is kept, and the pass for a hosted one. |
| `remote.js` | The mode where the phone is only a window onto a Life Is you host yourself. |
| `outside.js` | How the phone asks an outside address for something (a recipe web page, a barcode), only when a page asks. Never the weather, a film, album or game's barcode, or an owner's manual: `answer.js` holds them back and refuses open-meteo.com, musicbrainz.org, upcitemdb.com and archive.org's search. |
| `autoBackup.js` | The weekly backup, made when the app is opened, put in the phone's Documents. |
| `handOver.js` | Gives a file the app made (a backup) to the phone's share sheet. |
| `phoneReminders.js` | Works out the next seven mornings' reminders and hands them to the phone. |
| `phoneWords.js` | The words of those reminders, in one place. A reminder says only how many things are due unless the person chose to say what each is. |
| `cookCard.js` | Cooking on an Android phone's Lock Screen: what the card says, handed to `LifeIsCooking.java`. `watchCook.js` decides when. |
| `homeWidget.js` | The Home Screen widget: the small plain copy it shows (seven days of dinners, up to 20 open grocery lines, the theme's colors), made only while the switch in Settings (`components/HomeWidgetSetting.jsx`) is on, and cleared on sign-out. `LifeIsWidget` is the plugin on both phones. |
| `sharedIn.js` | Hands a page or text shared to Life Is over to `frontend/src/recipeShared.js`, which opens "Import a recipe" with it. Plugin `LifeIsSharedIn` on both phones. Up to 20 wait their turn. |
| `askReview.js` | The store's own rating box, after cooking (`LifeIsReview.swift`, `LifeIsReview.java`). When and how often are two numbers at the top. `CookingView.jsx` sends `lifeis-cooked` when an adult finishes cooking; only `main.jsx` listens. Test `core/tests/askReview.test.ts`, walk-through `ask-rating-phone`. |
| `phonePrint.js` | Print on the phone: opens the phone's own print screen (a printer or Save as PDF) through `LifeIsPrint.java`. |
| `unlock.js`, `pcCode.js` | The one-time unlock through Google Play, and the code for a Windows version, which is paused and not offered (see "Free versus unlocked"). |
| `demo.jsx` | Starts the phone app's build already filled, for the demo that runs in a visitor's browser. |
| `listenHere.js` | The mic in search, turned into words by the phone itself (iPhone, and Android 12 on where the phone can). |
| `phoneVoice.js` | The Android phone's usual voice typing for the mic, offered only where `listenHere.js` can't. Off until turned on. |
| `phoneContacts.js` | Choosing one person from the phone's contacts, for a "who to call" entry. |
| `phoneModel.js` | The phone's built-in AI, for the assistant. |

Other files for the phone app:

- `frontend/vite.device.config.js` and `frontend/device.html`: how the phone app's pages are built (into
  `frontend/dist-device`). The website's pages come from `frontend/vite.config.js` into `frontend/dist`.
- `frontend/src/storeHold.js`: the list of parts the Android app leaves out for now, because Google Play does not let
  a personal account publish medicine management: Medicines, Caring for, Checkups, Check-in and Measures
  (`HELD_ON_ANDROID`). Their chips, pages, links and morning reminder lines are held back on Android only; nothing
  is deleted, and a browser or a hosted Life Is shows them as before. Empty the list to bring them back. Workouts stay.
- `frontend/capacitor.config.json`: Capacitor, the tool that wraps the pages as an Android app.
- Android settings, in `frontend/android/app/src/main`:
  - `AndroidManifest.xml`: what the app may do (camera, internet, notifications) and the links it opens.
  - `java/living/lifeis/app/MainActivity.java`: starts Capacitor. `LifeIsBilling.java` talks to Google Play for the
    unlock (Play Billing 8.3.0), and `LifeIsPrint.java` opens the phone's print screen. `LifeIsListen.java` hears the mic in search, on the phone.
    `LifeIsReview.java` asks Google Play for its rating box (Play In-App Review 2.0.2).
    `LifeIsCooking.java` and `CookCard.java` show cooking on the Lock Screen (a Live Update on Android 16 and up).
  - `java/living/lifeis/app/LifeIsWidget.java` and `HomeWidget.java`: the Home Screen widget, drawn from
    `res/layout/home_widget_*.xml`. `res/xml/home_widget.xml` sets its size. The copy in `res/xml-v36` keeps it off the
    Lock Screen on Android 16 and up.
  - `java/living/lifeis/app/LifeIsSharedIn.java`: what was shared to Life Is from another app.
  - `res/xml/shortcuts.xml`: what long-pressing the app icon offers.
  - `res/xml/carried_backup.xml` and `carried_backup_older.xml`: what the phone's own backup may take (one
    folder, and nothing else).
  - `res/xml/file_paths.xml`: folders the app may hand files out from.
  - `res`: icons and splash screens.
- An Android build needs the owner's yes first (it is heavy on this PC).

## The database

- On the server: one encrypted SQLite file under the data folder (`DATA_DIR`). The key is in a separate folder
  (`KEY_DIR`). See `server/src/database.ts` and `server/src/keys.ts`.
- On the phone: the file made by `frontend/src/device/nativeDatabase.js`.
- The shape of the database is `core/src/migrations.ts`. It is a numbered list of changes, called migrations
  (the last is number 115 as of Dec 8, 2026). Each runs once, in order, and the database remembers the last one it ran.
- The rules:
  - A new change is always a new migration at the end of the list. Never edit an old one.
  - One new migration at a time.
  - Only plain `CREATE TABLE` and `ALTER TABLE ADD COLUMN`. No rebuilding tables.
  - A new table must also be added at the front of the drop list in the upgrade test, in `server/tests/app.test.ts`.
- If a database is newer than the program knows, the program refuses to start. It says to update Life Is or
  restore the copy made before the upgrade.
- Date columns hold the person's own day. A bill or goal keeps the day it was made (`made_on`), and a download carries it.
- `core/src/db.ts` is the one door to the database. `core/src/serialDb.ts` makes one connection take turns.

## The safety nets

These are run by a helper, from the project folder. The first four are tests.

| Command | What it catches |
|---|---|
| `cd core && npx tsc --noEmit -p . && npx vitest run` | A spell-check for the logic code (`tsc`), then the logic tests. Catches wrong answers in recipes, groceries, money, dates and so on. |
| `cd server && npx tsc --noEmit -p . && npx vitest run` | The same for the server: sign-in, the addresses, backups on the server. A "fetch failed" under load means rerun that one file alone. |
| `cd frontend && npx vite build` | Builds the pages. Catches a broken page or a page that reaches into `core/` (which works here and fails in Docker). |
| `node docs/build-site.mjs && node e2e/site.mjs` | Builds the website (`docs/site-src` and the guides in `docs/guide`, into `docs/site`) and checks it. Every line should say PASS. |
| `node e2e/run.mjs <names>` | The browser walk-throughs. Each starts a fresh empty Life Is on a spare port and clicks through it. No names runs all. `--slow` adds every screen size. `--build` builds the pages first. Never touches your real Life Is. |

A walk-through that fails once but passes when run alone is a flake (a one-time glitch). Anything else is real.

Two logic tests guard the words: `core/tests/wordLength.test.ts` flags an explanation over 20 words on the pages it
covers (the rest sits behind "How this works"), and `sameWords.test.ts` checks a page's copy of a word list against
core's.

Deploying is `bash scripts/deploy.sh`. Only when the owner says "deploy". In order, it:

1. Builds the new image first, while Life Is keeps running. If the build fails, nothing was changed.
2. Backs up the data (`private/backups/before-<branch>-<time>.tgz`) and checks the copy's size.
3. Starts the new version and waits for it to answer `/api/health`.
4. If it does not come up healthy, puts the previous version back.
5. After a good start, merges to `main` and pushes. GitHub then publishes the website and the browser demo from that
   push, and the script checks that both answer.

`bash scripts/deploy.sh` runs every test above first and stops if any fails (`--quick` skips them). After a good deploy only the 5
newest `before-*.tgz` backups are kept. `scripts/deploy-test.sh` tries the deploy script on a pretend copy. It
changes nothing real.

`node scripts/wiki.mjs <folder>` rewrites the GitHub wiki pages from `docs/guide`. `scripts/build-browser-demo.mjs`
builds the browser demo.

Other files at the top: `Dockerfile` and `docker-compose.yml` (how Life Is runs in Docker),
`docker-compose.demo.yml` (the old server demo), `CHANGELOG.md`, and the guides in `docs/guide` (the website's words).

`listings/` holds the files for people who run Life Is themselves from the public image
`ghcr.io/lconthehub/lifeis`: a plain `docker-compose.yml`, an Unraid template, a CasaOS app file and an Umbrel app
store folder. `listings/README.md` lists the launch-day steps. The image is built and pushed only by
`.github/workflows/release.yml`, and only when a `v*` tag is pushed. The first account can be made only from the home
network (`isLocal` in `server/src/app.ts`); behind a proxy, `TRUSTED_PROXY` names it (addresses or ranges such as
`10.21.0.0/16`), so a home visitor's address passed on by that proxy still counts as home.

## If X breaks, look here

| What you see | Point a helper at |
|---|---|
| Groceries wrong, missing, or will not add | `frontend/src/pages/Groceries.jsx`, `core/src/kitchen.ts`, `core/src/shopping.ts` |
| A recipe will not save or import | `core/src/recipeText.ts`, `core/src/recipeFiles.ts`, `core/src/mealBoardPaste.ts` (pasted MealBoard text), `core/src/recipeWeb.ts`, `frontend/src/pages/Recipes.jsx` |
| Quantities or units read wrong ("1 1/2 cups") | `core/src/units.ts` and `core/tests/units.golden.json` |
| The week's meals or the week's grocery list is off | `frontend/src/pages/Week.jsx`, `core/src/kitchen.ts`, `core/src/prep.ts` |
| Morning reminders stopped | `core/src/reminders.ts`, `server/src/push.ts`; on the phone, `frontend/src/device/phoneReminders.js` |
| A chore or upkeep job shows the wrong due date | `core/src/upkeep.ts`, `frontend/src/pages/Upkeep.jsx` |
| A chore that takes turns is on the wrong person | `core/src/turnKeys.ts` (the rule), `turnFinished` and `takeBackTurn` in `core/src/upkeep.ts` |
| The phone app will not open, or opens to the wrong screen | `frontend/src/device/main.jsx`, `Welcome.jsx`, `kept.js`, `frontend/android/app/src/main/AndroidManifest.xml` |
| The phone app lost or cannot read its data | `frontend/src/device/nativeDatabase.js`, `core/src/migrations.ts`, `core/src/db.ts` |
| A backup will not make or will not restore | `core/src/backup.ts`, `frontend/src/device/autoBackup.js`, `frontend/src/components/YourFiles.jsx`, `server/src/exportRoutes.ts` |
| "Download everything" is missing something | `core/src/exportAll.ts`, `server/src/exportRoutes.ts` |
| The README of "Download everything" has English where it should be Spanish | `core/src/exportAllEs.ts` (add the Spanish under the English sentence) |
| Cannot sign in, or the second step fails | `server/src/auth.ts`, `server/src/secondStep.ts`, `server/src/passkeys.ts`, `server/src/singleSignOn.ts`, `frontend/src/pages/Login.jsx` |
| The server says the database cannot be opened | `server/src/database.ts`, `server/src/keys.ts` (is the keys volume attached?) |
| A medicine, checkup or care page is missing on the Android app | `frontend/src/storeHold.js` (it is held back on purpose) |
| The screen clears too soon, or Hide will not show the sign-in | `frontend/src/components/ScreenGuard.jsx`, `frontend/src/screenGuard.js`, `server/src/auth.ts` |
| A kid or helper sees too much, or too little | `server/src/kinds.ts`, `server/src/pages.ts`, `core/src/signins.ts` |
| The unlock or the 14-day trial is wrong | `core/src/access.ts`, `frontend/src/device/unlock.js`, `frontend/src/components/UnlockButtons.jsx` |
| The second backup copy fails | `core/src/backupCopy.ts`, `server/src/backupCopyRoutes.ts` (the card in Settings shows the last error) |
| Money, budget or a bank file import is wrong | `core/src/money.ts`, `core/src/budget.ts`, `core/src/bankStatement.ts`, `frontend/src/pages/Money.jsx` |
| The calendar is missing something, or the phone calendar link is empty | `core/src/calendar.ts`, `core/src/feed.ts`, `server/src/enjoyingRoutes.ts` |
| A shared house manual link does not work | `core/src/manual.ts`, `server/src/app.ts`, `frontend/src/pages/Manual.jsx` |
| Search misses something | `core/src/search.ts` |
| AND, OR, NOT, + or - or "quotes" in a search do the wrong thing | `core/src/searchQuery.ts` (`readSearch` reads it, `searchWhere` turns it into SQL, `matchesSearch` checks text), tests in `core/tests/searchQuery.test.ts` |
| Things or places: wrong place, sticker will not scan | `core/src/inventory.ts`, `core/src/whereabouts.ts`, `frontend/src/pages/Places.jsx`, `ThingStickers.jsx` |
| A film, show or book lookup finds nothing | `core/src/lookups.ts`, `frontend/src/pages/Media.jsx` (lookups are off until turned on in Settings) |
| Find the manual finds nothing, or a kept manual is wrong | `core/src/thingManual.ts` (the make and model, the one kept), `findManuals` in `core/src/lookups.ts` (the Internet Archive; off until turned on), `frontend/src/components/ThingManual.jsx` |
| The assistant or the AI-app connector will not answer | `core/src/assistant.ts`, `server/src/assistantRoutes.ts`, `core/src/connector.ts`, `server/src/connectorRoutes.ts` |
| A page looks broken on a phone-sized screen | The page file in `frontend/src/pages`, then `node e2e/run.mjs screen-sizes --slow` and `touch-targets` |
| Home Assistant shows no Life Is sensors, or wrong counts | `custom_components/lifeis/coordinator.py`, `custom_components/lifeis/api.py`; in Life Is, Settings, Your own tools, API keys (is the key on, and set to Read?) |
| An update did not start and the old one came back | `scripts/deploy.sh` output and the log in `private/logs` |

A good first message to a helper: name the part of the app and the symptom, then give the files from this map. For
example: "Groceries will not add an item on the phone. Look at `frontend/src/pages/Groceries.jsx`,
`core/src/kitchen.ts` and `frontend/src/device/answer.js`. Run the kitchen tests in `core/tests` first."
