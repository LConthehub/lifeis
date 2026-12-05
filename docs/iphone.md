# Life Is on iPhone

Groundwork only. It was written on a Windows PC with no Mac, so none of it has been compiled or run.

## What is in the project

- `frontend/ios/`: the Capacitor 8 iPhone project (Swift Package Manager, iOS 15 and up). Bundle id
  `living.lifeis.app`, name "Life Is", version 1.0.3, build 4, the same as Android.
- `frontend/ios/App/App/LifeIsBilling.swift`: the pay screen, through the App Store (StoreKit 2). Same plugin
  name and same calls as `LifeIsBilling.java`: `buy({ product })` answers `{ purchased }`, `query()` answers
  `{ purchased, windows }`. Same product ids: `unlock_life_is` and `add_windows`. No server, no outside library.
  `query({ restore: true })` also calls `AppStore.sync()`; "Restore my purchase" sends that.
- `frontend/ios/App/App/LifeIsPrint.swift`: the print screen, like `LifeIsPrint.java`.
- `frontend/ios/App/App/MainViewController.swift`: registers the two plugins (the iPhone's `MainActivity.java`).
- `frontend/ios/App/LifeIs.storekit`: two pretend products, for trying the pay screen in the Simulator.
- `.github/workflows/ios.yml`: builds the app for the Simulator on a GitHub Mac. Manual start only.
- Small changes to shared files: `frontend/src/device/unlock.js` passes `{ restore: true }` on "Restore my
  purchase" (Android ignores it), and `frontend/src/device/main.jsx` turns on the print plugin for iPhone too.
- `Info.plist` has one usage line: the camera (barcodes, QR codes, receipts, recipe cards). Notifications and
  the contact picker need no line.

## What has never been compiled or run

Everything on the iPhone side: the Xcode project file (edited by hand to add the three Swift files), all three
Swift files, `Package.swift` (the paths were fixed by hand), the storyboard change, and the StoreKit file. The
web pages and Android behave as before.

## Steps for you, later

1. On GitHub, open Actions, pick "iPhone build check", press "Run workflow". It uses Mac minutes: roughly 15 to
   25 minutes per run, counted 10 times over on a private repository. Look at the billing page first.
2. A pass is a green check and "BUILD SUCCEEDED" near the end of the "Build for the iPhone Simulator" step.
   A fail leaves `xcodebuild-log` under the run's Artifacts. Send that to Claude and it can fix the Swift.
3. A pass only means it compiles. It has still never been opened. Trying it in the Simulator needs a Mac.

What needs the paid Apple Developer account (about $99 a year, so ask first):

- Installing on a real iPhone, and signing the app.
- Making the two products in App Store Connect (`unlock_life_is`, `add_windows`, both non-consumable, with prices).
- TestFlight, and then the App Store.

The Simulator needs none of that: pick `LifeIs.storekit` under Product, Scheme, Edit Scheme, Run, Options, StoreKit
Configuration, and the pay screen works with pretend money.

## Where I guessed

- Icon and splash are made from your mushroom file on the Android cream (#F1E5C8) by
  `frontend/scripts/make-ios-art.py` (run it again when the mushroom changes; needs Python with Pillow). The
  Android heart is not on them: it exists only inside the finished Android icon, not as a file.
- Same prices as Android in the StoreKit file ($14.99 and $5.00). Apple may set other price steps.
- Apple may not allow the "Add the Windows version" product or its code. Apple's review rules on selling a
  code that unlocks another platform are unclear to me. It is kept for now, to match Android.
- The iPhone app hides the same pages Android hides (Medicines, Caring for, Checkups, Check-in, Measures), by
  your choice. Same list, `frontend/src/storeHold.js`.
- `-scheme App`: I assumed Xcode makes the scheme by itself, as there is no shared scheme file.
- The workflow picks the newest Xcode on the Mac. Capacitor 8 may need a recent Xcode that the image lacks.
- `Package.swift` points at `../../../node_modules/...`. `cap sync ios` rewrites it in the workflow anyway.
- `UIRequiredDeviceCapabilities` still says `armv7` from Capacitor's template. Not touched.
- No `ITSAppUsesNonExemptEncryption` key. The database is encrypted, so the App Store will ask about
  encryption when you upload. Answer then.
- The new Swift files are written from memory of the Capacitor 8 and StoreKit 2 APIs. `registerPluginInstance`,
  `capacitorDidLoad`, `Transaction.currentEntitlements`, `AppStore.sync()` and the Swift concurrency use may need
  small fixes the first time a Mac compiles them.
- Printing uses the web view's print formatter. It may ignore the pages' print styles; I could not check.
- Pending and cancelled both answer `purchased: false`, like Android. A refund on iPhone is seen by `query()`
  (the entitlement is gone), and by the update listener, which finishes the transaction.
- The camera line says nothing is sent anywhere. That matches how scanning works now (on the device).
