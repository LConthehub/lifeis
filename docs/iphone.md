# Life Is on iPhone

Written on a Windows PC with no Mac. Since Dec 15, 2026 it is built in the cloud on GitHub's Macs (Xcode 27,
Apple silicon) by `.github/workflows/ios.yml`. It has never been opened on a phone or in the Simulator.

## What is in the project

- `frontend/ios/`: the Capacitor 8 iPhone project (Swift Package Manager, iOS 15 and up). Bundle id
  `living.lifeis.app`, name "Life Is", version 1.0.3, build 4, the same as Android.
- `frontend/ios/App/App/LifeIsBilling.swift`: the pay screen, through the App Store (StoreKit 2). Same plugin
  name and same calls as `LifeIsBilling.java`: `buy({ product })` answers `{ purchased }`, `query()` answers
  `{ purchased, windows }`. Same product id: `unlock_life_is`. No server, no outside library. The iPhone has one
  product more, `trial_14_day`: see "The free trial" below.
  `query({ restore: true })` also calls `AppStore.sync()`; "Restore my purchase" sends that.
- `frontend/ios/App/App/LifeIsPrint.swift`: the print screen, like `LifeIsPrint.java`.
- `frontend/ios/App/App/LifeIsReview.swift`: asks Apple for its own rating box. Apple shows it at most 3 times in 365
  days, and never in TestFlight. When to ask is in `frontend/src/device/askReview.js`.
- `frontend/ios/App/App/MainViewController.swift`: registers the plugins (the iPhone's `MainActivity.java`).
- `frontend/ios/App/App/LifeIsWatch.swift`: hands the watch what cooking mode shows and hears back what was done
  there. The pages use it through `frontend/src/device/watchCook.js`.
- `frontend/ios/App/App/LifeIsListen.swift`: voice in cooking mode ("Next step", "Go back") and the mic in search, heard
  on the device only. The pages use it through `frontend/src/device/cookVoice.js` and `frontend/src/device/listenHere.js`.
- `frontend/ios/App/Watch/`: the Apple Watch app, target `WatchApp` in the same Xcode project, bundle id
  `living.lifeis.app.watchkitapp`, watchOS 11 and up. See "The cooking remote" below.
- `frontend/ios/App/CookingNow/`: how cooking looks on the Lock Screen and in the watch's Smart Stack (a Live Activity),
  target `CookingNow` (WidgetKit, iOS 16.2 and up), bundle id `living.lifeis.app.cooking`, embedded in the iPhone app.
  `App/LifeIsCooking.swift` starts and ends it. See "Cooking that stays" below.
- `frontend/ios/App/CookingNow/HomeWidget.swift` and `HomeWidgetView.swift`: the Home Screen widget, in the same target.
- `frontend/ios/App/ShareExt/`: Life Is in the Share list, target `ShareExt` (iOS 15 and up), bundle id
  `living.lifeis.app.share`, embedded in the iPhone app. See "The Home Screen widget and the Share button" below.
- `frontend/ios/App/Shared/CookGlance.swift`: the few words about cooking that may show outside cooking mode. Built into
  the iPhone app, `CookingNow`, the watch app and `WatchFace`.
- `frontend/ios/App/WatchFace/`: the one Life Is watch face piece, target `WatchFace` (WidgetKit), bundle id
  `living.lifeis.app.watchkitapp.face`, embedded in the watch app. See "What's next on the watch face" below.
- `frontend/ios/App/LifeIs.storekit`: two pretend products (the unlock and the $0 trial), for trying the pay screen in the Simulator.
- `.github/workflows/ios.yml`: builds the app for the Simulator on a GitHub Mac (label `xcode-27`), with no
  signing. Runs by hand and on a push that changes the iPhone or phone code. Free while the repo is public.
- `frontend/ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme`: the shared "App" scheme the build uses.
- Small changes to shared files: `frontend/src/device/unlock.js` passes `{ restore: true }` on "Restore my
  purchase" (Android ignores it), and `frontend/src/device/main.jsx` turns on the print plugin for iPhone too.
- `Info.plist` has four usage lines. The camera (barcodes, QR codes, receipts, recipe cards) is used. Contacts
  was added Dec 15 because Apple rejects any upload whose plugins could ask for it (ITMS-90683): the contact
  picker hands over one row without asking. The microphone and speech lines are shown the first time Voice is
  turned on in cooking mode (Dec 18) or the mic in search is tapped (Dec 23), and say the sound stays on the device.
  Each line must stay true.

## What has never been compiled or run

Everything on the iPhone side: the Xcode project file (edited by hand to add the three Swift files), all three
Swift files, `Package.swift` (the paths were fixed by hand), the storyboard change, and the StoreKit file. The
web pages and Android behave as before.

## The cloud build

1. On GitHub, open Actions, pick "iPhone build check", press "Run workflow" (or push a change to the iPhone code).
2. A pass is a green check and "BUILD SUCCEEDED" near the end of the "Build for the iPhone Simulator" step. The
   run's summary page lists warnings and errors. The full log is under the run's Artifacts as `xcodebuild-log`.
3. A pass only means it compiles. Nobody has opened the app yet. First pass: Dec 15, 2026, Xcode 27.1, iOS 27.1
   SDK, no warnings in our own Swift.
4. The Simulator copy is Apple silicon only (`ARCHS=arm64`, and `EXCLUDED_ARCHS` for the Simulator in the
   project): the on-phone AI library (LiteRT-LM, from `@capgo/capacitor-llm`) has no Intel Simulator copy. So an
   Intel Mac, such as a 2017 MacBook Air, cannot run the app in its Simulator. It can still put it on a real iPhone.
5. "The job was not acquired by Runner" means GitHub had no free Mac. Run it again later.
6. Cost: free on a public repository with the `xcode-27` label. `xcode-27-xlarge` and other larger runners are
   billed even then. A private repository would count each Mac minute 10 times.

## The Apple account (active Dec 15, 2026)

Done by the owner on Dec 15: the account (an individual account, so the store shows the owner's legal name as
seller), the App ID `living.lifeis.app` with only In-App Purchase, the app in App Store Connect as "Life Is: Meals
& Home", a team API key named GitHub (Admin), and the four secrets `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`,
`ASC_KEY_P8`.

Still to do in App Store Connect: the two products (`unlock_life_is`, non-consumable, $14.99, and `trial_14_day`,
non-consumable, $0, named "14-day Trial"; see "The free trial" below), the Paid Apps agreement (bank and tax, done by the owner), the store page, then App Store review.

## The free trial (built Dec 21, 2026)

Apple's review guideline 3.1.1 lets an app with no subscription offer a timed trial as a non-consumable purchase at
$0 named "14-day Trial", if the app first says how long it lasts, what stops, and what it costs afterward. So on the
iPhone and iPad the trial starts with a tap. On Android it still starts by itself at the first change.

- The first change in a covered part, or opening cooking mode, shows the step: `TrialStartDialog.jsx`, with the words in
  `TrialWords.jsx`. The change waits in `frontend/src/device/adapter.js` and is made after "Start free trial" or "Unlock
  Life Is". After "Not now" the page gets it back unsaved, with the form as it was. Settings, Unlocking Life Is, has
  the button too, and says the same in fewer words (`UnlockWords.jsx`).
- `accessNow` in `core/src/access.ts` adds `asks_first` here, and `decide` answers `ask` where Android gets `start`.
- The trial's first day is Apple's original purchase date, kept under `trial_started` as on Android. After a reinstall
  the app finds it when it opens, or with "Restore my purchase", so there is no second trial. If the phone already has a
  day (testers, or a backup), the earlier of the two counts.
- `query()` answers the trial as `trial_started`, apart from `purchased`. Holding the trial never unlocks.
- Printing a recipe or the week changes nothing, so it does not open the step.
- In App Store Connect: In-App Purchases, +, Non-Consumable. Product ID `trial_14_day`, reference name and display name
  `14-day Trial`, price $0.00, Family Sharing off. Add a review screenshot of the step, and send it for review with the app
  version and `unlock_life_is`. Until it exists, the button says the App Store does not list it yet, and nothing starts.
- Tests: `server/tests/iphoneTrial.test.ts`, walk-through `trial-iphone` (a pretend App Store in a browser).
  The Swift has not been compiled since this change, and none of it has been tried on a real iPhone.

## Sending a build to TestFlight

`.github/workflows/testflight.yml` builds the real app, signs it and uploads it. It never runs by itself:

- Push a tag named `testflight-<anything>` (for example `testflight-1`) on the commit to send, or
- once the file is on main: Actions, "iPhone to TestFlight", "Run workflow".

A tag named `test-<version>` sends the Android test copy too. Sending the tried build on to App Review is `docs/release.md`.

The version is the Android `versionName`, so both phones match. The build number is the run number. Signing uses
Apple's cloud-managed distribution certificate through the API key, so nothing is stored but the four secrets.
First upload: Dec 15, 2026, tag `testflight-1`, version 1.0.9 (1). Signing with the key alone worked, so the
fallback secrets are not needed. One harmless warning: the on-phone AI library ships without crash symbols, so
crash reports from inside it are harder to read. 5 to 30 minutes after a good run the build shows in TestFlight. The first time, App Store Connect may ask the
encryption question ("Missing Compliance") before testers can install it.

### GitHub secrets

Add these yourself, on GitHub: the repository, Settings, Secrets and variables, Actions, New repository secret.
Never paste them into a chat, an issue or a file in the repo.

| Secret name | What it is | Where it comes from |
|---|---|---|
| `APPLE_TEAM_ID` | Your 10-character team id | developer.apple.com, Membership details |
| `IOS_DIST_CERT_P12` | The Apple Distribution certificate with its private key, exported as a `.p12` file, then base64 text | Made in Certificates, exported from Keychain Access (or made on the cloud Mac by a one-time job) |
| `IOS_DIST_CERT_PASSWORD` | The password you set when exporting the `.p12` | You choose it |
| `IOS_PROFILE` | The App Store provisioning profile for `living.lifeis.app`, as base64 text | developer.apple.com, Profiles |
| `KEYCHAIN_PASSWORD` | Any long random text. The cloud Mac makes a throwaway keychain with it | You make it up |
| `ASC_KEY_ID` | App Store Connect API key id | App Store Connect, Users and Access, Integrations, App Store Connect API |
| `ASC_ISSUER_ID` | The issuer id shown on that same page | Same page |
| `ASC_KEY_P8` | The `.p8` key file's text. Apple lets you download it only once | Same page |

The upload uses only `APPLE_TEAM_ID` and the three `ASC_` secrets, with no Apple ID password. The key needs the
Admin role, so Xcode may use Apple's cloud-managed certificate. The certificate, profile and keychain secrets in
the table are a fallback, needed only if Apple refuses that.

The Simulator needs none of that: pick `LifeIs.storekit` under Product, Scheme, Edit Scheme, Run, Options, StoreKit
Configuration, and the pay screen works with pretend money.

## The cooking remote on the watch, and voice (built Dec 18, 2026, on branch `watch-cook`)

Not yet tried on a real iPhone or watch. The cloud checks that it compiles; a browser walk-through
(`e2e/specs/cooking-watch.mjs`) checks the pages' side with a pretend watch and a pretend microphone.

**The watch.** A small SwiftUI app with one screen. While cooking mode is open on the iPhone, the iPhone hands the
watch the open dishes (each real step, what it uses, the minutes it names), the running timers, and the button
words in the app's language. The watch shows the open step, "Step 3 of 8", a big Next step button, Back, and the
step's timer button. Double Tap (Series 9 and later, watchOS 11) presses Next step. With several dishes open, a tap
on the dish name goes to the next one.

- The watch moves the step by itself and sends the new place to the iPhone, with the time it was made. The newer
  place wins on both sides, the same rule Life Is uses between devices. If the iPhone app is not listening, the
  place waits and is followed when cooking mode is next open.
- Timers belong to the iPhone (or the person's Life Is). The watch asks the iPhone to start one, so the iPhone app
  must be open and in reach. The watch counts running timers down and sets its own notice for each, so the wrist
  is tapped at the end. The iPhone's own notice may also show on the watch when the phone is locked: check for
  two taps on a real watch.
- The watch keeps almost nothing. Leaving cooking mode, or the idle sign-out, clears it. It has no sign-in and talks
  only to its own iPhone (WatchConnectivity). Nothing private is sent: only the steps of the dishes that are open.
  The one thing it writes to disk is the small copy for the watch face (see "What's next on the watch face").
- Apple does not let a cooking app keep the watch screen awake. It wakes on a raised wrist. On the watch, Settings,
  General, Return to Clock can keep Life Is in front for up to an hour.
- The iPad: a watch talks only to its iPhone. With a Life Is you host, cooking mode now reads the places again
  every 4 seconds, so two devices with the same dish open follow each other. So watch, iPhone (app open on the
  dish), your server, iPad works, a few seconds behind. It does nothing for a phone that keeps its own data.

**Voice.** In the iPhone and iPad app only, and only where the device can turn speech into words by itself
(`supportsOnDeviceRecognition`; every request sets `requiresOnDeviceRecognition`). A Voice button in cooking mode
opens a short note first; nothing listens before "Turn on Voice". Then "Next step" and "Go back" move the open dish
(Spanish: "Siguiente paso", "Paso anterior"). The microphone is on only while cooking mode is open with Voice on,
and stops when the app is hidden. The choice is remembered on that device. Nothing heard is kept or sent, so it is
not an outside connection. The watch has no voice of its own: Apple gives watch apps no way to listen for a word.

**Unlock.** Both are part of cooking mode, which the phone app already puts behind the unlock once the trial ends.

**To check on a real iPhone and watch (none of this has been seen working):** the watch app installs with the
iPhone app; steps show and follow both ways; Double Tap presses Next step; a timer started on the watch starts on
the phone and taps the wrist at the end; one tap or two; Voice asks for the microphone and speech once, hears the
commands over kitchen noise, and does not cut off the timer beeps or music; the orange microphone dot goes out on
Leave. The mic in search: it asks once, shows the words as they are said, stops after a short silence, works in airplane
mode, and the orange dot goes out.

**For the next TestFlight upload:** Apple needs the watch app's id (`living.lifeis.app.watchkitapp`). The upload
job signs with the API key and should register it by itself; if it refuses, add the id by hand on
developer.apple.com (Identifiers), with no extra capabilities.

### Groceries, Today and adding a grocery item on the watch (built Dec 18, 2026)

**Off until it is turned on** (Dec 20, 2026): Settings has an Apple Watch switch, kept on that iPhone, that says what is
copied (`WATCH` in `watchCook.js`). It covers the cooking remote too. Turning it off empties the watch.

Not yet tried on a real watch. The pages are one under the other (scroll or turn the Crown). See "Cooking that stays,
getting around, and two more face pieces" below for the order and which one opens first.

- **Groceries.** The list as Life Is shows this person: lines still to buy first, under their aisles, then the ones
  checked off. A tap checks a line or puts it back, and it shows at once. The check is sent with
  `transferUserInfo`, which the system queues and delivers even when the iPhone app is closed; the iPhone page
  applies it (`/api/kitchen/grocery/:id/tick`, like the Groceries page) the next time the app is open. A check for a
  line that is gone is dropped. At most 150 lines go to the watch, long names are cut.
- **Add by speaking.** The text row at the top of Groceries opens the watch's own entry (dictation, scribble). That
  is Apple's dictation, not Life Is listening. The line is queued the same way and added with
  `POST /api/kitchen/grocery`, as if typed.
- **Today.** Names only, such as "Dinner: Slow Tomato Stew", from `/api/kitchen/plan` for today.
- **Out of it** (fourth page, built Dec 18, 2026). Pantry food names only (no amounts), up to 150, foods running
  low first, then A to Z, from `/api/kitchen/pantry?look=1`. A tap queues `{ kind: 'outOf', id, at }`; the iPhone page adds
  the food's name with `POST /api/kitchen/grocery`, the same address as a typed line, and changes nothing in the pantry
  (the Pantry page has no single "we're out" button; the Groceries page's running-low button adds every low food). A food
  already open on the list is not added twice. The row says "On the list" until the iPhone's picture shows it. An id
  that no longer exists is dropped. The picture's new `pantry` key is optional, so older watch builds still decode it.
- **Projects** (fifth page, Dec 18, 2026). The picture's optional `projects` key holds up to 12 of the person's open
  projects that still have a step to do, each `{ id, name, steps: [{ id, text }] }` with up to 3 next steps not done, from
  `/api/projects` and `/api/projects/:id` (no notes, costs, dates or pictures). The page shows each name with only its
  next step as a button; a tap checks it off on the watch at once, plays the click, and queues
  `{ kind: 'projectStep', project, step, at, who }`. The mark is let go by the same rules as grocery checks. On the iPhone
  the page confirms the project and step are in the person's current result and not done, then sends
  `PUT /api/projects/steps/:id` with `{ done: true }`, as ticking a step on the Projects page does. Unknown ids,
  a wrong stamp, an old event or a replay change nothing. With no steps to do the page says "No project steps to do."
- **What is kept.** The watch keeps the last picture the iPhone handed it (in memory, and Apple's own copy of
  the last one), and the small copy for the watch face (see "What's next on the watch face"). Nothing the person cannot already see goes to it: the pictures come from the same addresses the
  pages use, signed in as that person. Queued checks and added lines wait on the iPhone until the app is open.
- **Plumbing.** `frontend/src/device/watchHome.js` (started once from `App.jsx`) sends the picture as the
  `showHome({ home })` plugin call at start, when the app comes to the front, and after each watch change.
  `LifeIsWatch.swift` keeps the last "cook" and "home" texts and always sends both together. Watch side:
  `HomeStore.swift`, `HomeScreens.swift`. Walk-through: `e2e/specs/watch-home.mjs` (pretend watch).
- **To check on a real watch:** the three pages appear; a check shows at once and reaches the list after the iPhone
  app opens; dictation works in the text row; a line added with the iPhone app closed appears after opening it;
  the list is current after a change made on the iPhone.

### Cooking that stays, getting around, and two more face pieces (built Dec 21, 2026, on branch `watch-cooking`)

Compiles in the cloud check; not yet tried on a real iPhone or watch. The page side is checked by `cooking-watch.mjs` and
`watch-home.mjs`.

- **Where the watch opens.** On the open step while a dish is cooking; on Timers while only a timer is running;
  otherwise on Groceries, with Timers and Cooking just above it. Coming back after a while goes to the step again. The
  order is Cooking, Timers, Groceries, Today, Out of it, Projects. A tap on a face piece wins over all of that.
- **Timers stay.** Leaving cooking mode hands the watch the timers still running, so its notices are no longer taken
  back. Signing out or turning Apple Watch off clears them.
- **Lock Screen and Smart Stack.** While a dish is open and "Cooking on the Lock Screen" is on in Settings, the
  iPhone runs a Live Activity: "Step 3 of 8" and the timer. That switch follows Apple Watch until the person sets it, and
  works with no watch (then `show` gets `watch: false` and nothing is sent to one). Apple shows it on a paired watch by
  itself; an app cannot stop that, so the switch says so. The watch look needs iOS 18; the Lock Screen needs 16.2. `WKSupportsLiveActivityLaunchAttributeTypes`
  in `Watch/Info.plist` makes a tap there open the watch app (watchOS 11.1 and up). It can start only with the app in
  front. A step moved on the watch changes it even while the iPhone is locked (`follow` in `LifeIsWatch.swift`). Swiped
  away, it stays away until the next time cooking starts. Apple ends it after 8 hours. With two timers and the iPhone
  asleep, only the first to end turns into "Timer done" there; the second waits at 0:00 until Life Is is opened. The timer's own
  notice still comes for both.
- **Face pieces.** Cooking: the timer that ends next, or the step. Groceries: how many lines are still to buy, counted on
  the watch. They read the App Group keys `glance` and `face`. When the watch app is closed the iPhone wakes the watch
  for a new step with `transferCurrentComplicationUserInfo` (Apple allows about 50 a day; after that it catches up when
  the watch app opens). The grocery count has no such wake, so it can lag until the watch next hears from the iPhone.
- **Names.** All of these can be seen by other people. On the watch face, the dish, the step's words and the timers' names
  show only when the person chose "Say what each thing is" (`names` in the cooking picture, the same rule as `faceWords`).
  The Lock Screen and Smart Stack show them unless the person unchecks "Show the dish and step" (`lockNames`; owner, Dec 21, 2026). The
  watch app itself always shows the full step.
- **Colors** (Dec 22, 2026). Each picture carries `colors`: page, words, small print, button, timers and rows from the dark
  version of the theme picked in Settings (`frontend/src/device/watchColors.js`, made by `scripts/themes.mjs`, which checks
  they can be read). `Shared/Look.swift` reads them; without them it is the classic look. The watch app, the Lock Screen and
  the Smart Stack use them. The Dynamic Island stays black, with only its words and timer colored. The watch face pieces do not
  use them. On the watch's cooking screen a number typed in front of a step is left out, and the open step's own timer shows
  no name, so the step is said once.
- **Signing.** TestFlight needs one new App ID, `living.lifeis.app.cooking`, with no extra capabilities. The upload job
  should register it by itself, as it did for the others.
- **To check on a real iPhone and watch:** a running timer counts down in the Smart Stack; with no watch, the Lock Screen
  step still shows; the Lock Screen step appears and follows from both sides; it shows in the Smart
  Stack; a tap there opens the step; the theme's colors fill the watch pages, the Lock Screen card and the Smart Stack card, with the iPhone light and dark; "Timer done" shows when a timer ends with the phone locked; Leave takes it away;
  each face piece looks right on each kind of face, changes, and opens its page.

### What's next on the watch face (built Dec 18, 2026, on branch `watch-extras`)

Not yet compiled in the cloud or tried on a real watch. A watch face piece (a complication) that shows the next thing
on the person's day. It is its own target, `WatchFace` (a WidgetKit extension for watchOS 11, files in
`frontend/ios/App/WatchFace/`), embedded in the watch app.

- **What it shows.** The next timed event today or tomorrow, then the one after it, or tonight's dinner. Rectangular:
  time and title, then the next one or "Dinner: ...". Inline: "2:30 PM Dentist". Circular: the time on two lines
  ("2:30" over "PM"), or a dash. Corner: the time with the title under the curve. With nothing ahead: "Nothing
  coming up." A thing that has passed drops off at its time without the phone (one timeline entry at each time).
  The time uses the watch's own clock settings.
- **Where it comes from.** `frontend/src/device/watchHome.js` adds `next` to the home picture: up to 8 timed events
  from `GET /api/calendar` for today and tomorrow, soonest first, texts cut to 60. All-day items, yearly dates, plans
  and care visits are left out, and so is any event marked "just me" (read from `GET /api/calendar/events/:id`, the
  same rule `shareCards.js` uses). It also adds `faceWords`.
- **The counts-only rule.** A watch face is seen by other people. Titles show only if the person chose "Say what each
  thing is" for phone reminders (`settings.say.phone` from `GET /api/reminders`, the same rule `phoneReminders.js`
  uses). Otherwise, and when that setting cannot be read, `faceWords` is "counts": the face shows only a time and a
  count ("2:30 PM, 3 more ahead"), and the `next` items are sent with no text at all, so no title leaves the iPhone
  for the watch. The watch app also drops titles itself when `faceWords` is not "names". Dinner shows only with names.
- **What is kept on the watch.** This is the first thing the watch keeps on disk. Each time the watch app takes a
  picture (`HomeStore.take`) it writes a small JSON copy to `UserDefaults(suiteName: "group.living.lifeis.app.watch")`
  under the key `face`: the time, `faceWords`, the `next` times (and titles only with names), the dinner title only
  with names, and the five words the face needs. Then it asks WidgetKit to redraw. The picture sent on sign-out is
  empty, so the copy becomes empty and the face says "Nothing coming up." Nothing else is written to disk.
- **English only.** The two strings the system shows when the person picks the piece, "What's next" and "The next
  thing on your day.", are English: a widget's name cannot come from data.
- **Signing.** The cloud Simulator build signs nothing. For TestFlight, make these by hand at developer.apple.com if
  the upload job does not: an App ID `living.lifeis.app.watchkitapp.face` (App Groups ticked); an App Group
  `group.living.lifeis.app.watch`, ticked on both `living.lifeis.app.watchkitapp` (the watch app, which now has
  `Watch/WatchApp.entitlements`) and `living.lifeis.app.watchkitapp.face` (`WatchFace/WatchFace.entitlements`); and a
  profile for the new id, as for the other pieces. This group is not the iPhone's `group.living.lifeis.app`.
- **Adding it to a face** is done by the person, on the watch: press and hold the face, Edit, Complications, Life Is.
- **Walk-through:** `e2e/specs/watch-home.mjs` checks the page side (the `next` items, the "just me" and all-day
  rules, `faceWords`, no titles in counts mode, the empty picture). Not seen: the target compiling, the extension
  loading on a watch, the App Group on a signed build, the timeline dropping a passed item, and how it looks on each
  face.

### The new watch navigation (built Dec 23, 2026, on branch `watch-navigation`)

This replaces what the sections above say about the watch's pages, where it opens, and the face pieces. Compiles in the
cloud check; not tried on a real watch. The page side is checked by `watch-home.mjs` and `cooking-watch.mjs`.

- **Pages.** Home, then one page at a time (`WatchRoot` in `HomeScreens.swift`). Home shows what was opened last (a store
  trip, a dish, a project), or dinner, over four boxes. Nothing moves the person to another page by itself.
- **Store trip.** Started on the watch. `{ kind: 'trip', store }` sets the same "shopping at" the Groceries page uses.
  Each line carries its `store`. "Done shopping" closes the trip on the watch only; spending is written on the phone.
- **The count.** A check or added line made on the watch is held until a picture says `heard` is at or past it, for a
  day at most. It is on disk, so closing the watch app does not lose it.
- **Dinner.** The picture carries tonight's recipe steps (`dinner`), so it can be started and followed with the phone
  locked. The place goes back as any other; cooking mode follows when it is next open.
- **Timers.** Ones started on the watch run on the watch, with its own notice. The phone does not show them.
- **Find.** The picture carries your own things with their places (`things`, at most 300, no guns or ammunition). The
  words are matched on the watch.
- **Size.** `watchHome.js` keeps the picture under 40,000 bytes by cutting things, then pantry foods.
- **Kept on the watch.** `face` and `glance` for the watch face, and `kept` (what is open, what the phone has not dealt
  with yet, with the words of lines added there), all in the App Group. Another person signing in, or signing out,
  clears `kept`.
- **Face piece.** One, kind `LifeIsNext`. The "Cooking" and "Groceries" pieces are gone, so a face that had one shows
  an empty spot there.
- **To check on a real watch:** the four boxes fit on the smallest and largest watch; Back from each page; a trip in
  airplane mode keeps its count after closing the app; a dinner started with the phone locked; a watch timer taps the
  wrist; "Add or find" and Find by dictation; the face piece in each state and what a tap opens.

## The Home Screen widget and the Share button (built Jan 1, 2027)

Built and used in the Simulator by `.github/workflows/iphone-look.yml`. Not tried on a real iPhone or iPad.

**The widget.** Small, medium and large, all from `CookingNow`, which is now a bundle of two: cooking on the Lock Screen and this.

- The locked database can't be read by a widget. While the switch in Settings is on, `homeWidget.js` hands over a small
  plain copy and `App/LifeIsWidget.swift` keeps it in the App Group `group.living.lifeis.app` (shared defaults, key
  `homeWidget`). After a restart the phone keeps that locked until it is first unlocked, so the widget looks again every
  20 minutes while it can't read one.
- There is no Lock Screen size. Apple also covers the words while the iPhone is locked, in Today View and StandBy
  (`privacySensitive`).
- It holds seven days of dinners, so the dinner changes at midnight by itself. Everything else changes when Life Is is
  open on that phone. An older copy says what day it is from.
- A tap on dinner opens the Week, and a tap on groceries opens Groceries. Nothing can be checked off on it.

**Share.** `ShareExt` takes one web address or text, writes it to the App Group and says it is saved. Life Is opens
"Import a recipe" with it the next time it opens.

- It does not open Life Is by itself. Apple gives a Share part no supported way to open its own app. If the person
  already allowed notifications, a notice shows, and a tap on it opens the recipe.
- Up to 20 wait, for up to a week. Each is deleted when Life Is takes it.
- From Safari it also brings the recipe (added Jan 2, 2027, after 1.0.13). Safari runs `ShareExt/SharedPage.js` in the open page.
  It takes only the recipe the page publishes for search engines, its title and its site name. Then the site is not asked at
  all, so it works where a site turns apps away. Other browsers share only the address, and Life Is fetches the page.
- The App Review notes for 1.0.13 say "The shared address waits on the device". The version with this needs: "The shared
  address, and the recipe Safari read from the open page, wait on the device".

**Signing.** TestFlight needs one new App ID, `living.lifeis.app.share`, with App Groups. `living.lifeis.app.cooking` now
needs App Groups too. The upload job could not do either by itself: signing stopped until both were set by hand at
developer.apple.com, under Identifiers, on Jan 1, 2027. A new part of the app needs the same: register its App ID, tick App
Groups, and pick `group.living.lifeis.app`.

**To check on a real iPhone and iPad:** Life Is shows in Safari's and Firefox's Share list; the recipe comes up after Life
Is opens; the notice opens it; the widget shows dinner and groceries in the phone's light and dark; it covers itself while
locked; it comes back by itself after a restart and an unlock; turning the switch off or signing out empties it.

## Apple Watch (sized Dec 15, 2026; the cooking remote was built Dec 18, the rest is not)

Free once the iPhone app works: its notifications (mornings, prep steps, routine times, cooking timers) show on the
watch when the phone is locked, with the same "counts only" privacy setting. No watch code.

A real watch part is a separate small Swift app. The watch cannot run the app's web pages, and none of the logic in
`core/` runs there, so the iPhone hands it what to show.

| Size | What it does | Work |
|---|---|---|
| Small | Read only: today's chores and the grocery list, and a count on the watch face. Updates when the iPhone app opens. | 2 to 3 days |
| Medium | Small, plus checking off groceries and chores on the wrist. The phone applies them the next time it opens. | 4 to 6 days |
| Large | Works away from the phone, straight to the person's own server. Needs its own sign-in and a privacy review, and does nothing for people who keep Life Is on the phone only. | 2 weeks or more |

What makes it bigger than it looks: the cloud can only check that it compiles, and running it needs a real watch,
which needs the paid account and one more secret (a profile for the watch app). The watch keeps a small plain copy
of the list behind the watch's passcode, so keep it minimal and follow the "counts only" setting. Apple reviews the
watch app with the iPhone app, so a broken watch screen can hold up the iPhone release. Suggested: Medium, after
TestFlight works.

### A cooking remote on the watch (idea, Dec 15)

- Next step with Double Tap (Series 9: pinch thumb and finger), so messy hands never touch a screen. The watch
  shows the step, "3 of 8" and its amounts. Back and Undo are small buttons.
- Timers tap the wrist when done and name the dish. The crown switches dishes; Next step moves only the one shown.
- Limits: Apple lets a watch app stay awake only for set uses (workouts and the like), not cooking, so the screen
  dims and wakes on a raised wrist. A watch talks only to its iPhone: cooking on the iPhone is simple; following
  the iPad goes watch, iPhone, the person's own server, iPad, so it needs a self-hosted Life Is and lags a second
  or two. No photos or recipe browsing on the watch.
- Size on top of Medium: about 3 to 4 days for the iPhone, 2 to 3 more to follow the iPad.
- Decided (owner, Dec 15): watch support comes in the first update after the iPhone app is in the App Store. The
  owner cooks from both the iPhone and the iPad, so the remote follows both (the iPad through a self-hosted Life
  Is). Plan: Medium plus the cooking remote for both, about 9 to 13 days of work.

### Also on the watch (owner, Dec 15)

- Quick jotting outside cooking: a Jot button or watch face shortcut, spoken (Apple's dictation, not Life Is
  listening) or scribbled. The watch parks it; the iPhone files it into Jottings when the app opens, or at once if
  open. The screen says that Apple's dictation may send the sound to Apple before it is turned on. About 1 to 2 days.
- Ask where something is: "batteries" answers "Garage, shelf 2". Life Is cannot answer from the phone in the
  background, so the phone hands the watch a small what's-where list (names and places only) each time the app
  opens, and the watch searches it itself. Its own switch, off until turned on, private things left out. About 2 to
  3 days. Share this piece with the Siri plan (App Intents, April 2027) so "where is" is built once.
- New total for the watch update: about 12 to 18 days.

## Where I guessed

- Icon and splash are made from your mushroom file on the Android cream (#F1E5C8) by
  `frontend/scripts/make-ios-art.py` (run it again when the mushroom changes; needs Python with Pillow). The
  Android heart is not on them: it exists only inside the finished Android icon, not as a file.
- Same price as Android in the StoreKit file ($14.99). Apple may set other price steps.
- The "Add the Windows version" product (`add_windows`) was dropped Dec 15, 2026: the Windows version is not built.
- The iPhone app hides the same pages Android hides (Medicines, Caring for, Checkups, Check-in, Measures), by
  your choice. Same list, `frontend/src/storeHold.js`.
- `-scheme App`: there is now a shared scheme file, so the build does not depend on Xcode making one.
- The workflow uses the Xcode on the `xcode-27` image (Xcode 27). Apple needs Xcode 26 or newer for uploads.
- `Package.swift` points at `../../../node_modules/...`. `cap sync ios` rewrites it in the workflow anyway.
- `UIRequiredDeviceCapabilities` says `arm64` (was `armv7` from Capacitor's old template; changed Dec 15).
- No `ITSAppUsesNonExemptEncryption` key. The database is encrypted, so the App Store will ask about
  encryption when you upload. Answer then.
- The new Swift files are written from memory of the Capacitor 8 and StoreKit 2 APIs. `registerPluginInstance`,
  `capacitorDidLoad`, `Transaction.currentEntitlements`, `AppStore.sync()` and the Swift concurrency use may need
  small fixes the first time a Mac compiles them.
- Printing uses the web view's print formatter. It may ignore the pages' print styles; I could not check.
- Pending and cancelled both answer `purchased: false`, like Android; pending also says `pending: true`. A refund on
  iPhone is seen by `query()` (the entitlement is gone), and by the update listener, which finishes the transaction and
  tells the pages to ask again (`purchaseCompleted`), as it does for a purchase approved later.
- The camera line says nothing is sent anywhere. That matches how scanning works now (on the device).
- Voice search on iPhone and iPad (added after 1.0.11) is heard by the device itself, through `hear` in
  `LifeIsListen.swift` and `frontend/src/device/listenHere.js`. Every request sets `requiresOnDeviceRecognition`, and
  a device that cannot do that for the app's language shows no mic. The two `Info.plist` lines (microphone, speech) say
  so. The App Review notes say where the microphone is used, and that the widget keeps a small plain copy. Both were brought
  up to date for 1.0.13. Read them again before each send: a job can't change them (App Store Connect, the version's page,
  App Review Information).
- The version comes from `versionName` in `frontend/android/app/build.gradle` (1.0.13 as of Jan 1, 2027). The App
  Store's live version is 1.0.12 (12), so an upload has to carry a higher version.

## Buttons on reminders (Dec 18)

Every reminder the phone makes for itself (the morning, a prep step, a routine time) has one button, "Later". On the
lock screen, or on a paired Apple Watch while the phone is locked, it shows the same words again an hour on. The
button opens Life Is for a moment (it is set to run in the foreground on iPhone, because a phone may stop the app
before it can schedule the new reminder if it is only woken in the background; on Android a button opens the app
anyway). This has not been tried on a real iPhone. Cooking timers have no button. There is no "Done" button: no reminder means one single thing
finished, and medicines are never done from a notice. The label is one word and says nothing about the reminder, so
it is the same in the "counts only" wording. It is all in `frontend/src/device/phoneReminders.js` (action type
`later`, `showLater`); the listener is added from `main.jsx` before anything is waited on. Walk-through:
`phone-reminder-buttons`. Not seen on a real phone: check that the button shows on the lock screen and on the watch,
and that it works with the app closed. Press Later on a lock-screen reminder; it comes back an hour later. On iPhone the button set is registered each time the app opens, so a reminder
made before the first open after an update may show no button until then.

## Messages cards (built Dec 18, 2026, on branch `watch-extras`)

An iMessage app inside the iPhone app (its own extension, `MessagesExt`, bundle id `living.lifeis.app.messages`).
In a chat, the person opens the app drawer, picks "Life Is" and sends one of five cards:

- **A list**: the grocery list (lines still to buy) or a list they made (the media lists). The card shows the name and
  the first four lines. Opened, it shows them all, read only.
- **A recipe**: the title, the first three ingredients and how many steps; opened, the ingredients and steps, read only.
- **An event**: title, day and time. Opened, the same, read only. There is no "add to my calendar" button yet. Events
  have no place field in Life Is, so neither the picture nor the card has one.
- **Dinner vote**: the sender picks 2 to 4 meals (this week's planned meals, then recent recipes, by title). The card
  says "What's for dinner?". Anyone in the chat who has Life Is opens it and taps a choice. That puts the card back
  in the message box with the tally (same `MSSession`, so the bubble updates in place). One vote per person, keyed by
  the id Messages gives that person on their phone; a second tap moves the vote. Once there is a vote, anyone whose
  Life Is has the switch on also sees "Put the winner on tonight's plan" (second line: "Winner so far: <title>"; a tie
  goes to the earliest choice in the list). See "The two buttons that change things" below.
- **Can you grab this?**: one grocery line. The other person opens it and taps "Got it", which puts it back marked as
  got. Tapping "Got it" changes nobody's grocery list. The person who then opens the "Got it" card and has that same
  line (same id and same text, still not done, in their own list) also sees "Check it off my list".

### The look (Dec 23, 2026: "Paper", the owner's pick)

The bubble is one picture of the whole card (`MSMessageTemplateLayout.image`, no caption lines under it): the theme's bar
with "Life Is" and the kind of card, then the theme's paper, box, heading color, font and corner. VoiceOver reads the
message's label instead of the picture. The extension's own screens (choosing a card, and an opened card) have the same
look.

- The card carries only the theme's id (`th`) and whether it was dark (`dk`). Every phone has every theme's colors, so
  none travel, and an id this version does not know falls back to the classic look. A vote or a "Got it" keeps the look
  the card was sent with. A card sent before this has neither, and opens in the reader's own look.
- The sender's look comes in the share picture as `look: { theme, mode }`. `mode` "system" means as the iPhone is set, and
  the extension decides that when the card is made. Picking another theme, or light or dark, writes it again at once.
- `CardPicture.swift` draws it with UIKit. `CardLooks.swift` is made by `frontend/scripts/themes.mjs`, which also checks
  that every pair of colors can be read. The fonts in `Messages/Fonts` are made by `frontend/scripts/make-card-fonts.py`.
- Apple says Messages takes 6 points off the left and right of the picture and rounds its corners, so the paper runs to
  every edge.
- `.github/workflows/card-pictures.yml` draws every card in every theme in the Simulator (`App/CardPreview`, which is not
  part of the app). What Messages itself does with the picture has not been seen on a real iPhone.

Android has no such cards. There, **Send a card** makes the same card as a picture and hands it to the share sheet with
its words (`frontend/src/cardPicture.js`, `frontend/src/components/SendCard.jsx`).

### The two buttons that change things

The extension cannot reach the database, so a button only leaves a note. After a tap it shows "Saved. Life Is does it
the next time it opens." and the button is off for that card (remembered by card id, in memory only). Nothing changes
until the person next opens Life Is.

- The note goes in an array in the shared defaults, key `shareActions` (cap 20, oldest dropped): `{ kind, at (ms), who,
  ... }`. `who` is the owner stamp. The picture carries it (`who`) and the extension copies it from the picture it
  holds; with no picture (switch off) neither button shows. The stamp is the same random value `watchHome.js` uses
  (`localStorage` key `lifeis.watchWho.<user id>`), so one person has one stamp on a phone.
- `LifeIsShare.takeActions()` answers `{ actions }` and removes them in one step; `clear()` removes `shareActions` too.
  In the app the read and the remove are one step on one queue. A note the Messages app writes (it is another program) in
  the instant between that read and that remove could still be lost; that is a missed button, not a wrong change.
  The page keeps a note it could not deal with (a network error, a 401, 408, 429 or 5xx) in a small list in
  `localStorage` (`lifeis.sharePending.<stamp>`, at most 20, each at most 24 hours from its `at`) and tries it again on
  the next pass. A note is forgotten only when it worked or was refused for good (another 4xx, or nothing to do).
- `shareCards.js` takes the notes when the app starts, when the page shows again and once a minute while it shows,
  never while the switch is off. Each one is checked like the watch's: `who` is this person's stamp, `at` within 24
  hours (and not in the future), not stopped, not applied already (kept for a remount), quiet background requests, and
  ids checked against this person's own fresh API results. A fresh picture is written after any were applied.
- `{ kind: "planMeal", title, recipeId? }`: the vote card's choices carry the sender's recipe id (`rid`, 0 for a plain
  meal). It means something only in the sender's Life Is, so `recipeId` is used only when this person has a recipe with
  that id AND the same title (`GET /api/kitchen/recipes`); otherwise the title alone is used. The request is the Week
  page's add (`Week.jsx`, `POST /api/kitchen/plan`) for today: `{ day, meal: "dinner", title }` or `{ day, meal:
  "dinner", recipe_id }`. If tonight's dinner (`GET /api/kitchen/plan?start=today&days=1`) already has that meal, nothing
  is sent.
- `{ kind: "groceryDone", id, text }`: the grocery list in the picture now carries each line's `ids`, and the "grab"
  card carries the id (`gid`). The page reads `GET /api/kitchen/grocery`, needs that id with the same text (written the
  way the picture writes it) and not done, then sends the watch's tick: `POST /api/kitchen/grocery/:id/tick { done:
  true, put_away }`, where `put_away` is true for an adult and false for a kid or helper (passed from `App.jsx`, as
  for `startWatchHome`).

Walk-through: `share-cards` (stand-in with `takeActions`): one meal on tonight's dinner even when delivered twice, the
recipe id used only with a matching title, a line ticked, and a wrong stamp, an old note, other words, another id, or a
note after the switch is off changing nothing and making no change request.

The extension never sends by itself. It puts the card in the message box (`conversation.insert`) and the person
presses send. People without Life Is see the picture, and its buttons do nothing for them. A household invite card is
not built (the feature does not exist yet).

### The privacy switch

The extension cannot run the pages or open the encrypted database, so the iPhone app hands it a plain copy, the "share
picture". Because that copy is not encrypted, it is written **only when the person turns on "Messages cards"** in
Settings, under Connections. It is off by default, kept per phone (in the app's own storage, like voice search on
Android), and shown only in the iPhone app. Before it can be turned on, the screen says what is copied (the grocery
list, the lists they made, this week's planned meals, events for the next 2 weeks, the 25 most recently changed
recipes), that the copy stays on this iPhone where the Messages app can read it, and that a card goes only to the chat
it is sent to, through Apple's Messages, and that a card button changes Life Is only after the tap. Turning it off, or
signing out (or covering the app), deletes the copy. So does every start of the app that shows the signed-out screen or
has the switch off, and a different person signing in (deleted before the new copy is made). The extension also ignores
a picture whose `at` is more than 24 hours old and says "Open Life Is to bring your cards up to date." (in the words
of that old picture, English if it has none). The page makes the picture at most once every 5 minutes (at once when the
switch goes on or an action was applied), keeps recipe and event details in memory for 10 minutes, and uses quiet
`X-Background` requests only (no spinner, no error bar, not counted as use for the idle sign-out). While the cover is
up (`setShareCovered` in `shareCards.js`, called from `App.jsx`) nothing is read, written or applied.

A card opened from a message is outside data. `Card.from(url:)` refuses an address over 6000 characters before decoding,
ignores unknown kinds, and cuts everything: at most 150 lines, 100 steps, 4 choices and 50 votes, titles to 80
characters, lines to 120; a vote counts only for a choice that exists, one per key (keys cut to 64). "Put the winner on
tonight's plan" shows the exact title that will be added (cut to 40 in Swift) and the page refuses a title over 40. A card
that this person did not send never shows the "Read only. Your own copy in Life Is is not changed." line.

Left out of the copy: events marked "just me", lists that belong to someone else, and recipes that came out of a book. Everything is read through the
app's own addresses as the signed-in person: `GET /api/kitchen/grocery`, `/api/media/lists` and
`/api/media/lists/:id`, `/api/kitchen/plan`, `/api/kitchen/recipes` and `/api/kitchen/recipes/:id`, `/api/calendar`
and `/api/calendar/events/:id` (to read the "just me" flag). A list the person made but did not share with the
household is copied, because it is theirs to send; say if you would rather those stay out.

### What is kept where

| Thing | Where |
|---|---|
| The switch | `localStorage` key `lifeis.shareCards` in the app's web view, per phone |
| The picture (JSON text) | `UserDefaults(suiteName: "group.living.lifeis.app")`, key `sharePicture` |
| Who voted what | Inside the card itself (the message's address), never on a server |
| The card | The message's `url`: `https://lifeis.living/card#c=<base64url JSON>` (after the `#`, so a browser never sends it to the web host; the older `?c=` form is still read), under about 4000 characters of JSON (longer lists are cut and say "and N more") |

Page side: `frontend/src/device/shareCards.js` (builds the picture when the app starts, when it comes back to the front
at most once a minute, and when the switch is turned on) and `frontend/src/components/ShareCards.jsx` (the Settings
row). Plugin: `frontend/ios/App/App/LifeIsShare.swift` (`setPicture`, `clear`, `status`). Extension:
`frontend/ios/App/Messages/` (`MessagesViewController.swift`, `ShareModel.swift`, `MessagesViews.swift`, `Info.plist`,
`CardPicture.swift`, `CardLooks.swift`, `Fonts`, `MessagesExt.entitlements`, `Assets.xcassets`). The extension links no package and no Capacitor. Icons come from the
mushroom file by `frontend/scripts/make-messages-art.py` (same cream, no transparency). All the words the extension
shows come in the picture, in the app's language; it has English for any that are missing.

### Signing: the App Group and the new bundle id

The simulator build in the cloud signs nothing, so entitlements are not checked there. The first signed TestFlight
build is where the App Group is first tested. It may need these by hand at developer.apple.com:

1. Identifiers: make `living.lifeis.app.messages` (an App ID, with App Groups ticked).
2. Identifiers, App Groups: make `group.living.lifeis.app`, then tick it on both `living.lifeis.app` and
   `living.lifeis.app.messages`.
3. The signing setup for TestFlight must know the new id (a profile for it) as it does for the watch app.

Both targets use `CODE_SIGN_ENTITLEMENTS` (`App/App.entitlements`, `Messages/MessagesExt.entitlements`).

### Never tried on a real iPhone

Nothing here has run on a phone. The page side is walked through in a browser with a stand-in for the plugin
(`share-cards`). Not seen: the App Group on a signed build, the extension compiling, the extension's icon set passing
App Store checks, a card going through a real chat, a vote updating the bubble in place, and the first send from a
phone that has no Life Is. Also to check on a real device: the two buttons show only with a vote in the card (or a "Got
it" card with a matching line) and the switch on; the note is written by the extension and `takeActions()` reads it
from the other process; the meal lands on tonight's dinner (and not twice) and the line is checked the next time Life
Is opens; a card from another person's Life Is with a recipe id that means something else adds the title only.
