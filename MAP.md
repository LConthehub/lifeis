# MAP: find your way around Life Is

This is the front door to the code. Read it first. It is written so the owner, a local AI model, or a developer you
hire can find their way without help.

For more detail, two other files go with this one:

- [docs/map.md](docs/map.md): every part of the app (groceries, money, pets...) with its exact page, server and logic
  files, its tests, and a long "if X breaks" table.
- [docs/handbook.md](docs/handbook.md): keeping a running Life Is healthy. Start, stop, back up, restore, update.
- [CLAUDE.md](CLAUDE.md): the rules for anyone changing the code, person or AI. Despite the name, it applies to every
  helper, not only Claude.

Paths below are from the top folder of the repo. Last checked against the code on Dec 14, 2026 (main at `ea3277e`, plus the AI tools branch). Search reader added Dec 16, 2026. Shopping for a real trip (meals for each line, left over lines, one store, the checkout and receipt checks, off budget, the pay period plan) added Dec 19, 2026; detail in docs/map.md under Groceries. Quick buttons and the find box added Dec 23, 2026.

## What Life Is is

A private home organizer: meals, groceries, pantry, belongings, upkeep, money, plans and more. It runs on your own
computer (in Docker) or on an Android phone with no server at all, and the records are encrypted.

## The folders

| Folder | What it does | Written in |
|---|---|---|
| `core/` | All the logic. What a recipe is, how the grocery list is made, when a chore is due, the database layout. About 100 files, one per subject. | TypeScript |
| `server/` | The program that runs in Docker. Answers the pages' requests, signs people in, opens the encrypted database. Almost no logic of its own; it passes work to `core/`. No web framework. | TypeScript, run straight by Node 24 |
| `frontend/src/pages/` | One file per screen people see (Home, Groceries, Money...). | React (JSX) |
| `frontend/src/components/` | Pieces that several screens share (pickers, the camera scanner, cooking timers). | React (JSX) |
| `frontend/src/device/` | What lets the phone app work with no server. It answers the pages' requests inside the phone. | JavaScript |
| `frontend/src/print/` | Printable sheets (recipes, house manual). | React (JSX) |
| `frontend/src/lang.js` | The language the app's words are in (chosen in Settings, Look), and with it how dates are written. It follows the app, not the phone. | JavaScript |
| `frontend/src/lang/` | The translated words, one file for each language (Spanish, Russian, Turkish). The English words are the keys; anything missing shows in English. Spanish is also split by part of the app in `lang/es/`, with the word list every Spanish file keeps to at the top of `lang/es/shared.js`. `lang/README.md` says how to put a page into another language. | JavaScript |
| `frontend/src/saidLines.js`, `frontend/src/saidThings.js` | Say the sentences and short words the core writes (dates due, holiday steps, label checks, kinds of things) in the chosen language where a page shows them. What a person typed is never changed. | JavaScript |
| `scripts/said-check.mjs` | Checks that the errors and other sentences the core and server write have Spanish. Reads files only. | JavaScript |
| `e2e/spanish-shots.mjs` | Opens 71 pages in Spanish at phone size on a throwaway demo, takes pictures, and lists words that still look English. | JavaScript (Playwright) |
| `scripts/lang-check.mjs` | Checks the Spanish against the pages: sentences with no Spanish, one sentence said two ways, and dropped {holes}. Reads files only. | JavaScript |
| `scripts/lang-export.mjs`, `scripts/lang-english.mjs` | Write the Spanish beside its English, or the pages' English alone, as one text file for a person or another translator to check. They read files only. | JavaScript |
| `frontend/src/keyboard.js` | Notices the on-screen keyboard, so the bottom bar gets out of its way. | JavaScript |
| `frontend/android/` | The Android app shell. Mostly made by Capacitor; small hand-written files for Google Play billing (`LifeIsBilling.java`), printing (`LifeIsPrint.java`), the mic in search (`LifeIsListen.java`), the store's rating box (`LifeIsReview.java`) and cooking on the Lock Screen (`LifeIsCooking.java`, `CookCard.java`; page side in `frontend/src/device/cookCard.js`). Google's billing and built-in AI code in it reports to Google by itself; `frontend/src/device/googleCode.js` and `docs/privacy.md` say so, and must stay true when a package changes. | Java, Gradle |
| `frontend/ios/` | The iPhone app shell, same idea as the Android one. Mostly made by Capacitor; small hand-written Swift files in `App/App/` for App Store buying, printing, the store's rating box (`LifeIsReview.swift`), talking to the watch (`LifeIsWatch.swift`) and voice in cooking mode and search (`LifeIsListen.swift`), and one that loads them. Each part (`App`, `Watch`, `Messages`, `WatchFace`, `CookingNow`) has a `PrivacyInfo.xcprivacy`, the privacy file Apple asks for: keep them true when the Swift code or a plugin changes. `App/Watch/` is the Apple Watch app (Home with what is open and four boxes, shopping, cooking, timers, finding things, today, projects; five Swift files), built into the iPhone app. Its page-side code is `frontend/src/device/watchCook.js` and `watchHome.js`. `App/WatchFace/` is the one Life Is watch face piece, which follows what is open (a WidgetKit extension inside the watch app: one Swift file, its own `Info.plist` and entitlements; it reads small copies the watch app keeps in an App Group, titles only if the person allowed names). `App/CookingNow/` is the step and timer on the iPhone's Lock Screen and in the watch's Smart Stack while cooking, started by `App/App/LifeIsCooking.swift`. `App/Shared/CookGlance.swift` decides what those may say, and `App/Shared/Look.swift` holds the theme's colors for them and the watch app. `App/Messages/` is the iMessage app (cards for a list, recipe, event, dinner vote and "Can you grab this?"; three Swift files, its own `Info.plist` and entitlements, an icon set), also built into the iPhone app. `App/App/LifeIsShare.swift` keeps the plain copy of what it may send in an App Group, only while the person turns on "Messages cards" in Settings. Page-side code: `frontend/src/device/shareCards.js` and `frontend/src/components/ShareCards.jsx`. Icons: `frontend/scripts/make-messages-art.py`. Built on GitHub's Macs by `.github/workflows/ios.yml`. See "Building the iPhone app" below and `docs/iphone.md`. | Swift, Xcode |
| The Home Screen widget (in both phone folders) | One widget: today's dinner, what to buy and, in the bigger sizes, tomorrow's dinner. `frontend/src/device/homeWidget.js` makes a small plain copy of those words and the theme's colors, only while the switch in Settings is on. Android: `LifeIsWidget.java` keeps the copy and `HomeWidget.java` draws it, with `res/layout/home_widget_*.xml`. iPhone: `App/App/LifeIsWidget.swift` keeps the copy in the App Group and `App/CookingNow/HomeWidget.swift` and `HomeWidgetView.swift` draw it. | JavaScript, Java, Swift |
| Share a recipe to Life Is (in both phone folders) | The Share button in a browser or another app. Android: the `SEND` lines in `AndroidManifest.xml` and `LifeIsSharedIn.java`. iPhone: `App/ShareExt/` is its own small part that saves the page's address, and `App/App/LifeIsSharedIn.swift` hands it over when Life Is opens; both use `App/Shared/SharedIn.swift`. Page side: `frontend/src/device/sharedIn.js` and `frontend/src/recipeShared.js` open "Import a recipe" with it filled in. Nothing is saved until the person taps Save. | JavaScript, Java, Swift |
| `tv/` | The Life Is TV app for Google TV, Android TV and Fire TV (private build for the owner, not released). A small web server inside the app takes a locked copy of the week and grocery list from a paired phone over the home network and shows it from `assets/tv.html`. `Lock.java` and `Hub.java` are plain Java and are checked against the phone's code by `node tv/tests/cross.mjs`. The phone side is `frontend/src/tvScreen.js` and `tvLock.js`, the Settings part `frontend/src/components/TvScreen.jsx`, the copy `core/src/tvScreen.ts`, its address `server/src/tvScreenRoutes.ts`. | Java, HTML |
| `frontend/public/` | Icons, fonts, the owner's art files. | Image and font files |
| `e2e/` | Walk-throughs: scripts that open a real browser and click through the app like a person. | JavaScript (Playwright) |
| `core/tests/`, `server/tests/` | Automatic checks for the logic and the server. | TypeScript (Vitest) |
| `scripts/release/`, `release.json`, `docs/releases/` | Sending a version out: the programs behind the release jobs on GitHub, the owner's two choices, and the words each store shows. [docs/release.md](docs/release.md) has the whole path, from a test copy to live. | JavaScript, JSON, Markdown |
| `docs/guide/` | The how-to guides people read. One text file per part. | Markdown |
| `docs/site-src/`, `docs/build-site.mjs` | Build the public website, lifeis.living, from the guides. `docs/site-src/meal-prompt.html` is the Meal plan prompt builder page, copied as it is to lifeis.living/meal-prompt. `docs/site-src/things-to-ask.html` is the Things to ask page (requests to copy into a connected AI app, each with the boxes it needs), copied the same way to lifeis.living/things-to-ask. `docs/site-src/marble-flush.html` is the Marble Flush game page and its privacy policy, copied to lifeis.living/marble-flush. When the AI app connection changes, `core/tests/thingsToAsk.test.ts` checks that page still tells the truth. | JavaScript, HTML |
| `docs/skills/` | Skills people can add to Claude, one folder each with a `SKILL.md` (plain instructions). `life-is-plan-the-week` plans meals through the AI app connection. The website build makes each one a zip at lifeis.living/skills, and `core/tests/planTheWeekSkill.test.ts` checks its tools and boxes are real. | Markdown |
| `docs/social/`, `e2e/social-graphics.mjs` | Pictures for social posts, the Google Play feature graphic, the Reddit banner and the link-preview card, made from the owner's mushroom, the demo pictures and words. `docs/social/README.md` says where each goes. | PNG, JavaScript (Playwright) |
| `docs/site/` | The finished website. Made by the script above; do not edit by hand. | HTML |
| `scripts/` | Deploy script, browser demo build, GitHub wiki copy. | Bash, JavaScript |
| `.github/workflows/` | Jobs GitHub runs by itself: tests on every push, the website, the Docker image, and the HACS and hassfest checks for the Home Assistant add-on (`validate.yml`, on every push and daily), the iPhone build check on a Mac (`ios.yml`), and the Android one (`android.yml`: a release build, Google Play's three code numbers, and a look in a pretend phone with `scripts/android-look.sh`). On a push to a `release-` branch, the browser walk-throughs run too, split over ten computers (`walkthroughs.yml`), and started by hand with "extra" checked, an eleventh runs the ones that use the internet and every screen size; the browser demo's pictures are kept with each run for 7 days. A push that changes the message cards also draws them in every theme (`card-pictures.yml`). One runs only when asked: sending the iPhone app to TestFlight (`testflight.yml`). | YAML |
| `.github/workflows/iphone-look.yml`, `scripts/iphone-look.sh`, `frontend/ios/App/Look/` | A check in a pretend iPhone: draws the widget at every size, then shares a made-up recipe from Safari and puts the widget on the Home Screen. Pictures are kept with the run for 7 days. `Look` is for this check only and is never in the app. The Android one is `scripts/android-look.sh`. | YAML, shell, Swift |
| `Dockerfile`, `docker-compose*.yml` | How Life Is is packed and run in Docker. | Docker files |
| `listings/` | Ready-made files for people who run Life Is from the public image: a plain compose example, an Unraid template, a CasaOS file and an Umbrel community app store. Nothing here publishes anything; `listings/README.md` has the launch-day steps. | YAML, XML |
| `core/src/access.ts`, `frontend/src/components/TrialEndedDialog.jsx`, `AccessNote.jsx`, `frontend/src/trialParts.js` | The one 14-day trial for Life Is, what the unlock covers, what stays free after the trial (finishing: Done, Paid, back on the shelf), and the one dialog shown when something is refused |
| `frontend/src/trialStart.js`, `frontend/src/components/TrialStartDialog.jsx`, `TrialWords.jsx` | On the iPhone and iPad only: the step where a person starts the free trial, before the first change it covers (Apple's rule; see `docs/iphone.md`) |
| `core/src/recipeLimit.ts`, `frontend/src/components/PaidGate.jsx` | The phone app's 25 free recipes (the limit is asked at the one place every new recipe goes through; only the unlock lifts it, not the trial), and the pages' side of it: the free-recipes line, the note at 25, and the one small note for features that are part of the unlock once the trial has ended. Only in the app keeping data on the phone. Detail in `docs/map.md`. | TypeScript, JavaScript |
| `core/src/nutrition.ts`, `core/src/foodTable.json`, `core/src/nutritionNames.ts`, `core/src/nutritionLabel.ts`, `scripts/food-table.mjs` | Nutrition from ingredients: a recipe's calories, protein and the rest, worked out from its lines with the USDA food table that ships inside Life Is (public domain, about 1.5 MB, nothing looked up online), plus numbers typed from a food's label and recipes used inside other recipes; a pantry food can be weighed too. `nutritionNames.ts` is the checked list of everyday names; `nutritionLabel.ts` reads a Nutrition Facts label's words; `food-table.mjs` rebuilds the table from the USDA download. Part of the unlock. Detail in `docs/map.md`. | TypeScript, JSON |
| `core/src/dayCounters.ts`, `frontend/src/pages/DayCounts.jsx` | Day counts: how long since a day, or until one, with a small card on Home. Kept in the `day_counters` table. Detail in `docs/map.md`. | TypeScript, React (JSX) |
| `core/src/meters.ts`, `server/src/meterRoutes.ts`, `frontend/src/pages/Meters.jsx`, `frontend/src/components/MeterChart.jsx` | Meters, on House Manual: power, water and gas readings, use per day, and the rule for when use has jumped. Detail in `docs/map.md`, House manual. | TypeScript, React (JSX) |
| `core/src/webhooks.ts` | Webhooks: Life Is pings a web address you choose when something changes, and with reminders (`chores.due`, `chores.late`, `pantry.low`) sent once each from the 5 minute timer. Detail in `docs/map.md`. | TypeScript |
| `custom_components/lifeis/`, `hacs.json`, `home-assistant-tests/` | The Home Assistant add-on (installed through HACS). It reads chores due, the grocery list, low pantry foods, movies checked out, and the calendar's events and reminders with a Life Is API key. `calendar.py` shows the events and reminders as a Home Assistant calendar (read only; events marked Only me are left out), and the sensor Today on the calendar lists today's. `todo.py` shows the grocery list as a to-do list that can add, check off and remove items when the key has Change on groceries. `services.py` adds `lifeis.check_out` and `lifeis.check_in`, which check a movie out and in by title when the key has Change on Media. Its icon for HACS is in `brand/`. The tests run a real Home Assistant core against a fake Life Is. | Python |

Not in this repo: a Windows app. The "Add the Windows version" purchase is paused (Dec 15, 2026): nothing offers it.
`frontend/src/device/pcCode.js` keeps the unlock code for a Windows version, for later.

## How the pieces talk

1. You tap something on a screen (`frontend/src/pages/...`).
2. The screen asks for an address that starts with `/api/` (for example `/api/kitchen/grocery`).
3. A "routes" file in `server/src/` answers that address. `everydayRoutes.ts` holds most of them and hands out to the
   smaller `...Routes.ts` files.
4. A file in `core/src/` does the work and reads or writes the database.
5. The answer goes back to the screen.

On the phone there is no server and no web in between. `frontend/src/device/answer.js` hands the request straight
to the same routes files in step 3. That is why the routes files may not use anything that only works on a server.

One hard rule: screens never pull in code from `core/` directly (only `frontend/src/device/` may). The Docker image
builds the screens from `frontend/` alone, so that kind of shortcut works on your PC and breaks in Docker. A test
checks it.

## Where the data is

| Version | Where | Locked how |
|---|---|---|
| Self-hosted (Docker) | One file, `lifeis.db`, in the data folder (`DATA_DIR`, the Docker volume `lifeis_data`). | Encrypted with SQLCipher. The key is a file (`database.key`) in its own folder (`KEY_DIR`, the volume `lifeis_keys`). Saved passwords for outside services are locked again with `settings.key`. See `server/src/database.ts`, `keys.ts`, `vault.ts`. |
| Android app | A database on the phone. | Encrypted. The key is made on the phone and kept in the phone's keystore. See `frontend/src/device/nativeDatabase.js`. |
| Browser demo | In the visitor's own browser storage. | Not locked. It holds only a made-up household and can't reach anything outside. |

The database layout is `core/src/migrations.ts`: a numbered list of changes (154 as of this map). Each runs once, in
order. Never edit an old one; add a new one at the end. CLAUDE.md has the full rules.

**Never run `docker compose down -v`.** The `-v` deletes both volumes, which means the records and the key.

## How to run and ship each version

### Every version at once (a release)

[docs/release.md](docs/release.md) says how. In short: a tag named `test-<version>` sends the test copies, the job "Ship to the
stores" (`.github/workflows/ship.yml`) sends the builds you tried to Apple and Google, and "Go live"
(`.github/workflows/go-live.yml`) puts them out together with the Docker image once both have approved. Both jobs stop and wait
for the owner's approval on GitHub. `android-test.yml` sends the Android test copy, if the signing key is in GitHub. The
parts below still work one at a time.

### Try it on your own computer (from the code)

```
docker compose up -d --build
```

Then open http://localhost:8020. This builds the image from the code in this folder.

### Work on the code with live reload

```
docker compose -p lifeis-dev -f docker-compose.dev.yml up
```

The server is on http://localhost:8020 and the pages on http://localhost:5180. Stop your everyday Life Is first;
they share a port.

### Check the code (tests)

Run from the top folder. Each line must pass.

```
cd core && npx tsc --noEmit -p . && npx vitest run
cd server && npx tsc --noEmit -p . && npx vitest run
cd frontend && npx vite build
node docs/build-site.mjs && node e2e/site.mjs
node e2e/run.mjs
```

The first three also run on GitHub for every push and pull request (`.github/workflows/test.yml`). The last line is
the browser walk-throughs; give it names to run only some.

### Update the owner's own Life Is (deploy)

```
bash scripts/deploy.sh
```

Run from the branch you want live. It runs every test (`--quick` skips them), builds the new image while the old one keeps running, backs
up the data, starts the new one, puts the old one back if it does not come up healthy, then merges to `main` and
pushes. Backups go to `private/backups/` on the PC. `docs/handbook.md` section 6 covers it step by step.

### The website and the demo

Pushing to `main` does this by itself. GitHub's "Website" job (`.github/workflows/pages.yml`) publishes
`docs/site` to lifeis.living and builds the browser demo at lifeis.living/demo/. If you change a guide, run
`node docs/build-site.mjs` first and commit the result.

The store and social links are words in `docs/home.md` (`## get` and `## follow`). The Google Play button stays hidden
until `android open: yes`; a follow line shows only once it has an https address. lifeis.living/get, the page for
flyers' QR codes, shows the same cards. A `?from=<place>` on /get is passed to the store buttons as a source tag (a small script, `SOURCE_SCRIPT` in
`docs/build-site.mjs`): Google Play gets a referrer; the App Store gets a campaign name once `iphone token:` is in `## get`. The site counts nothing.
`docs/social/README.md` has the steps.

### The public Docker image (for other people's servers)

A release that goes out with the phone apps does this from "Go live" (see "Every version at once" above): it builds
the image for Intel and ARM, publishes it as `ghcr.io/lconthehub/lifeis`, makes the tag and the GitHub release. Pushing a
version tag such as `v0.4.0` by hand still starts the same job, "Release image" (`.github/workflows/release.yml`).
People pulling `latest` get the newest tag's version until another one is out. The number is the `version` in the three
`package.json` files, `VERSION` in `server/src/connectorRoutes.ts`, `version` in `custom_components/lifeis/manifest.json`
and the top heading in `CHANGELOG.md`; `node scripts/release/start.mjs` raises them together.

The Home Assistant store (HACS) offers what the GitHub release holds, so the add-on's number is the release's number.

### The Android app

The Play Store version is a signed app bundle (`.aab`), built on the owner's Windows PC, where the signing key is.
GitHub builds a throwaway copy to check it
(`.github/workflows/android.yml`), never one that can go to Google Play.

**How it is done today (confirmed from the Dec 7, 2026 build of 1.0.5 (6)):** the owner's PC runs a private helper,
`bash private/phone-tools/build-release.sh <commit>`, from the top of the project. The `private/` folder is ignored by
git, so the script is not on GitHub and its insides are not described here. From its output, it builds the chosen
commit in a clean work folder, then checks three things: the app ID in the bundle is only `living.lifeis.app`, the
bundle is signed by the Life Is upload key, and the version numbers. The bundle is then copied to
`private/releases/life-is-<version>-<build>-for-google-play.aab`.

**Doing it by hand** (the standard steps for this Gradle setup; *untested: they have not been run outside the
owner's PC, and the cloud has no Android tools to try them*):

1. Have Java 21 and the Android SDK for Android 16 (API 36). Installing Android Studio gives you both.
2. Raise both `versionCode` and `versionName` in `frontend/android/app/build.gradle`. The new `versionCode` must be
   higher than the last one in Google Play Console. Play refuses a number it has seen before.
3. `cd frontend && npm run android`. This builds the phone version of the pages (into `frontend/dist-device`) and
   copies them into the Android project.
4. `cd android` and run `./gradlew bundleRelease` (on Windows: `gradlew.bat bundleRelease`).
5. The bundle is `frontend/android/app/build/outputs/bundle/release/app-release.aab`. Give it a clear name, such as
   `life-is-1.0.6-7-for-google-play.aab`, and keep it out of git.
6. In Google Play Console: Life Is, Test and release, Closed testing, the track (Alpha), Create new release. Upload
   the file, add a release name and notes, then Next, then Save and publish. The warnings about a missing
   "deobfuscation file" and "debug symbols" are only warnings.

**Version numbers (Jan 1, 2027).** `main` says 1.0.13 (build 17). Both stores have 1.0.12: Google Play as build 15, the
App Store as build 12. Builds 14 and 16 were made for the Android watch test, so 1.0.13 skips to 17. Play refuses a build
number it has seen, so check Play Console for the last number before you build. The iPhone app takes its version from the
same line (see "Building the iPhone app"). Apple takes no more builds of a version once it is in the App Store.

**The signing key** never goes in the repo. The build looks for a file named `keystore.properties`, first next to the
Android project (`frontend/android/keystore.properties`, which git ignores), then in `<home>/lifeis-signing/`. On the
owner's PC that is the `lifeis-signing` folder in the Windows user folder. The file has four lines, named `storeFile`
(the full path to the key file), `storePassword`, `keyAlias` and `keyPassword`. The values are secret and are not
written down here. Keep the key file itself in the same folder, outside the project. If the file is missing, the build
still finishes but the bundle is unsigned, and Play will not take it. **Back up the `lifeis-signing` folder somewhere
safe and private.** Losing it makes updating the Play app very hard.

Some parts are hidden on Android only, because a personal Play account can't publish medicine features:
Medicines, Caring for, Checkups, Check-in and Measures. The list is `frontend/src/storeHold.js`. Empty it to bring
them back.

An Android build is heavy on the owner's PC. Run it on its own.

### Building the iPhone app

No Mac is needed. GitHub builds it on one of its Macs (Apple silicon, Xcode 27).

- **The job:** `.github/workflows/ios.yml`, named "iPhone build check". It runs by hand (Actions, "iPhone build
  check", "Run workflow") and by itself on a push that changes `frontend/ios/`, `frontend/src/device/`, the frontend
  packages or the workflow. It builds the phone pages (`npm run build:app`), copies them in (`npx cap sync ios`),
  then builds for the iPhone Simulator. The watch app inside it is built for the watch simulator in the same run.
- **What it proves:** the app compiles. It signs nothing and needs no Apple account or secret. It does not make an
  app you can put on a real iPhone.
- **Results:** a green check means "BUILD SUCCEEDED". The run's summary page lists the warnings and errors. The
  full log is under the run's Artifacts as `xcodebuild-log` (kept 7 days).
- **Cost:** free while the repository is public, on the `xcode-27` label. Never switch to `xcode-27-xlarge` or
  another larger runner: those are billed even on a public repository.
- **Sending to TestFlight:** `.github/workflows/testflight.yml`, named "iPhone to TestFlight". It never runs by
  itself: push a tag named `testflight-<anything>`, or (once it is on main) use "Run workflow". It builds the real
  app, signs it with the Apple account through four GitHub secrets, and uploads it. The version matches Android's;
  the build number is the run number. Steps and secrets are in `docs/iphone.md`. Keys and certificates never go in
  the repo: `frontend/ios/.gitignore` refuses the usual signing file types.
- Same held-back pages as Android (`frontend/src/storeHold.js`).

## When something breaks, look here first

| What you see | Look at |
|---|---|
| Life Is won't start, or says the database can't be opened | `server/src/database.ts`, `server/src/keys.ts`. Is the keys volume attached? Then `docs/handbook.md` section 3. |
| An update failed and the old version came back | The output of `scripts/deploy.sh` and the newest log in `private/logs/` |
| A release job on GitHub stops, or says something is not ready | The run's own page lists every reason in plain words. The program is `scripts/release/run.mjs`, with `apple.mjs`, `google.mjs` and `github.mjs` beside it; test `scripts/release/release.test.mjs`. Set-up steps are in `docs/release.md`. |
| Can't sign in | `server/src/auth.ts`, `secondStep.ts`, `passkeys.ts`, `frontend/src/pages/Login.jsx` |
| A helper sees too many or too few chores or routines | `core/src/signins.ts` (what is given), `core/src/upkeep.ts` and `core/src/routines.ts` (what is shown). Given in Settings > People, under the helper. |
| "Sign in with" (single sign-on) fails, or the provider says the redirect address is wrong | `server/src/singleSignOn.ts` (TypeScript). Settings › Account & sign-in › Single sign-on shows the redirect address to give the provider. The words for each `?sso=` code are in `frontend/src/ssoWords.js`. |
| A message card (iPhone Messages, or **Send a card** on Android) has the wrong colors, font or words | Colors and corners: `cardColors` in `frontend/scripts/themes.mjs`, then run it (it makes `frontend/src/cardLooks.js` and `frontend/ios/App/Messages/CardLooks.swift`). iPhone: `frontend/ios/App/Messages/CardPicture.swift` (Swift). Android: `frontend/src/cardPicture.js` draws the picture and its words, `frontend/src/components/SendCard.jsx` is the dialog and the share sheet, `frontend/src/sentCard.js` clears the picture afterwards. Look at both without a phone: the "Card pictures" run on GitHub (`.github/workflows/card-pictures.yml`, pictures under Artifacts), or `node e2e/card-shots.mjs` for Android's. Walk-throughs `share-cards` and `send-cards`. |
| A theme (Settings > Look > Theme) looks wrong, or its colors need changing | `frontend/scripts/themes.mjs` (each theme's colors, Azalea Swamp Princess included, held back with `hidden: true`; run it to remake `frontend/src/themes.css`, `themeList.js` and `device/watchColors.js`, the watch and Lock Screen colors, and check reading), `frontend/src/themeTouches.css` (fonts, shapes, hearts, special touches), `frontend/public/theme.js` (puts `data-theme` on the page), `frontend/src/components/ThemePicker.jsx`; check with `node e2e/theme-shots.mjs` |
| The stripe under the top bar, the big headings or the soft boxes look wrong | `frontend/src/look.css` (the look in one place), `frontend/src/components/look.js` (green and plum headings take turns), `cardClass` in `frontend/src/components/ui.jsx` (the box) |
| Home Assistant shows nothing, or "can't reach Life Is" | `custom_components/lifeis/` (Python) and the guide `docs/guide/home-assistant.md`. Run `python -m unittest discover -s home-assistant-tests -v` (needs Python 3.13 and `pip install homeassistant`). |
| The first account can't be made on Unraid, CasaOS or Umbrel | `isLocal` and `parseProxies` in `server/src/app.ts`; the `TRUSTED_PROXY` line in the listing in `listings/`. `server/tests/proxy.test.ts` |
| A jotting isn't asked "Tie this to ...?", is asked about the wrong thing, or a tie is lost | `core/src/ties.ts` (what can be tied, the words it matches by, `jotting_ties` from migration 154), `tie` in `core/src/jottings.ts`, the questions in `frontend/src/components/JotTies.jsx`. `core/tests/ties.test.ts` |
| **Its story** on a thing, recipe, project or pet is missing a line, or shows one it should not | `core/src/story.ts` (read from what is already kept; nothing of its own is stored), `GET /api/story/:kind/:id` in `server/src/rememberRoutes.ts`, the card in `frontend/src/components/Story.jsx`. `core/tests/story.test.ts` |
| **Look back**, the Home card "This time last year", or the year in review is wrong | `core/src/lookBack.ts` (a day, this date in earlier years, a year), routes `look-back...` in `server/src/rememberRoutes.ts`, pages `frontend/src/pages/LookBack.jsx` and `YearRecap.jsx`, the card `frontend/src/components/LookBackCard.jsx`. The year in review's name ("Life in 2026") is in one place: `frontend/src/recapName.js`. `core/tests/lookBack.test.ts` |
| A date that repeats every week, two weeks or month falls on the wrong day, or is missing somewhere | `core/src/repeats.ts` (`occurrences`), `events.repeats` and `repeat_until` (migration 154), and each reader: `core/src/calendar.ts`, `busy.ts`, `feed.ts`, `home.ts`, `search.ts`, `assistant.ts`. `core/tests/repeats.test.ts` |
| **Pass it on** (the book of stories) prints the wrong thing, or holds a jotting or a price nobody asked for | `frontend/src/pages/PassItOn.jsx` (`bookEntries` is what goes in; the picks are kept on the device under `lifeis.book`). It reads the same stories as **Its story** |
| An AI app (Claude) or the in-app assistant can't change or remove an event, meal, recipe, thing, project, list title, jotting or spending | `core/src/connector.ts` (the `TOOLS` list; `edit` and `remove` tools are checked in `refused()`), ticks `ai_connections.may_edit` and `may_remove` (migration 140, off by default, set in Settings > AI > Change). Removes go to the trash and write `ai_removals`; the person in charge sees "AI removals" on Home from `core/src/dontForget.ts`. The in-app chat uses the same tools through `assistantTools`, `chat`/`toolChat` and `doTool` in `core/src/assistant.ts` and `POST /api/assistant/do` in `server/src/assistantRoutes.ts`; a model without tool calling falls back to the plain answer. Tests `core/tests/connectorChanges.test.ts`, `core/tests/assistant.test.ts`, `server/tests/assistantChat.test.ts`. |
| "Dinners from my AI app" or "List what's on a shelf" writes a wrong request, can't read a pasted answer, or adds the wrong thing | The request's words: `frontend/src/askAppText.js`. Reading, adding and Undo: `core/src/askApp.ts` (the labels it knows are at the top). The sheet: `frontend/src/components/AskMyApp.jsx`. `core/tests/askApp.test.ts`, `server/tests/askApp.test.ts`, walk-through `ask-app` |
| An AI app (Claude) can't set up a repair or another project (its steps, what it uses, its costs), says to buy something already owned, or doesn't know how to start | `core/src/connector.ts`: `add_project`, `add_to_project`, `get_project`, `change_project_step`, `change_project_use`, `change_project_cost` and `remove_from_project` in the `TOOLS` list; `partsOf` checks what was sent; `connectorInstructions` is the advice an AI app gets when it connects. The project itself is `core/src/projects.ts`. Linking a thing needs **Things** checked for the connection as well as **Projects**. Paid costs are left alone on purpose. TypeScript. Test `core/tests/connectorProjects.test.ts`. |
| An AI app (Claude) can't make label stickers for things, or a sticker PDF won't print, scan or download | `core/src/connector.ts` (`make_stickers`, says what to print), `server/src/stickerSheet.ts` (draws the PDF; `server/src/stickerStyles.ts` holds each theme's fonts and its touches: rules, scan lines, rivets, rings, pixels; fonts in `server/src/fonts/`: the code at level H with the owner's heart from `stickerHeart.ts`), `server/src/connectorRoutes.ts` (keeps the PDF an hour under `/connector-file/<code>.pdf` and puts the link in the answer), `server/src/stickerRoutes.ts` (the same PDF for the Stickers page and the sticker maker, `frontend/src/pages/StickerMaker.jsx`), `core/src/stickerThemes.ts` (theme colors for stickers, made by `frontend/scripts/themes.mjs`), `frontend/src/qr.js` and `qrHeart.js` (the heart code on the pages). Needs **Things** and **It may add things**. Tests `core/tests/connectorStickers.test.ts`, `server/tests/stickerSheet.test.ts`. |
| An AI app (Claude) can't plan meals, save a recipe or move a pantry item to the trash | `core/src/connector.ts` (the `TOOLS` list: `add_meals`, `add_recipe`, `remove_from_pantry`); the wishlist tools (`get_wishlist`, `add_wish`, `change_wish`, `mark_wish_got`) have their own tick, `ai_connections.may_change_wishlist` (migration 124); the trash tick is `ai_connections.may_trash_pantry` (migration 116). Walk-throughs `connector` and `trash`. |
| The demo household fails to build on some date | `pastTrips` in `server/src/demoYear.ts`; `server/tests/demoTripDates.test.ts` checks every day |
| The family screen (photo frame) shows too much, too little, or signs out | `core/src/familyScreen.ts` (what it shows), `FAMILY_REACHES` in `server/src/kinds.ts` (what it may reach), `server/src/familyScreenRoutes.ts`, `frontend/src/pages/FamilyScreen.jsx`. Pictures: `node e2e/family-screen-shots.mjs`. Details in docs/map.md, "The family screen". |
| A MealBoard paste brings in the wrong recipes or list lines | `core/src/mealBoardPaste.ts` (how pasted text is split into recipes and lists), `frontend/src/components/MealBoardPaste.jsx`. `core/tests/mealBoardPaste.test.ts` |
| A tag on a pantry food is missing or won't save | `KINDS` (`food`) in `core/src/tags.ts`, `listPantry` and `joinInto` in `core/src/kitchen.ts`, the form in `frontend/src/pages/Pantry.jsx`. `core/tests/foodTags.test.ts` |
| A SNAP tag is missing, wrong, or shows when it should not | `core/src/snap.ts` (the rules, the household setting `snap_on`), `ingredients.snap` (migration 128), the tag in `frontend/src/components/SnapTag.jsx`. `core/tests/snap.test.ts`, walk-through `snap-tags` |
| Canning batches (Put up a batch, Batches, the next-morning seal check) are wrong | `core/src/preserving.ts` (the log, in migration 130's `preserve_batches`), its pantry hooks in `core/src/kitchen.ts` (`preservingPart`), the sheet and Batches view in `frontend/src/components/Preserving.jsx`, the seal check on `Pantry.jsx` and `Home.jsx`, `preserving.csv` and `preserving-supplies.csv` in `core/src/exportAll.ts`. Part 2: jar labels (`?batch=` on `frontend/src/pages/ThingStickers.jsx`, opening `frontend/src/pages/BatchPage.jsx`), jars, lids and rings as Things (the `preserve_supplies` table, the "Jars and lids" card in `Preserving.jsx`), "Put some up" and the next-year notes on `frontend/src/pages/Garden.jsx`. `core/tests/preserving.test.ts`, walk-through `preserving` |
| Plan 2 weeks (the Week tab: 1 or 2 weeks) lists the wrong recipes, miscounts gaps, puts fresh-food dinners on the wrong days, or the AI draft fails | `core/src/twoWeeks.ts` (ranking, gap counts, plan length, the `fresh` mark from `core/src/keepTimes.ts`, putting dinners on the Week; no database changes), where dinners go when no day is picked (`place` in `frontend/src/components/TwoWeeks.jsx`), `recipeFoods` in `core/src/kitchen.ts`, `planTwoWeeks` in `core/src/assistant.ts`, `server/src/twoWeekRoutes.ts`, `frontend/src/components/TwoWeeks.jsx`. `core/tests/twoWeeks.test.ts`, `server/tests/twoWeeks.test.ts` |
| Checking out (a stack by scanning, due days, Undo, who had what before) is wrong | `core/src/media.ts` (`scan`, `undoTurn`, `setDue`, `history`, `checkOut`, `checkIn`; `media_copies.due_on` and `media_turns`, migration 141), routes in `server/src/enjoyingRoutes.ts` (kids in `kinds.ts`, keys in `apiReach.ts`), the pages `frontend/src/pages/Checkout.jsx`, the past-due line in `core/src/reminders.ts`. `core/tests/mediaCheckout.test.ts`, walk-through `movie-checkout` |
| The assistant labels an answer wrong (From your records or General idea), or makes something up | `core/src/assistant.ts` (`CHAT_SYSTEM` and `TWO_KINDS` tell the model to mark each part; `labelAnswer` never calls a part records unless a look-up of their records worked), `frontend/src/components/Assistant.jsx`. `core/tests/assistant.test.ts`, walk-through `claude-chat` |
| The assistant warns "Not found in your records" about something that is there, or lets a made-up name through | `core/src/answerCheck.ts` (plain code: names in bold, quotes, lists and capitals are looked for in what was looked up; the Claude chat sends a failed answer back once, in `assistant.ts`). `core/tests/answerCheck.test.ts` |
| The assistant misses something that is there, or gives part of a list as all of it | `core/src/findRecords.ts` (every word of a search has to match; lists come a page at a time with the total). The chat reads the connector's own tools (`core/src/connector.ts`), and `paged` in `core/src/assistant.ts` hands each list over a page at a time with its total. The look-up across all checked parts (`get_everywhere`), the ones that follow from part to part (`get_use_soon`, `get_afford`, `get_day_plan`) and `get_media` are in `core/src/assistant.ts`. `core/tests/findRecords.test.ts` |
| Where a title is kept on the shelves (the Shelves view, shelf order, Add to this shelf) is wrong | `core/src/media.ts` (`shelves`, `shelfMove`, `shelfAdd`; `media_copies.shelf_order`, migration 135), routes `media/shelves...` and `media/copies/:id/shelf-move` in `server/src/enjoyingRoutes.ts`, the page `frontend/src/components/Shelves.jsx` (opened from `Media.jsx`) |
| Reading the spines on a shelf photo (Add a whole shelf on Collection, `AddShelf.jsx`, or Add from a photo on a shelf) misreads, matches the wrong copy or saves in the wrong order | `readSpines`, `READ_SPINES` and `spinesReading` in `core/src/assistant.ts` (the photo alone goes to the person's own model, route `POST /api/assistant/read-spines` in `server/src/assistantRoutes.ts`), `core/src/spines.ts` (matching and the check, matched and new sorting, in core, never sent), `spineMatch` and `spineSave` in `core/src/media.ts`, routes `media/shelves/:id/spines...` in `server/src/enjoyingRoutes.ts` (shut to keys in `apiReach.ts`), the page `frontend/src/components/SpineReader.jsx`. No database changes. `core/tests/spines.test.ts`, `server/tests/spineReading.test.ts`, walk-through `spine-reading` |
| A room map (the grid, a spot's boxes, what a spot holds, search lighting a spot) is wrong | `core/src/roomMap.ts` (the `map_*` columns on `places`, migration 132), routes `things/places/:id/map...` and `things/maps` in `server/src/makingRoutes.ts`, the page `frontend/src/pages/RoomMap.jsx`, the Map button on `Places.jsx`, room map links on `Manual.jsx`, the map link on a search answer (`map` in `core/src/search.ts`). `core/tests/roomMap.test.ts`, walk-through `room-map` |
| **Find the manual** on a thing (its owner's manual, from the Internet Archive) finds nothing, or sends the wrong words | `core/src/thingManual.ts` (the make and model, and the one kept in `item_manuals`, migration 153), `findManuals` in `core/src/lookups.ts` (what is sent; off until turned on), `frontend/src/components/ThingManual.jsx`. `core/tests/thingManual.test.ts`, walk-through `manual-lookup`. Held back in the phone app keeping its own data (`noManuals`, set in `frontend/src/device/answer.js`). Not the House Manual (`core/src/manual.ts`) |
| An allergy flag, swap or label check is missing or wrong | `core/src/allergens.ts` (built-in words, swaps, matching), tables `allergen_watch`, `allergen_words`, `allergen_swaps` and `ingredients.allergen_*` (migration 133), addresses in `server/src/allergyRoutes.ts` (`/api/kitchen/allergies`), screens in `frontend/src/components/Allergies.jsx`. `core/tests/allergens.test.ts`, walk-through `allergies` |
| Scan a note (a photo of a handwritten shopping or to-do list) misreads, guesses the wrong list, or the AI reading is refused | `core/src/noteScan.ts` (the lines and the groceries-or-to-do rule), `readNotePhoto` in `core/src/assistant.ts` (the person's own model, `/api/assistant/read-note`, locked after the trial like other AI), `server/src/noteScanRoutes.ts` (`/api/kitchen/grocery/note/read`), the screen `frontend/src/components/ScanNote.jsx` (buttons on `Groceries.jsx` and `Jottings.jsx`; the free reader is `readPhoto.js`). To-dos go on Jottings. No database changes. `core/tests/noteScan.test.ts`, `server/tests/noteScan.test.ts`, walk-through `note-scan` |
| Recipes from an epub book (Settings switch, off by default, hosted Life Is only; DRM refused; recipes stay private) | `core/src/bookRecipes.ts` (finding recipes, DRM check), `core/src/bookImport.ts` (the switch in the `settings` table, the "Book: " mark that keeps recipes out of AI apps, the assistant and the recipe download), `server/src/zipRead.ts` (zip reader with size, file count, path and bomb limits), `server/src/bookImportRoutes.ts` (only in the server, never the phone app; add/refuse rules in `kinds.ts` and `apiReach.ts`), `frontend/src/components/RecipeBook.jsx`, the card in `Settings.jsx`. Tests `core/tests/bookRecipes.test.ts`, `server/tests/bookImport.test.ts`, `server/tests/zipRead.test.ts`, walk-through `epub-import` |
| The first grocery trip of a 2 week plan buys too much or too little fresh food | `tripNeeds` and `spoilsFast` in `core/src/kitchen.ts` (`trip=first`: fresh food only for the first 7 days), `trip` in `frontend/src/components/ListLook.jsx`. `core/tests/twoWeeks.test.ts` |
| The quick buttons (Shop, Cook and the open project: in the top bar on Home, one gold button on other pages) are missing, open the wrong thing, or crowd the top bar | `frontend/src/components/QuickButtons.jsx` (both looks), `core/src/quick.ts` (which buttons, and what is open), `frontend/src/quickCook.js` (which meal Cook opens at this hour), and the bar itself in `frontend/src/App.jsx` (`data-bar-line`) |
| A meter's use, its usual, or the line that says use is up is wrong | `core/src/meters.ts` (the rule for a jump is one commented block; `useBetween` is one reading to the next), `core/tests/meters.test.ts`. The Home line is in `core/src/dontForget.ts`. |
| **Cook this meal** on the Week is missing, or opens the wrong dishes | `frontend/src/pages/Week.jsx` (the button on each meal), `frontend/src/weekCook.js` (what it opens), `MealAlone` in `frontend/src/components/CookingDish.jsx` (a meal with no recipe). Test `core/tests/weekCook.test.ts`, walk-through `cooking-mode` |
| The Home Screen widget is empty, old or shows the wrong dinner | `widgetPicture` in `frontend/src/device/homeWidget.js` (what is copied, and when). It catches up only when Life Is is open on that phone. Android: `HomeWidget.java`. iPhone: `frontend/ios/App/CookingNow/HomeWidget.swift`. Walk-through `widget-and-share-phone` |
| Life Is is not in the phone's Share list, or a shared recipe does not come up | Android: the `SEND` lines in `AndroidManifest.xml`, `LifeIsSharedIn.java`. iPhone: `frontend/ios/App/ShareExt/` and the App Group `group.living.lifeis.app` on both parts. Then `frontend/src/device/sharedIn.js`, `frontend/src/recipeShared.js` and the top of `frontend/src/pages/Recipes.jsx`. Test `core/tests/recipeShared.test.ts`, walk-through `widget-and-share-phone` |
| The shopping view or the find box on the list is wrong | `frontend/src/pages/Groceries.jsx` (`shopping`, from `?shop=1`; `find`, from `?find=`), `frontend/src/findOnList.js` (what matches) |
| Groceries, pantry or recipes wrong | `core/src/kitchen.ts` (the big one), `shopping.ts`, `units.ts`, and the page in `frontend/src/pages/` |
| The card after a shopping trip, or its use-by days, wrong | `core/src/trips.ts` (the card), `keepTimes.ts` (suggested days), `frontend/src/components/TripCard.jsx` |
| The phone app won't open, or lost its data | `frontend/src/device/main.jsx`, `nativeDatabase.js`, `core/src/migrations.ts` |
| The mic in search is missing, asks every time, or hears nothing in a phone app | First `frontend/src/device/listenHere.js` (the phone hears by itself; the sound stays on it) with `LifeIsListen.swift` (iPhone) or `LifeIsListen.java` (Android 12 on). Only on an Android phone that can't: `frontend/src/device/phoneVoice.js` (the switch, kept on the phone, and the plugin `@capacitor-community/speech-recognition`) and the Settings row in `frontend/src/components/PhoneVoice.jsx`. The mic itself is in `frontend/src/components/Search.jsx`. Walk-throughs `friendly-search`, `search-settings-voice` |
| A setting can't be found by the search at the top or by **Find a setting**, or the wrong one is on top | `frontend/src/settingsList.js` (each part of Settings and the words that find it, English and Spanish) and `frontend/src/findSetting.js` (which go first, which go below). What a part draws is `DRAWS` in `frontend/src/pages/Settings.jsx`. Test `core/tests/findSetting.test.ts` |
| A search with AND, OR, NOT, + or - or "quotes" finds the wrong things (plain words should match as always) | `core/src/searchQuery.ts`: one reader for every search box (the main search in `core/src/search.ts`, the recipe, collection and things lists, the family screen, the AI-app tools and the assistant). Tests `core/tests/searchQuery.test.ts`, `core/tests/search.test.ts`, `core/tests/connectorSearch.test.ts` |
| A web address in a note isn't a link, or the link takes in too much or too little | `frontend/src/noteLinks.js` finds the addresses (http and https only) and `frontend/src/components/NoteText.jsx` draws them. A place that shows a note uses `<NoteText of={…} />`; not inside a button, link or label, and not for mail or recall notices. Test `core/tests/noteLinks.test.ts`, walk-through `note-links` |
| A part is missing on Android | `frontend/src/storeHold.js` (hidden on purpose) |
| Play refuses the bundle | Is it signed (`keystore.properties` found)? Is the `versionCode` higher than Play's last one? See "The Android app" above. |
| Morning reminders stopped | `core/src/reminders.ts`, `server/src/push.ts`; on the phone, `frontend/src/device/phoneReminders.js` |
| The website or demo didn't update | The "Website" job under the Actions tab on GitHub |
| A store or social link on the website is wrong or missing | `docs/home.md`, under `## get` and `## follow`, then `node docs/build-site.mjs` |
| A page looks broken on a phone | The page in `frontend/src/pages/`, then `node e2e/run.mjs screen-sizes --slow` |
| The "Life Is on Reddit" link is missing or goes to the wrong place | In the app: `REDDIT` and `RedditLink` in `frontend/src/pages/Settings.jsx` (under the Settings menu, adults only; Spanish in `frontend/src/lang/es/settings.js`). On the website: `REDDIT` in `docs/build-site.mjs` (every footer). Both point at r/lifeisliving. |
| Anything else | The full table at the end of [docs/map.md](docs/map.md) |

A good first message to a helper names the part, the symptom, and the files from this map. For example: "Groceries
won't add an item on the phone. Look at `frontend/src/pages/Groceries.jsx`, `core/src/kitchen.ts` and
`frontend/src/device/answer.js`. Read CLAUDE.md and MAP.md first."

## Words you'll see

- **TypeScript**: JavaScript with labels on every value, so mistakes show up before the code runs. Files end in `.ts`.
- **JavaScript**: the language web pages run. Files end in `.js` or `.mjs`.
- **JSX / React**: React builds screens out of small pieces. JSX is JavaScript with page markup mixed in. Files end
  in `.jsx`.
- **Node**: runs JavaScript and TypeScript outside a browser. The server uses Node 24.
- **Vite**: turns the `frontend/` files into finished pages. `npx vite build`.
- **Tailwind**: the short style names in the pages (`p-4`, `text-sm`).
- **SQLite / SQLCipher**: a database kept in one file. SQLCipher is SQLite with encryption.
- **Migration**: one numbered change to the database layout.
- **Docker, image, container, volume**: Docker runs a program in a sealed box. The image is the packed program; a
  container is it running; a volume is a folder Docker keeps that survives updates.
- **Capacitor**: wraps web pages as a phone app and gives them the camera, files and notifications.
- **Gradle**: the tool that builds the Android app.
- **`.aab`**: the file you upload to Google Play.
- **Vitest**: runs the automatic checks in `core/tests` and `server/tests`.
- **Playwright**: drives a real browser for the walk-throughs in `e2e/`.
- **GitHub Actions**: jobs GitHub runs by itself when you push. Their files are in `.github/workflows/`.
- **Route / API**: an address the server answers, like `/api/kitchen/grocery`.
- **Branch, pull request (PR), main**: a branch is a side copy of the code for a change. A pull request asks to fold
  it into `main`. `main` is what is live.
- **Single sign-on, OpenID Connect (OIDC)**: signing in through another program the household already uses (Authentik,
  Authelia, Pocket ID). That program is the **provider**; it sends the person back to Life Is with a one-time code.
- **Tesseract**: reads words off a photo, on the device. **ZXing**: reads barcodes.

## Keeping this map true

Any change that adds, moves, renames or removes a folder or an important file, changes how something is built or
deployed, or changes where data is kept should update this file (and `docs/map.md` for feature-level detail) in the
same pull request. If something here turns out wrong, fix it here first.
