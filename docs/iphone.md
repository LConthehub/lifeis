# Life Is on iPhone

Written on a Windows PC with no Mac. Since Dec 15, 2026 it is built in the cloud on GitHub's Macs (Xcode 27,
Apple silicon) by `.github/workflows/ios.yml`. It has never been opened on a phone or in the Simulator.

## What is in the project

- `frontend/ios/`: the Capacitor 8 iPhone project (Swift Package Manager, iOS 15 and up). Bundle id
  `living.lifeis.app`, name "Life Is", version 1.0.3, build 4, the same as Android.
- `frontend/ios/App/App/LifeIsBilling.swift`: the pay screen, through the App Store (StoreKit 2). Same plugin
  name and same calls as `LifeIsBilling.java`: `buy({ product })` answers `{ purchased }`, `query()` answers
  `{ purchased, windows }`. Same product id: `unlock_life_is`. No server, no outside library.
  `query({ restore: true })` also calls `AppStore.sync()`; "Restore my purchase" sends that.
- `frontend/ios/App/App/LifeIsPrint.swift`: the print screen, like `LifeIsPrint.java`.
- `frontend/ios/App/App/MainViewController.swift`: registers the two plugins (the iPhone's `MainActivity.java`).
- `frontend/ios/App/LifeIs.storekit`: pretend products (the unlock and the free "14-day Trial"), for trying the pay screen in the Simulator.
- The free trial item (Dec 21, 2026): `trial_14_days`, a non-consumable at $0, as Apple's guideline 3.1.1 describes for an app
  sold with one purchase. "Start free trial" claims it, and the trial runs 14 days from the day it was claimed. It must be
  created in App Store Connect next to the unlock, with the same id, before a build that has it goes to review.
- `.github/workflows/ios.yml`: builds the app for the Simulator on a GitHub Mac (label `xcode-27`), with no
  signing. Runs by hand and on a push that changes the iPhone or phone code. Free while the repo is public.
- `frontend/ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme`: the shared "App" scheme the build uses.
- Small changes to shared files: `frontend/src/device/unlock.js` passes `{ restore: true }` on "Restore my
  purchase" (Android ignores it), and `frontend/src/device/main.jsx` turns on the print plugin for iPhone too.
- `Info.plist` has four usage lines. The camera (barcodes, QR codes, receipts, recipe cards) is used. Contacts,
  microphone and speech recognition were added Dec 15 because Apple rejects any upload whose plugins could ask
  for them (ITMS-90683), even if the app never does: the contact picker hands over one row without asking, and
  voice search is Android only for now. Each line must stay true if it is ever shown.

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

Still to do in App Store Connect: the two products (`unlock_life_is`, non-consumable, $14.99, and
`trial_14_days`, non-consumable, free), the Paid Apps agreement (bank and tax, done by the owner), the store page, then App Store review.

## Sending a build to TestFlight

`.github/workflows/testflight.yml` builds the real app, signs it and uploads it. It never runs by itself:

- Push a tag named `testflight-<anything>` (for example `testflight-1`) on the commit to send, or
- once the file is on main: Actions, "iPhone to TestFlight", "Run workflow".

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

## Apple Watch (sized Dec 15, 2026, not built, not decided)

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
- Pending and cancelled both answer `purchased: false`, like Android. A refund on iPhone is seen by `query()`
  (the entitlement is gone), and by the update listener, which finishes the transaction.
- The camera line says nothing is sent anywhere. That matches how scanning works now (on the device).
- Voice search is Android only in the code (`frontend/src/device/phoneVoice.js`). On iPhone the mic is not
  offered. Turning it on later needs two `Info.plist` lines (microphone, speech) and new words on screen,
  because Apple's speech service can send the sound to Apple.
- Version is still 1.0.3 (build 4). Android is at 1.0.9 (10). Raise it before the first TestFlight upload.
