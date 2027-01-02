# Changelog

All notable changes to Life Is are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Jottings can be tied to a project, a thing, a recipe, a plan or a pet. When a jotting names one, Life Is asks
  "Tie this to ...?" and ties it only on a Yes. **Tie to...** on the Jottings page picks one by hand.
- **Its story** on a thing, recipe, project and pet: one list of what happened to it, by year, read from what Life Is
  already holds. Your own tied jottings show there, only to you.
- Search also finds your jottings, the house manual, project steps and work notes, and a plan's traditions. Answers are
  grouped by kind.
- **Look back** (Calendar, More): any past day, and today's date in earlier years. A Home card, "This time last
  year", shows once there is an earlier year. A year in review, "Life in 2026", counts meals cooked, projects finished,
  upkeep done and plans held. Money, medicines, checkups and check-ins are left out.
- **Pass it on**: pick stories, give the book a title, and print it or save it as a PDF. Your jottings and what things
  cost stay out unless you check the box.
- A date on the calendar can repeat every week, every two weeks or every month, with a last day if it ends.
- AI apps can put a note on a date and add to it, show past days on the calendar, add a note to a project, and bring
  back what they moved to the trash. An AI app still never reads a date's note.

### Changed

- A thing's page shows **Its story** where it showed **Its history**. The same lines are there.

## [0.5.0] - 2027-01-01

The phone apps with these changes are version 1.0.13.

### Added

- A Home Screen widget on iPhone, iPad and Android, with today's dinner and what is left to buy. It is off until you turn on
  **Home Screen widget** in Settings, and it stays off the Lock Screen.
- Share a recipe to Life Is from any browser on your phone: tap Share, then Life Is. The recipe comes in as the site wrote it,
  for you to check and save. On an iPhone or iPad, open Life Is after you share.
- AI apps can make label stickers for things you own. Ask for stickers and the app gives you a PDF to print: 3.5 by 2
  inches, ten to a page (or 2 by 1 inch, thirty, or 1 by 1 inch, seventy), wide or tall, in the look of any of the app's themes (its fonts, colors and touches). Each has the name and a QR code that opens that thing in your
  Life Is. The new Sticker maker (in Things) picks the things, the look, the size, the way up and what shows, with a preview, and saves the same PDF. Needs Things and "It may add things".

- Scan the sticker on a fridge, freezer or cupboard to put food in or take it out. **Putting in** also reads a store
  receipt, and each line can go to any place or shelf.

### Changed

- QR codes on stickers and jar labels now have the outlined heart in the middle.
- The Cape Fine theme is now called Life Is A Beach. It keeps its place in Settings, so anyone using it still has it.
- Shop: each line has a Set store button (or its store), so a hardware item can be sent to Ace from the store. Prices, the
  running total and the find box stay out of the way until you tap Prices (or have 9 or more lines). Item names in the full
  list now look tappable.

## [0.4.0] - 2026-12-26

The phone apps with these changes are version 1.0.12. The Home Assistant integration is version 0.4.0 too.

### Changed

- The allergy check knows more foods. Wheat: buns, malt, beer, soy sauce, shoyu, oats and oatmeal. Dairy: Goldfish
  crackers and pancake mix. Eggs: pancake mix. Sesame: hummus and its spellings.
- On **Things**, a name alone saves. With no kind picked, the thing goes under a kind named **Other**. A new place typed
  under **Where it is** is made when you save, and the Save message scrolls into view.
- A chore or home job never done says **Not done yet**, not a day it was due. Bills and renewals keep **Past due since**.
  A renewal renewed with no "How often" asks for its next date. Noting miles or hours stays free after the trial.
- A bill's page and form leave out chore words (first step, what it needs, activity, done by) and say **Each time it was
  paid**.
- Recipe stars are named **Go-to for the household** and **Star for me**.
- On **Groceries**, the link on a line says **Save for later**, and the button for a store's savings says **+ Type in a
  savings book**.
- The two-minute start has one list in step 2, with Projects, Media and Money to tick. Its **Finish setting up** card
  goes away when Finish is pressed. The line about a server shows only in the phone app.
- First-day fixes: the day is no longer cut off in **Add to the week** on a phone, each calendar day's **+ Add** and the
  search button are 44px tall, calories on **The week** have a thousands comma, and the **Home lab** filter in search
  shows only once there is a Home lab link.
- The phone app's trial notes no longer say "the kitchen by hand". They say **Recipes, the week, groceries and your
  pantry are yours for good.** The paid kitchen tools say **The kitchen basics are yours for good.**
- Screens and messages say "server", not "computer", for a Life Is you run yourself: the first account, the second
  backup copy, putting a backup back, bank accounts, personal keys, what Life Is sends, and the hints about Docker.
  The README says it too.
- The demo's kitchen is stocked: over 30 foods in the fridge, the freezer and on a pantry shelf, so the week, the pantry
  and the grocery list show how they connect. The website's search example is now one the demo finds ("holiday lights").
- On **The week**, every meal still to cook has **Cook this meal**, not only planned recipes. A meal with no recipe opens
  cooking mode with its name and note, a timer and **Done cooking**. The button opens the dish you tapped first, and a
  dinner no longer opens a dish planned for any time.
- **What Life Is sends** in the phone apps also lists the store's rating box and, on Android, the voice file for search.
- The store's rating box is only asked for on an adult's sign-in.
- The picture made for **Send a card** on Android is cleared when you open Life Is again or sign out.
- Scan a note keeps every line you wrote, also a whole sentence among lines with list marks.
- Dinners and things from your AI app are added all together or not at all.
- Messages cards on the iPhone match your theme, light or dark, with its colors and fonts. So do the screens where you pick
  and open one. A recipe that came out of a book is no longer offered there.
- Pasting a grocery list copied from an AI app: when its things have list marks, the talk around them, bold headings and
  code marks are left out.
- A new look, starting with Home: a rust, orange and gold stripe under the top bar, big headings with a soft gold
  shadow, and soft rounded boxes with no borders. **Don't forget** is one row for each item, routine steps keep their
  low-stock note on the same row, the next three days sit side by side on a wide screen, and the ticker tip card is
  gone (the switch is still in Settings, Look).
- The usual order on Home now puts **Routines** before **The next three days**. An order you saved is kept.
- Words that name a guide or a part of Settings are now links that open it: the Siri and Shortcuts guide on the
  Personal keys card, the weather, email, AI model and look-up switches, and the NHTSA site after a recall check.

### Added

- Home Assistant: your calendar's events and reminders show as a Home Assistant calendar, read only, with a **Today on
  the calendar** sensor (version 0.4.0 of the integration). Events marked Only me are left out. The API key needs
  **Calendar** set to **Read**. Guide: `docs/guide/home-assistant.md`.
- **Day counts**, a chip on Routines: how long since a day ("Haircut, 6 weeks ago") or until one ("12 days until Beach trip").
  **Again today** sets one to today, with undo. Just for you unless you share it. A small card shows on Home once you have
  one. (Migration 151.)
- **Find the manual**, on a thing that has a model: look for its owner's manual at the Internet Archive, pick one, and its
  link stays on the thing. Off until you turn on **Owner's manual lookups** in Settings, Connections. It sends the words in
  the search box, which start as the make and model, and nothing else. Never for guns or ammunition. Only on a Life Is you
  host: the phone app keeping things on the phone has no search, and shows a link already kept. (Migration 153.)
- **House wishlist**, under Things: one list of what the household wants for the house, with a price, a store and a note.
  Kids add and change their own. A thing you bought can go straight into Things.
- **Meters**, on House Manual: log what the power, water and gas meters say, see how much you use a day, and get a quiet
  line when use jumps. A number lower than the last one gets a plain question, and use never shows below zero.
  (Migration 152.)
- **What's new**: after an update, a short note over Home says what is new, once for each adult. Someone new to Life Is
  never sees it. (Migration 149.)
- Five more themes in Settings, Look, Theme: Cape Fine, Rust bucket, Motel dusk, Frog pond and Dream island. They come
  with the unlock on a phone.
- **Cleaning** in the ready-made upkeep sets: pick your rooms and jobs, and let people take turns.
- **Nutrition** on a recipe: calories and more for a serving, worked out from its ingredients on your device with the
  USDA's food table, or typed from a label. The week shows calories and protein. (Migration 145.)
- Chores that take turns: **Whose turn** on the chore's page picks who has it now, for when someone is away. The order stays.
  Any adult can do it, also on someone else's chore, where they see only its name, whose it is, the order and whose turn it is.
  **Who did it** names other adults and helpers in the turns too. (Migration 150.)
- Upkeep jobs as projects: a project can do an upkeep job, its steps can carry a spec, **Finish the job** logs it with the
  reading, and a project can be saved as a template. (Migration 147.)
- Cooking on an Android phone's Lock Screen, off until you turn it on in Settings.
- A skill people can add to Claude, which plans the week's meals through the AI app connection. Guide: `docs/guide/ai-app.md`.
- **Send a card** on Android: the grocery list, one line of it ("Can you grab this?"), an event, a recipe or a dinner vote
  goes to a chat as a picture in your theme, with the same thing in words. Life Is hands it to the phone's share sheet and
  sends nothing itself.
- The phone app now and then lets the store show its own rating box, after you finish cooking on three different days, and
  then not again for about four months. Nothing is asked first and nothing is offered for a rating.
- Web addresses in notes are links. Tap one in a project, a thing, a recipe, a plan, a jotting or any other note you wrote,
  and it opens in your browser. Mail and recall notices stay plain words.
- Quick buttons. Home has a row in the top bar: **Shop**, **Cook**, and the project you are working on, such as a repair.
  Every other page has one gold button that opens the same three. **Cook** opens cooking mode at the dish on the stove,
  or at the next meal planned today. The project's button goes away when the project is finished or paused.
- **Shop** opens the grocery list ready for the store: tap a store's name, check things off, type a price if you like, and
  choose **Done at** the store. The rest of the page waits until you choose **Done**.
- **Find on this list** on Groceries. It looks through every store, what is in the buggy and the next trip, and can add what
  is not there. The search at the top finds grocery lines too, and opens the list at that line.
- The search at the top finds settings. Type "password", "dark mode" or "weather" and tap the answer to go straight to that
  part of Settings. **Find a setting** on the Settings page now knows Spanish words for them too.
- Voice search in the iPhone and iPad app, and on Android phones that can, with the sound turned into words by the phone
  itself. It is not sent anywhere. An Android phone that can't is still offered its usual voice typing, which may send the
  sound to Google and is off until you turn it on.
- Your AI app can set up a whole repair, or any other project, in one go: the steps in order, the tools and parts it uses
  (linked to the things you own, with where each is kept) and what you still have to pay for. It is told to look at what
  you own before it says to buy something, and never to guess a size. It can check off, change, move and remove steps,
  uses and planned costs, each with the box for that checked. It never marks a cost paid. An AI app that already had
  **Projects** checked can now read a project's steps and notes too. Guide: `docs/guide/ai-app.md`.
- A thing's page lists the unfinished projects it is on, under **Projects**, with where each one is at. Tap one to open it.
- **Dinners from my AI app** (Week, More) and **List what's on a shelf** (Things, More), for the phone app and a Life Is
  you host. Life Is writes a request and shows all of it. You share or copy it to an AI app you already have, paste the
  answer back, check each line, and add. It only adds, and **Undo** takes it back. No server and no key.
- **Wide** or **Normal** for each box in Customize Home.
- Checking out a stack: pick who, then scan one thing after another. What is on the shelf is checked out, and what is
  out comes back, with **Undo** and **Change date**. **Checked out** is now its own page. Each check out is due in 14
  days (a household setting), and the morning list mentions what is past due. **Who had it** and **Who had what before**
  keep who had each copy and when; a kid sign-in sees only their own turns. The download has `checkout-history.csv`.
  (Migration 141.)
- Website: a **Things to ask** page with 20 requests to copy into a connected AI app, each with the boxes it needs.
  Linked from the AI app guide, the Meal plan prompt builder and the README.
- Staple meals: a recipe can have a Household star (a filled star, a go-to the whole household shares) and your own Mine
  star (an outline, only visible to you), each with its words. The recipe list can show only starred recipes. **Suggest a
  meal**, when you add a meal to the week, offers the household's go-tos first, only when you ask. Your AI app can read
  which recipes are household go-tos. (Migration 123.)
- Parts on and off: in Settings, **Parts of Life Is** turns Things and Places, Pantry, Meals, Calendar and House Manual
  off for the whole household (only a person in charge changes it), and the setup asks "What do you want help with?"
  first. A part that is off is tucked away from the bar, menus, search and the front page; nothing is deleted.
- Use-by days on the card after a shopping trip: each thing that went into the pantry gets a date box. Bananas, bread,
  lettuce and other food that rarely has a date printed get a suggested day. **Save dates** puts each day on the pantry
  too; if older stock there has a sooner day, the pantry keeps the sooner one.
- Single sign-on (OpenID Connect), on a Life Is you run: sign in with your household's provider, such as Authentik,
  Authelia or Pocket ID. Off until the admin turns it on in Settings › Account & sign-in, where they choose who gets in
  the first time: only people they added, or anyone the provider lets in (never as an admin). People link or unlink
  their own account there. Passwords keep working.
- Grown-ups only titles: an adult can mark a title (or several at once, with Select) as grown-ups only. A kid sign-in
  never sees it anywhere: not in the collection, search, a barcode scan, Checked out, counts, lists or exports. Kid
  sign-ins can now open the Collection, see the rest of it, and check copies out to themselves and back in, with no
  prices and no changes. A grown-ups only copy is never checked out to a kid ("That one is for grown-ups."), in the
  app, by API key or by voice. Home Assistant version 0.3.1 counts those titles in **Movies checked out** but names
  none of them ("1 grown-ups title"). The person picker no longer lists a household member who signs in twice.
  (Migration 127.)
- Checking out movies: a copy can be checked out to someone in the household (a child or an adult who signs in) or to a
  typed name, in one tap, and put **Back on the shelf** in one tap. Scanning a copy's barcode offers **Check out to...**
  or **Back on the shelf**. **Checked out** on the Collection lists what each person has and since when. A copy out over
  a month is mentioned calmly in your morning list. API keys with Change on Media can check out and in. Home Assistant
  version 0.3.0 adds `lifeis.check_out` and `lifeis.check_in` (by title, for Assist) and a **Movies checked out** sensor.
  (Migration 126.)
- Home Assistant: the grocery list is also a to-do list (version 0.2.0 of the integration). Add, check off and remove items
  from Home Assistant, or by voice with Assist, when the API key has Change on groceries. A key with only Read still
  shows the list. Guide: `docs/guide/home-assistant.md`.
- Home Assistant: a Life Is integration, added through HACS, shows chores due today or late, what is left on the grocery
  list and the pantry foods running low, with a pantry alert. It reads with an API key and changes nothing in Life Is.
  Guide: `docs/guide/home-assistant.md`.
- Pantry batches: tap a food in the Pantry to see each batch and where it is. **Split** makes a second batch, **Move** sends
  some of a batch to another place (frozen food moved to a fridge place starts thawing, with a use-by day), **Opened**
  suggests a use-by day for common foods, and **Change** sets one batch's amount and day. Using food up takes opened
  batches first, then the soonest use-by day. The AI connection's add to the pantry can give a use-by day.
- Holidays, under Plans: a plan that comes back each year, on the same date, on a weekday rule (the fourth Thursday of
  November) or on a day you set each year. Each year starts from last year's, with its own menu, guests, cards, gifts,
  decorations by spot with last year's photo, put-up and take-down lists, a dinner countdown counted back from when
  dinner is (a frozen turkey's thaw included), and a budget from spending tagged to the holiday. A birthday or
  anniversary on the calendar can become a holiday with one tap. Gifts for someone who signs in stay hidden from them
  until the day has passed.
- Receipt photos and in-store savings: a receipt is read on the device, full price and saving are kept apart, savings
  are totaled, price drops are noticed inside a store's window, and a savings book can be typed in. A check step
  asks you to check off what you got first.
- The budget now covers projects and grocery trips: a paid project cost is one spending entry, saved up for and
  flagged when it is over plan. The grocery list splits by store with estimates, and finishing a trip writes one
  entry per store. A bank charge that matches is not counted twice. "Still to get" uses the same store prices as the
  store card.
- Privacy policy and Your data page now list every outside connection.
- Personal keys and Siri Shortcuts (on a Life Is you run): a named key made in Settings, shown once and kept only as a hash,
  that lets a shortcut on your phone read the grocery list, add groceries, read today and the week's meals, and add a
  reminder, in short spoken sentences. A key can be turned off or deleted at once, sees only what its person can see, and
  never reaches guns or ammunition, measures, hidden gifts, money or mail. A new guide, Siri and Shortcuts, builds the
  five shortcuts step by step.

### Changed

- The website: a link to any page, shared in a text or on Reddit, now shows the page's title, a line about it and a
  picture of the front page. The front page has a button for Android testers at the top, and its words no longer say
  "no account". The Compare page is shorter about how each app was checked.
- Every page uses Lucide icons in place of the emoji it chose itself.
- A comma inside parentheses no longer cuts a grocery line or a recipe ingredient in two. "Nutritional yeast (next trip,
  $5.29 on Dec 23)" is now "Nutritional yeast" with the note "next trip, $5.29 on Dec 23". Lines cut before this stay
  as they are until you edit them.
- The undo button on a paid cost says "Mark not paid".
- A whole recipe page pasted under "Import a recipe" comes in clean: the recipe's own name, not "Skip to content" or
  the site's name, and no buttons, star ratings or photo credits among the steps. The pasted text is still kept whole.

### Removed

- The website no longer offers the Android tester sign-up: the "Become an Android tester" button and part, the
  testers' group link and the Google Play opt-in link are gone from the front page, and the README no longer links to
  them. The top of the front page is back to "Try the demo" and "See what it does".

## [0.2.0] - 2026-11-23

### Added

- AGPL-3.0 license, contributor guide, and security policy.
- A test workflow on GitHub that runs the type checks, tests, and build on every push and pull request.
- Version 0.2.0.
- Prep reminders on recipes and planned meals ("thaw the chicken the night before"): counted back from when the meal
  is eaten, shown on the week and the front page, and sent at their time the ways reminders already go.
- Tags across the app: one list per household that can nest (Kitchen > Appliances), on things, recipes, projects,
  plans, spending, collection titles, pets, upkeep jobs and calendar dates. A page per tag, a tag filter on each
  list, tagging many at once, rename and merge. Tags are in search and in downloads. Recipe tags carry over.
- A budget: income, bills (from Upkeep), savings goals, the month's budget and a year view. A tag shows its total
  spending.
- Reading bank accounts through SimpleFIN, off by default and read-only, on a Life Is you host. Spending comes in
  without duplicates.
- The website: the front page words live in docs/home.md, and a "Become an Android tester" section.
- A display name for each person, separate from the sign-in name.
- Routines: times of day with their steps, cycles that wait until they are done, a history, a chore chart, and
  reminders on the phone.
- A cooking view: big ingredients and steps to check off, and the screen stays on.
- Bringing everything back in from a download: projects, plans, prices, coupons, stores, grocery barcodes, tags
  and the budget.
- A writing and study starter set.
- A published image for Intel and ARM computers, ghcr.io/lconthehub/lifeis, built on each tagged release, and a
  README section for running it yourself.

## [0.1.0]

First version.
