# Life Is for the desktop (Linux)

Life Is in its own window. It starts the Life Is server on this computer, on 127.0.0.1, and opens a window to it.
Records stay on this computer and are encrypted. Closing the window stops the server.

It runs the same server and pages as the Docker version, so every part, the languages and Settings (Hide AI
included) work the same. The window's own menu and messages are in English or Spanish, following the language picked
in Settings, Look, or else the computer's.

Where things are kept (in the Flatpak, under `~/.var/app/living.lifeis.app/data/lifeis/`; without Flatpak, under
`~/.local/share/lifeis/`):

- `data/`: the encrypted database (`lifeis.db`).
- `keys/`: the key that opens it. Made on the first run, readable only by you. Kept apart from the database, as in
  the Docker version. Keep both: one is no use without the other.
- `desktop-settings.json`: the port and the phone setting.

## Phones on your home network

In the app's menu (press Alt to show it), "Let phones on my home network connect". It is off at first.

- It works only after your account is made in the window, so nobody else on the network can make the first account.
- Before anything changes, a message says who can connect (any device on this computer's home network, not the
  internet), what they see (the sign-in page, then what their own Life Is account sees), that the connection is plain
  http and not locked, and that passkeys, the camera and phone alerts need https and so don't work this way. Nothing
  changes unless you press "Turn on".
- Then the server listens on every address while the app is open, and the app shows the addresses to type into a
  phone. The setting is remembered until you turn it off in the same menu.

Nothing leaves your home network because of this setting.

## Build the Flatpak on a Linux computer

You need Node 24 or newer, `flatpak` and `flatpak-builder`. The database engine needs glibc 2.35 or newer, which
any current Linux and the Flatpak base have.

1. Add the base pieces, once:

   ```
   flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
   flatpak install --user flathub org.freedesktop.Platform//26.08 org.freedesktop.Sdk//26.08 org.electronjs.Electron2.BaseApp//26.08
   ```

2. Build the web pages (from the repo folder). `npm run build` also copies in the photo reader:

   ```
   cd frontend && npm ci && npm run build && cd ..
   ```

3. Build the app folder. The app uses version 13 of the database engine, which comes ready-built and works with any
   recent Electron. It opens the same database files as the Docker server's version 12, because Life Is fixes the
   file format when it opens one. Nothing is compiled.

   ```
   cd desktop && npm ci && npm run pack
   ```

4. Build and install the Flatpak:

   ```
   flatpak-builder --user --install --force-clean build-flatpak flatpak/living.lifeis.app.yml
   ```

5. Run it from the app menu ("Life Is"), or `flatpak run living.lifeis.app`.

To make a single file to copy to another computer, use `flatpak-builder --repo=repo --force-clean build-flatpak
flatpak/living.lifeis.app.yml`, then `flatpak build-bundle repo lifeis.flatpak living.lifeis.app`, and on the other
computer `flatpak install --user lifeis.flatpak`.

## Build it on GitHub instead

`.github/workflows/linux-app.yml` does steps 1 to 4 on one of GitHub's Linux computers and keeps `lifeis.flatpak`
as a download on the run's page for 14 days. It never runs by itself: on GitHub, Actions, "Linux app (Flatpak)",
"Run workflow" (the button shows once the file is on `main`). It uses GitHub's standard free Linux runner, which
costs nothing on a public repository and comes out of the free monthly minutes on a private one. Then install the
file on a Linux computer with `flatpak install --user lifeis.flatpak`.

## Try it without Flatpak

After steps 2 and 3 (`npm run stage` is enough), `npx electron .` in this folder opens the app. On any computer,
including Windows, `LIFEIS_NODE=node npx electron .` runs the server from the repo with a normal Node instead (the
server's packages must be installed in `server/`); records then go in the system's app data folder.

## Not done yet

- Flathub needs the app built from source with no network, so the npm packages must be listed with
  `flatpak-node-generator`. This version builds from a folder made on your own computer, which is fine for
  installing locally but not for Flathub.
- Flathub needs the app ID `living.lifeis.app` to be verified: the site at `lifeis.living` must serve the file
  `https://lifeis.living/.well-known/org.flathub.VerifiedApps.txt`, with a login token Flathub gives the owner.
- The metainfo file needs screenshots and a developer name.
- Only x86_64 has been planned for. Electron has ARM builds too.
- Not tested yet on a real Linux computer: the Flatpak build, the sandbox, the menu, reminders through the desktop's
  notifications, and the phone setting from a real phone.
