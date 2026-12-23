# Pictures of the iPhone app

Runs the real iPhone, iPad and Apple Watch app in Apple's simulators on one of GitHub's Macs and takes pictures of it: for the
App Store, and to see how it looks on the iPhone Duo, closed and open. Everything on screen is the made-up household from
the demo (`server/src/demoFill.ts`). No real data is used, and nothing is signed or uploaded to Apple.

- `.github/workflows/iphone-pictures.yml` runs it. A push that changes this folder starts it.
- `prepare.mjs` changes the copy on the Mac only, never the repository: it adds `start.jsx` (fills in the made-up household) and a
  small part in the iPhone and watch code that takes orders from the script.
- `shoot.mjs` starts each device, opens the pages, takes the pictures and measures each page.
- `fold.m` folds, opens and turns the iPhone Duo simulator. Apple has no command for that, so it sends what Xcode's own
  hinge slider sends. An Xcode update can break it.
- `plan.json` says which devices to do, and can name the commit whose app is pictured.
- `messages/` is a small test that opens Apple's Messages app and presses the buttons there, so Life Is can be pictured inside a chat.
  Apple's stand-in people are the only ones in it. A run keeps the simulator on for three rounds, so a change to that folder is tried
  in the run that is going instead of starting a new one. `enough` in `messages/next.txt` ends the waiting.
- `watch-data.json` is a made-up grocery list, day, projects and recipe for the watch app.

The pictures come back as the run's artifacts, one for each device (`pictures-duo` and so on).
