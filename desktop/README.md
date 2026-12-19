# Life Is for the desktop

Life Is in its own window. It starts the Life Is server on this computer, on 127.0.0.1, and opens a window to it.
Records stay on this computer and are encrypted. Closing the window stops the server.

Where things are kept (in the Flatpak, under `~/.var/app/living.lifeis.app/data/lifeis/`):

- `data/`: the encrypted database.
- `keys/`: the key that opens it. Made on the first run, readable only by you (mode 0600). Kept apart from the
  database, as in the Docker version.
- `desktop-settings.json`: the port and the phone setting.

Phones on your home network: in the app's menu (hold Alt to show it), turn on "Let phones on my home network
connect". The server then listens on every address while the app is open, and the app shows the addresses to type
into a phone. It is off by default and off again whenever you turn it off.

## Build the Flatpak on CachyOS

You need Node 24 or newer, a C++ compiler (`base-devel`), `flatpak` and `flatpak-builder`.

1. Add the base pieces, once:

   ```
   flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
   flatpak install --user flathub org.freedesktop.Platform//24.08 org.freedesktop.Sdk//24.08 org.electronjs.Electron2.BaseApp//24.08
   ```

2. Build the web pages (from the repo folder):

   ```
   cd frontend && npm ci && npx vite build && cd ..
   ```

3. Build the app folder (this builds the database engine for Electron, which takes a few minutes):

   ```
   cd desktop && npm install && npm run pack
   ```

4. Build and install the Flatpak:

   ```
   flatpak-builder --user --install --force-clean build-flatpak flatpak/living.lifeis.app.yml
   ```

5. Run it from the app menu ("Life Is"), or `flatpak run living.lifeis.app`.

To make a single file to copy to another computer, use `flatpak-builder --repo=repo --force-clean build-flatpak
flatpak/living.lifeis.app.yml`, then `flatpak build-bundle repo lifeis.flatpak living.lifeis.app`, and on the other
computer `flatpak install --user lifeis.flatpak`.

## Try it without Flatpak

After steps 2 and 3 (`npm run stage` is enough), `npx electron .` in this folder opens the app.

## Not done yet

- Flathub needs the app built from source with no network, so the npm packages must be listed with
  `flatpak-node-generator`. This version builds from a folder made on your own computer, which is fine for
  installing locally but not for Flathub.
- Flathub needs the app ID `living.lifeis.app` to be verified: the site at `lifeis.living` must serve the file
  `https://lifeis.living/.well-known/org.flathub.VerifiedApps.txt`, with a login token Flathub gives the owner.
- The metainfo file needs screenshots and a developer name.
- Only x86_64 has been planned for. Electron has ARM builds too.
- Not tested yet: the Flatpak build itself and the phone setting from a real phone.
