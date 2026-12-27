# The words for each version

One file for each phone version, named for its number, such as `1.0.13.md`. `node scripts/release/start.mjs 1.0.13` makes it
from the changelog. The release jobs read these headings and send the words under them as they are:

| Heading | What it is for | The most it can hold |
|---|---|---|
| `## App Store` | "What's New" on the App Store | 4,000 characters |
| `## Google Play` | "What's new" on Google Play | 500 characters |
| `## App Store, Spanish`, `## Google Play, Spanish` | The same, for a Spanish store page. Left out, that page gets the English. | The same |
| `## Try it on the iPhone`, `## Try it on Android` | The short list to try before sending. Only people read it. | |
| `## GitHub release` | Optional, and always last. Left out, the GitHub release gets that version's part of `CHANGELOG.md`. | |

A file with the word DRAFT in a store's words is not sent. [docs/release.md](../release.md) has the whole path.
