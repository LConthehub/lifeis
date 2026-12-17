# Pictures for social posts and the stores

Made by `node e2e/social-graphics.mjs` from the owner's mushroom (`frontend/public/art/mushroom.png`), the app icon,
the demo pictures on the website, the site's fonts and colors, and words. Nothing in them is drawn or made up.
To change the words or layout, edit `e2e/social-graphics.mjs` and run it again. Then run `node docs/build-site.mjs`,
which copies the share card onto the website.

| Picture | Size | Where it goes |
| --- | --- | --- |
| `share-1200x630.png` | 1200 x 630 | What a link to lifeis.living shows in a text, a chat or on Reddit. The website uses it already. |
| `play-feature-1024x500.png` | 1024 x 500 | Google Play Console, Store listing, "Feature graphic". |
| `square-1080.png` | 1080 x 1080 | A square post: Instagram, Facebook, Reddit. |
| `story-1080x1920.png` | 1080 x 1920 | A story, or the cover of a short video (YouTube Shorts, Instagram, TikTok). |
| `pin-1000x1500.png` | 1000 x 1500 | A Pinterest pin. |
| `reddit-banner-1920x384.png` | 1920 x 384 | The banner at the top of r/lifeisliving (Mod tools, Look and feel). |
| `launch-day-square-1080.png` | 1080 x 1080 | Launch day only, once the app is live on Google Play for everyone. |

## Store and social links on the website

The words and addresses are in `docs/home.md`, under `## get` and `## follow`.

- **Google Play:** the address is already there. On launch day change `android open: no` to `android open: yes`, then run `node docs/build-site.mjs`. The cards then show a "Get it on Google Play" button.
- **App Store:** put the app's address in `iphone address:` and change `iphone open:` to yes once it is in the App Store.
- **YouTube, Pinterest and others:** put the account's address (starting with https://) at the end of its line under `## follow`. A line without one is not shown.
- **lifeis.living/get** is the page for flyers' QR codes. It shows the same cards.

## A posting plan

Each step is yours to post; nothing here posts by itself.

1. **Now, before launch:** upload `play-feature-1024x500.png` in Play Console with the store pictures. Put `reddit-banner-1920x384.png` on r/lifeisliving. The share card is already on the website.
2. **The week before launch:** post `square-1080.png` on r/lifeisliving and Instagram or Facebook, saying the app is coming soon to Google Play. Make a first short video (a 30-second walk through the demo) with `story-1080x1920.png` as its cover.
3. **Launch day:** change `android open:` to yes in `docs/home.md`, rebuild, and publish the site. Then post `launch-day-square-1080.png` everywhere you have an account, and pin that post on r/lifeisliving.
4. **The first month:** one short video a week, each about one part of the app (meals, the grocery list, things, upkeep, pets), with a new cover made the same way. A pin a week on Pinterest with `pin-1000x1500.png` or a new one. Answer questions on Reddit.
5. **When a new account is ready** (YouTube, Pinterest or another): add its address under `## follow` in `docs/home.md` and rebuild, so it shows on the website.
