# Listings: running Life Is from the public image

These files let people run Life Is on their own server without building it. Each one uses the public image
`ghcr.io/lconthehub/lifeis`, which `.github/workflows/release.yml` builds for amd64 and arm64 and pushes when a
`v*` tag is pushed. Nothing here publishes anything by itself.

| File | What it is |
|---|---|
| `docker-compose.yml` | A plain Docker Compose example with every setting explained. |
| `unraid/lifeis.xml` | An Unraid template (Docker tab, then Add Container, or a Community Applications listing). |
| `casaos/docker-compose.yml` | A CasaOS and ZimaOS app file (App Store, then Custom Install, then Import). |
| `umbrel/` | An Umbrel community app store: `umbrel-app-store.yml` and the `lifeis-app` folder. |
| `mcp/server.json` | The entry for the official MCP Registry. It points to the setup guide, because each person hosts their own. Not published. |

## What each one keeps

- The database and its key sit in two folders, `data` and `keys`. Back up both. The database cannot be read without
  its key.
- Unraid keeps them under `/mnt/user/appdata/lifeis`, CasaOS under `/DATA/AppData/lifeis`, Umbrel in the app's own
  data folder (so an Umbrel backup holds both).
- The first account can be made only from the home network. On Umbrel the app sits behind Umbrel's own proxy, so
  `TRUSTED_PROXY` is set to Umbrel's app network and a visitor at home still counts as home.

## Launch day (only once the owner says yes)

1. Pick the version, such as `1.0.0`, and make sure `CHANGELOG.md` and the version in each listing match it
   (`casaos/docker-compose.yml` has it twice, `umbrel/lifeis-app/umbrel-app.yml` and its `docker-compose.yml` once).
2. Push the tag, such as `v1.0.0`. The release workflow builds and pushes `1.0.0`, `1.0` and `latest`.
3. Read the new image's digest and add it to the Umbrel image line, as `ghcr.io/lconthehub/lifeis:1.0.0@sha256:...`:

   ```
   docker buildx imagetools inspect ghcr.io/lconthehub/lifeis:1.0.0
   ```

4. Umbrel: its own app store is closed to new apps, so make a new public repository holding `umbrel-app-store.yml`
   and the `lifeis-app` folder (with its empty `data/db` and `data/keys` folders). People add that repository's
   address under App Store, then Community App Stores. Port 8028 was free in Umbrel's store on Dec 8, 2026; check
   again before launch.
5. Unraid: the template works by its address once this folder is on `main`. A Community Applications listing is
   asked for on the Unraid forum, which needs an account there.
6. CasaOS: anyone can import the file. A listing in the ZimaOS app store is a pull request to that store, which also
   wants screenshots.
7. Point the README and the website's "Run it yourself" steps at the new version.
