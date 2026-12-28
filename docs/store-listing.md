# Google Play listing: working draft

Not published by this file. This is the text and the answers to paste into the Play Console, kept here so they
are written once and looked over before anything goes live. The account holder pastes and submits; nothing here
is sent anywhere by itself.

Last matched to the app: 2026-12-26, main at `3c9f3e7` (store name and One fair price checked against the code and the
live Play page; the privacy lines and Data safety were checked against main at `e04ee8d` the same day; the AI line and Run your own were checked 2026-12-14, the rest 2026-12-04). The code on main is
1.0.12 (versionCode 13). Google Play has 1.0.9.

**This text is for the next Android update, not for 1.0.9.** From 1.0.10 the app keeps 25 recipes free and puts store
prices in the unlock. The description on Play today was written for 1.0.9 and says recipes and prices are free for
good, so it changes in Play Console on the day the update goes out, and not before.

## Where things stand

- Live on Google Play for everyone since 2026-12-22, as 1.0.9. App ID `living.lifeis.app`, final.
- The description on Play (read 2026-12-26) is an older, shorter one. Its price lines: "Recipes, the week, groceries,
  pantry, prices and backups are free, for good", "Everything else is free to try for 14 days", "One payment through
  Google Play unlocks the rest". It also names weather as a look-up, which the phone app does not have.
- Website: https://lifeis.living  Privacy policy: https://lifeis.living/privacy  Contact: `hello@lifeis.living`
- Price: free to install, one in-app purchase, "Unlock Life Is", $14.99 once.

## Still to decide

- **The store name.** Settled (owner, Dec 15, 2026): **Life Is: Meals, Home & Family**, the name on Play now (seen
  2026-12-26). On the App Store it is "Life Is: Home & Family", with the subtitle "Meals, pantry & upkeep".
- **Weather and the paid app.** Settled: weather is left out of the phone app keeping its own data, because
  Open-Meteo's free service is for non-commercial use. It stays in a Life Is the person hosts.
- **The Kid sign-in against "18 and over".** A hosted Life Is can have kid sign-ins; the phone app keeping its
  own data has none. The target audience answer below is 18 and over.
- **Data safety, one judgment call** (see that section): whether the outside look-ups a person switches on
  count as "collected". The draft answers "No", with the reasons written out.
- **Data safety and Google's own code** (found 2026-12-23, written up 2026-12-26; see "Google's own code in the
  app" in that section). The form on Play says "No data collected". Google's ML Kit code in the app sends Google
  an identifier and diagnostics, and Google's rules count what a library sends. The account holder decides
  whether to change the form; nothing in Play Console was changed by this draft.

## Title (30 characters at most)

    Life Is: Meals, Home & Family

(29 characters)

## Short description (80 characters at most)

    Recipes, groceries, belongings, projects and budgets. Private, on your device.

(78 characters)

## Full description (4,000 characters at most)

    Life Is keeps your household in one place, and keeps it yours.

    Most home apps do one thing, charge by the month, and hold your information on their servers. Life Is links what you own to when and how you use it, costs one payment, and stores everything on your own phone.

    WHAT IT DOES

    • Recipes, kept exactly as you wrote them. Import one from a website, from a photo of a card or a cookbook page, or by pasting the text. Nothing is shortened or rewritten.
    • The week's meals, a grocery list built from them, and your pantry.
    • Cooking mode: big steps, timers, and a screen that stays on.
    • Everything you own, in kinds you define yourself: cast iron with its maker and care notes, fabric by the yard, tools, books, films. Say where each thing lives, by room, shelf and bin.
    • Upkeep: the furnace filter, the car's oil, a renewal. Life Is reminds you when each is due.
    • Routines and chore charts for mornings, evenings, kids and pets.
    • A house manual: who to call, where the shutoff is, how the thermostat works.
    • Projects: what each one uses, the time you spend on it, and what it costs against what you planned.
    • Plans that become memories: a vacation, a holiday dinner or a single afternoon, with its food, guests, things and photos. Holidays and trips come back each year, started from last year's.
    • Spending: an amount for each kind of spending each month, and what is left.
    • A calendar that pulls the meals, plans and projects together.

    YOURS, AND ONLY YOURS

    • Open it and start. No advertising. Life Is has no tracking or analytics of its own.
    • Everything is stored on your phone, encrypted with a key that never leaves it.
    • Backups are files you make and keep wherever you like, locked with a passphrase only you know.
    • Life Is has no servers of its own. Nobody else can read what you keep.
    • A few look-ups are there if you want them, such as a barcode. Each one is off until you turn it on, and the screen says exactly what is sent and to whom.
    • The app includes Google's own code for the purchase, as apps sold on Google Play do, and for the phone's built-in AI. That code tells Google how it is running. Your records are not part of what it sends. The privacy policy says what is.

    BRING YOUR OWN AI (BYOAI)

    • Use a local AI or a cloud model of your choice. No AI costs built into the price, and no ads, ever.
    • AI is optional. Life Is works fully without it, and it is off until you set it up.
    • Already use an AI app? Share a request with it, paste the answer back, and check each line before it's added.

    ONE FAIR PRICE

    • Free for good: your first 25 recipes, the week, groceries, the pantry, the allergy check and backups.
    • Free to try for 14 days: cooking mode, printing, scanning, recipes from a photo, store prices, plan 2 weeks, belongings, upkeep, projects, plans, the calendar, money and the other parts in Life Is today. The 14 days start when you first add something in one of them.
    • Unlock Life Is is one payment of $14.99, through Google Play. It keeps those parts and adds more recipes and color themes. No subscription, no automatic charge, and no limit on how much you keep.
    • If you don't unlock, nothing you entered is hidden or deleted. You can still read it, finish what is already there and back it up.
    • No ads, ever. The one payment is what supports Life Is.

    RUN YOUR OWN

    Life Is is also free software you can run on your own computer for the whole household. A Life Is you run is free. The app can connect to it, at no charge, so everyone at home shares what they choose to share.

    A Life Is you run can also give kids and helpers their own limited sign-ins, show a family screen on a shared tablet or computer, and work with Home Assistant.

Checked against the app on 2026-12-04:
- Nothing in it names Medicines, Caring for, Checkups, Check-in or Measures. Those are held back in the Android
  app (`frontend/src/storeHold.js`), so the listing must not promise them.
- "We" is gone (the voice rules). "Open it and start" stands in for any talk of accounts.
- Checked 2026-12-14: the assistant can use a model built into the phone, one at home, or a cloud model with its own
  key (`frontend/src/components/Assistant.jsx`), and it is off until set up. Ads are named only to say there are none.
- Checked 2026-12-14: kid and helper sign-ins, the family screen and Home Assistant are only on a Life Is someone
  hosts, which is why they sit under Run your own.
- Cooking mode is in the app (`frontend/src/components/CookingView.jsx`), so the line names it.
- Checked 2026-12-26, One fair price, line by line:
  - Free for good: `core/src/access.ts` (recipes, the week, groceries, the pantry, the allergy check and backups) and `FREE_RECIPES = 25` in
    `core/src/recipeLimit.ts`. The same list is in the app, in `frontend/src/components/UnlockWords.jsx`.
  - Free to try: `PAID_PARTS` and `PAID_KITCHEN` in `access.ts` (store prices are under `/api/shopping`, which is covered),
    and the features gated in the pages (`PaidGate.jsx`: printing, cooking mode). `TRIAL_DAYS = 14`. On Android the days
    start with the first thing written in a covered part.
  - More recipes and color themes come only with the unlock. The trial does not lift the 25 recipes
    (`recipeLimit.ts`) or keep a theme (`frontend/src/components/ThemePicker.jsx`). So "more recipes" is not in the
    free-to-try line.
  - The unlock covers what is in Life Is today. Never "everything" or "everything else" (owner, Dec 22, 2026;
    `UnlockWords.jsx`).
  - `PRICE = '$14.99'`, once, with no charge by itself (`access.ts`, `UnlockWords.jsx`).
  - After the trial nothing is hidden: reading, finishing what is there (`FINISHING` in `access.ts`) and backups still work.
  - No Windows offer in the text (owner, Dec 22, 2026). No held-back health part is named.

## Category and tags

- Category: **House & Home** (second choice: Productivity)
- Not a game. Contains no ads.

## Data safety form

Google's words (read 2026-12-01, help page 10787469): "collect" means sending data from the app off the device,
whoever receives it. Sharing does not count when it follows a specific action the person starts. A payment
service's own data does not count if the app never reads it. A wrong form can bring blocked updates or removal.

### The answers to give

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | **No** |
| Is all of the user data collected by your app encrypted in transit? | Not asked when the first answer is No. If asked: Yes. |
| Do you provide a way for users to request that their data is deleted? | Not asked when the first answer is No. If asked: nothing is collected; everything is on the person's phone and is removed with the app. |

### Why "No" is honest, and where it is a judgment call

The developer receives nothing from the app. Life Is has no analytics, no crash reporting, no ad code and no server
of its own. The database is on the phone, encrypted, with a key the phone's keystore holds. Google's own code in
the app is a separate matter: see "Google's own code in the app" below, which may change the first answer.

What can leave the phone, and only after the person turns that one thing on, having read what is sent:

| What the person turns on | What is sent | To whom |
| --- | --- | --- |
| Scan a book | The number under the barcode | Open Library |
| Scan a grocery | The number under the barcode | Open Food Facts |
| Scan a film, album or game (a Life Is the person hosts only) | The number under the barcode | MusicBrainz, then UPCitemdb |
| Look for a thing's owner's manual (a Life Is the person hosts only) | The words in the search box, which start as its make and model | The Internet Archive (archive.org) |
| Import a recipe from a web address | A request for that one page | The site the person named |
| Weather (a Life Is the person hosts only) | The town typed, then that place rounded to about half a mile | Open-Meteo |
| Car recalls | Make, model and year of each car recorded | NHTSA (api.nhtsa.gov) |
| A calendar link to follow | A request for that link | The address the person gave |
| ntfy reminders | Each morning's reminder (only a count unless the person chooses more) | The ntfy server the person chose |
| Read a bank through SimpleFIN | The person's own token and a request | The SimpleFIN server the token names |
| The assistant, with the person's own model address | The question and the parts the person checks | The address the person gave |
| Share a request with their own AI app | Only the request the person saw and shared: open days, and pantry or recipe names if checked. Life Is itself sends nothing | The app the person picks |
| A hosted Life Is | Everything, since that is where it is kept | The person's own server |
| Unlock Life Is | Nothing from Life Is; Google Play runs the purchase | Google Play |

None of these goes to the developer, none carries a name, an account or an advertising ID, and each starts with
the person's own choice on a screen that says what is sent and to whom. Film, music and game look-ups (TMDB,
MusicBrainz and UPCitemdb), owner's manual look-ups (the Internet Archive) and weather are not offered in the phone app keeping its own data.

The judgment call (only for a Life Is the person hosts; the phone app keeping its own data has no weather): the weather forecast is fetched again each time Home opens, without a tap each time. Google's
"specific user-initiated action" is narrower than "the person turned it on once". Two honest ways to answer:

1. **"No" (the draft).** The place is one the person typed, rounded, sent to a service they chose to switch on, and
   never to the developer. Other self-hosted apps on Play answer the same way (Nextcloud, Jellyfin, AntennaPod said
   "No data collected" on 2026-12-01).
2. **Declare it.** Location > Approximate location: shared (not collected), optional, purpose "App functionality".
   Everything else stays undeclared. This is the cautious answer if Google ever asks.

Weather is left out of the phone app keeping its own data, so for the app on its own the question goes away.

### Google's own code in the app (added 2026-12-26)

What is in the Android app, from `frontend/android/app/build.gradle` and the build file of `@capgo/capacitor-llm` 8.2.4:

| Google's code | Why it is there | What Google says it sends |
| --- | --- | --- |
| Play Billing 8.3.0 | The unlock (`LifeIsBilling.java`) | The purchase itself goes through Google Play. Since version 6 the library also logs "API usage (such as success and failure) and service connection issues" (Play Billing release notes). Google gives no Data safety guidance for it (Play SDK Index, read 2026-12-26) |
| ML Kit GenAI Prompt 1.0.0-beta2 | Gemini Nano for the assistant (`frontend/src/device/phoneModel.js`) | Device information, package name and app version, a "user, device or other" identifier, performance metrics, API settings, input and output size, event type and error codes, for "diagnostics and usage analytics". Input and output stay on the device (ML Kit's Android data disclosure page and terms, read 2026-12-26) |
| Play review 2.0.2 | The store's rating box (`LifeIsReview.java`) | Not looked up |
| MediaPipe tasks-genai 0.10.24, LiteRT-LM 0.10.0 | Come with the AI plugin; Life Is never starts them | Not looked up |

Seen once, on 2026-12-23: in GitHub's pretend phone the app sent a request to Google's logging address
(`firebaselogging.googleapis.com`) soon after opening, with nothing turned on.

What Google's Data safety help says (page 10787469, read 2026-12-26): what a library in the app sends off the device
must be declared, whoever receives it. What Google Play's billing collects for a payment need not be, if the app
never reads it.

So the likely honest answers, for the account holder to weigh:

- "Does your app collect or share any of the required user data types?" **Yes.**
- **Device or other IDs:** collected, not shared, not optional, for Analytics.
- **App info and performance > Diagnostics:** collected, not shared, not optional, for Analytics.
- Encrypted in transit: Yes (ML Kit's page says HTTPS). Deletion: the developer holds nothing to delete.

The other way to settle it is to take ML Kit out of the Android app (the assistant would lose the phone's built-in
model there), and then check again what Play Billing alone sends.

## Health apps declaration

- Answer: **Activity and Fitness** (workouts are kept as routines). From 1.0.12 a recipe shows calories and more, so
  **Nutrition and Weight Management** most likely needs a check too. It is in the same Health and fitness group on
  Google's form (help page 14738291, read 2026-12-26), not under Medical. Not checked in Play Console.
- Nothing under Medical. On a personal account a Medical item gets the release turned down (release 1.0 (1) was,
  on 2026-12-01). Medicines, Caring for, Checkups, Check-in and Measures are held back in the Android app.

## Financial features declaration

- Answer: **My app doesn't provide any financial features.** Budgeting and reading your own bank file are not on
  Google's list (loans, banking, payments, trading, insurance, advice).

## Ads

- No ads.

## Content rating questionnaire

No violence, sexual content, profanity, gambling, drugs or user-to-user communication. No location shared
with others. Expected rating: Everyone.

## Target audience

Adults (18 and over). Not designed for children.

## Pictures

Made 2026-12-03 with the stripe look, from the app's own browser demo. They are in `private/store/stripe-2026-12-03/`
on the PC (not in the repository) and wait for the account holder's OK before upload.

- [x] App icon, 512 x 512 (`icon-512.png`)
- [x] Feature graphic, 1024 x 500 (`feature-graphic-sample-1024x500.png`, a stand-in made from the icon and the app's fonts)
- [x] Phone screenshots, 1080 x 1920, six: Home, Recipes, The week, Groceries, Things, Money
- [ ] Upload them in Play Console (Grow users > Store presence > Main store listing)
- [ ] After cooking mode ships: one more screenshot of Start cooking, from its walk-through pictures

Google's limits (help page 9866151): icon 32-bit PNG, 1024 KB at most; feature graphic JPEG or 24-bit PNG;
2 to 8 phone screenshots, 9:16 or 16:9, each side 320 to 3,840 px.

## After the 14 days: "Apply for production"

Google's form has three parts (help page 14151465, read 2026-12-04). The drafts below are true of the app. The
parts in [brackets] are facts only the account holder has; fill them in on the day. Do not send a bracket.

### Part 1: About your closed test

**How easy was it to recruit testers?** Pick the honest one on the day: [Very easy / Easy / Neither / Difficult /
Very difficult].

**Tester engagement. Did testers use all the features? Did their use match what you expect in production?**

    [Number] testers were opted in for the full 14 days. They were asked to set Life Is up for their own home and use it as they normally would: add recipes, plan a week of meals, build a grocery list, add a few belongings and try a routine or an upkeep reminder. Most use was in the kitchen (recipes, the week, groceries and the pantry), which is also what we expect from people after launch, since that part is free. [Say which other parts testers tried, and any part nobody opened.] [Only if testers were asked to try the unlock: say so, since that made the purchase screen busier than it will be for the public.]

**Summarize the feedback you received and how you collected it.**

    Testers left written comments all through the test, [number] in all. [Say where they left them.] They liked the quick notes, the week's meals, the clear privacy message and starting without an account. They reported a blank screen at first start, dates in the phone's language instead of the app's, a bottom bar that covered content while typing, an empty grocery list with no reason given, and a week that did not start on today. Some asked for other colors or languages.

### Part 2: About your app

**Who is the intended audience? Be as specific as possible.**

    Adults who run a household and want one private place for it: people who cook from their own recipes and plan meals for the week, people who keep track of what they own and where it is, and people who are tired of paying monthly for several single-purpose apps. It suits people who forget things easily and want reminders that are calm and practical. It also suits people who host their own software at home, since the app can connect to a Life Is they run themselves.

**How does your app provide value to users?**

    Life Is puts recipes, the week's meals, groceries, the pantry, belongings, upkeep, routines, projects, plans and a simple budget in one app, and links them: a planned meal becomes a grocery list, a project knows which tools and materials it uses, an upkeep job knows which thing it belongs to. Everything is stored encrypted on the person's own phone. There are no ads and no subscription, and Life Is has no tracking or analytics of its own. The kitchen and backups are free for good, and the rest is one payment. When a trial ends, nothing the person entered is hidden or deleted.

**Estimated installs in the first year:** [pick a range; a small, honest one is fine, such as 1,000 to 10,000].

### Part 3: About your production readiness

**What changes did you make based on what you learned from your closed test?**

    From testers: an "Opening" line replaced the blank screen at first start, dates follow the language chosen in the app, the bottom bar moves out of the way while typing, the grocery list says why it is empty, the whole app is in Spanish, the week starts with today, the first screen gives the trial and the one-time price before anyone starts, and people can pick a color theme. From our own checks: a cooking timer cut off by the idle sign-out, a camera reader that could get stuck on a receipt, and three faults in backups.

**How did you decide that your app is ready for production?**

    Every release is checked by automated tests of the app's logic and by scripted walk-throughs in a real browser at phone size, more than 3,000 checks in all, covering every page, backups and restore, the trial and the purchase. The release build was installed and used on a physical Android phone. No crash or data loss was reported during the 14 days [confirm on the day]. The store listing, the privacy policy and the data safety form were checked against what the app really does.

Notes for the day:
- "We" is fine in Google's private form; the voice rules are for the app and the store page.
- The update lines above are true only once those fixes are in the build testers have. The week starting today, the
  trial and price on the first screen, and the color themes are in 1.0.12 (13) and later. Take out any that did not ship.
- Google says a common reason for "keep testing" is fewer than 12 testers or little use. Check the count first.

## Before applying for the full store

- [ ] 12 testers opted in for 14 days in a row (count last checked 2026-12-01)
- [ ] Store pictures uploaded
- [ ] Data safety answer chosen (the judgment call above) and saved
- [ ] The Open-Meteo question settled
- [ ] The purchase tried with a license tester account, and "Restore my purchase" tried after a reinstall
- [x] Publisher name in the privacy policy ("Published by Life Is")
- [x] A link to the privacy policy inside the app (Settings)
- [x] App icon and splash screen are the real ones
- [x] Camera permission in the Android app
- [x] Privacy policy lists every outside connection
