---
title: Life Is privacy policy
---

# Life Is privacy policy

Last updated: 26 December 2026

**The short version: Life Is does not collect anything about you. What you put into it stays on your own device, or on a server you run yourself. We never see it.**

One thing to know about the Android app: it is built with code that Google wrote, for the purchase and for the phone's built-in AI. That code contacts Google by itself. What it sends is under "Google's and Apple's own code in the phone app" below.

This policy covers the Life Is app for phones and tablets, and the free Life Is software you can run on your own server.

## What we collect

Nothing.

- You never sign up with us for anything. A Life Is you run at home has its own sign-ins, and those are kept on your server.
- Life Is has no advertising, and no analytics, tracking or crash reporting of its own. Nothing about you, or about how you use it, is sent to us.
- The phone app is built with some code from Google (on Android) or Apple (on an iPhone or iPad). On Android, Google's code sends Google technical details about how that code is running. The next part says what.
- We run no server that your recipes, lists, belongings, plans, spending or anything else passes through. We could not look at them if we wanted to.

## Google's and Apple's own code in the phone app

The phone app uses a few pieces of code that Google or Apple wrote. We did not write them and cannot change what they do. Life Is gives the purchase code none of your records. The built-in model gets your question, and the parts you check, only when you ask it something.

**On Android.** The app from Google Play is built with this code from Google:

| Google's code | What Life Is uses it for | What it sends to Google |
| --- | --- | --- |
| Google Play Billing | The one-time unlock, and checking whether your Google account already has it | It asks Google Play, through the Play Store on your phone, whether your Google account has the unlock. It also sends Google a log of its own work. Google says the log covers whether its calls worked and connection problems |
| ML Kit | The assistant's built-in model (Gemini Nano), on phones that have one | What Google calls diagnostics and usage analytics. Google lists the phone's make, model and Android version, the app's name and version, an identifier, how long things took, how large a question and its answer were, and error codes. Google says the question and the answer themselves stay on the phone |
| Google Play's rating box | Asking for a rating now and then | See Ratings, below |

Google's code does this by itself. It can start when the app opens, whether or not you buy anything or use the assistant, and Life Is has no switch for it. In a test on December 23, 2026, the Android app contacted Google's logging address soon after it opened, with every connection off. Google's own privacy policy covers what Google does with what it gets. None of it comes to us.

The same package brings two more pieces of Google's code for running other AI models (MediaPipe and LiteRT-LM). Life Is never starts them.

**On an iPhone or iPad.** The purchase, the free trial, the rating box, the voice features and the built-in model (Apple Intelligence) all use parts of iOS itself. Buying goes through Apple's App Store with your Apple account, and Apple's own privacy policy covers it. We put no analytics or advertising code in the app. The app does carry one piece of Google's code (LiteRT-LM), which came with the package for the built-in model. Life Is never starts it.

**On a Life Is you host yourself.** None of this code is there. With every connection off, it contacts no one.

## Where your information is kept

You choose one of two places the first time you open the app.

**On your device.** Everything is stored in a database on the device, encrypted with a key that is made on the device and held in its secure key storage (the Android Keystore, or the Apple Keychain). Life Is never sends the key anywhere. On an Android phone, the app asks the device not to include its data in automatic cloud backups or device-to-device transfers, with one exception that is off unless you turn it on: if you turn on weekly backups and check "Let this phone's own backup carry it", your newest weekly backup file, locked with your passphrase, is placed where the device's own backup (Google's, on an Android phone) can take it to your account and bring it back to a new phone. Whoever holds that file cannot read it without your passphrase. Uncheck it and the file is taken back out.

On an iPhone or iPad, Apple's own backup works differently. If you have it on (iCloud Backup, or a backup to a computer), it can include the locked database and your weekly backup files. Depending on how the backup is made, it may also carry what is in the Keychain, under Apple's own protection. That copy is yours, kept with Apple or on your computer. We never receive it. You can turn it off for Life Is in the device's iCloud settings.

Two iPhone features keep a small copy outside the locked database, still on your own devices. "Messages cards", off until you turn it on, keeps a plain copy of a few lists, meals, events and recipes on the iPhone, so the Messages app can show them. Turning it off deletes that copy. While it is on, Apple's own backup can include that copy too, and it is not locked with your Life Is key. A card goes to someone only when you send it, through Apple's Messages. On Android, **Send a card** makes a picture on the phone and hands it, with its words, to the app you pick. The phone keeps that one picture in the app's temporary folder until you send another, sign out or open Life Is again. "Apple Watch", also off until you turn it on, copies these from your iPhone to your own watch: your grocery list and stores, today's meals, the names of your pantry foods, your things and where they are (not guns or ammunition), your open projects with their next steps, your next events (not ones marked just me), the recipe you are cooking and your theme's colors. While you cook, your step and timers also show on your iPhone's Lock Screen, unless you turn that off, and Apple may show them on a Mac or car screen you linked to your iPhone. The Lock Screen names the dish and the step, unless you hide them there. The watch keeps what you have open there, and lines you added that your iPhone has not taken yet. On the watch face, events, recipes, steps, stores and projects have no names unless your reminders say what each thing is. Turning it off, or signing out, empties the watch the next time it hears from your iPhone. "Cooking on the Lock Screen" is a switch of its own, so it also works with no watch. It is off until you turn it on or turn on Apple Watch. Apple also shows what is on the Lock Screen on an Apple Watch paired with your iPhone. Turning it off, or signing out, clears it. In the Android app the same switch, also off until you turn it on, shows the dish, your step and your timers in a notification on the phone's Lock Screen and at the top of the screen. You can hide the dish and step. Android may also show it on a watch paired with that phone.

**The Home Screen widget.** It is off until you turn it on, on an iPhone, iPad or Android phone. While it is on, the phone keeps a small copy outside the locked database: the names of the next seven days' dinners, up to 20 things left on your grocery list, and your theme's colors. That copy is not locked with your Life Is key, and anyone looking at your Home Screen can read it. Life Is keeps it off the Lock Screen. Turning it off or signing out deletes it. On an iPhone or iPad, Apple's own backup can include it while it is on. It is not sent to us or anyone else.

**Sharing a recipe to Life Is.** When you tap Share on a page and pick Life Is, it gets that page's address or the words you shared. On an iPhone or iPad they wait on the device, outside the locked database, until you open Life Is, for up to a week. Then Life Is asks that site for the page, the same as when you paste an address. From Safari on an iPhone or iPad, the recipe on the page you have open comes along too, with the page's title and site name and nothing else from the page. It waits on the device the same way, and the site is asked only when there is no recipe in it. Nothing is saved as a recipe until you tap Save.

**On a Life Is you host yourself.** If you run the free Life Is software on your own server, the app can sign in to it. Your information is then kept on that server, under your control. The app stores only that server's address and your sign-in, in the device's secure key storage, and talks to that address and no other.

## Backups

The app makes a backup only when you ask it to. A backup is a single file, encrypted on your device with a passphrase you choose, before it goes anywhere. You decide where to keep it. We never receive it, and we do not know your passphrase. If you lose the passphrase, nobody, including us, can open the backup.

## When the app contacts anyone else

The app reaches outside your device only when you use a feature that needs to, and it sends only what that feature needs. None of these go through us.

### Connections the phone app can use while it keeps everything on your phone

These work in the phone app, and on a Life Is you host too.

| When you | The app contacts | And sends |
| --- | --- | --- |
| Turn on the weather (a Life Is you host, never the phone app keeping things on the phone) | Open-Meteo | The town name you type, then the rounded position (to about half a mile) of the place you pick |
| Scan a book's barcode | Open Library | The number under the barcode |
| Scan a grocery's barcode | Open Food Facts | The number under the barcode |
| Scan the barcode of a film, album or game (a Life Is you host, never the phone app keeping things on the phone) | MusicBrainz, then UPCitemdb if it is not music | The number under the barcode, and nothing else |
| Tap **Find the manual** on a thing, then **Search** (a Life Is you host, never the phone app keeping things on the phone) | The Internet Archive (archive.org) | The words in the search box. They start as the thing's make and model, and you can change them first. Nothing else about the thing. Never for guns or ammunition |
| Import a recipe from a website | The website whose address you paste | A request for that one page, as a browser would make |
| Turn on car recall checks | The U.S. National Highway Traffic Safety Administration (NHTSA) | The make, model and year of each car you recorded, and nothing else. No VIN and no name. Once a week, and when you press "Check now" |
| Tap **Get the voice file** under the mic in search (Android app only, on a phone that needs it) | The place your phone gets its voice files from, usually Google | Your phone asks for the voice file for your language. Nothing you say is sent |
| Turn on voice search and tap the mic in search (Android app only, on a phone that can't turn speech into words by itself) | Your phone's own voice typing, which on most phones is Google's speech service | What you say after tapping the mic. Google's service may send the sound to Google to turn it into words; some phones do it on the phone. Life Is gets back only the words. Google's own privacy policy covers what it does with the sound |
| Ask the assistant a question | The model at the address you give | Your question, and what Life Is holds in the parts you check, only when you ask. With a model on your own network, nothing leaves home. With a model built into the phone, the question and the answer stay on the phone. On Android, Google's code for that model still tells Google that it ran (see "Google's and Apple's own code in the phone app") |

One more way to use an AI sends nothing from Life Is itself. **Dinners from my AI app** and **List what's on a shelf** write a request on your device and let you read every word of it. A dinner request holds the days with no dinner. It holds your pantry and your recipe names only if you check them, and anything you type. A shelf request holds nothing from your Life Is. Nothing goes anywhere until you share or copy the request to an AI app yourself. Then it goes to the app you pick and the company that makes it, which may keep it, and that company's own privacy policy covers it. You paste the answer back, and it is read on your own Life Is.

The assistant, the weather, barcode look-ups, owner's manual look-ups, car recall checks and voice search are off until you turn them on. Importing a recipe from a website has no switch: it does something only when you paste an address.

### Connections offered only on a Life Is you host

These are not offered while the app keeps everything on your phone.

| When you | The app contacts | And sends |
| --- | --- | --- |
| Connect to a Life Is you host | Your own server | Your sign-in, and what you do in the app |
| Look up a film or show by title (TMDB) | themoviedb.org, and image.tmdb.org for posters | The title you type (and the year), or a title's TMDB number, with your own key. Posters are fetched through your own Life Is, so your browser never asks TMDB for anything |
| Get the morning reminder by ntfy | The ntfy server you choose | The reminder. Unless you say otherwise, only how many things there are, not what they are. Anyone who knows your topic name can read it, so it is long and random |
| Get the morning reminder by browser push | Your browser maker's push service (Google, Apple or Mozilla) | The reminder, locked so only your browser can read it. They see that a message went, not what it says |
| Get the morning reminder by email | The mail account you connected | The reminder, from that account to the same address. No one new is involved |
| Connect your own mail account | Your mail provider | Your address and password, to sign in. Nothing goes anywhere else. Messages are read when you look and are never kept |
| Follow a calendar link | Each calendar link you give | A request for its calendar, about once an hour, and nothing else. A calendar followed "busy only" keeps just the times |
| Link photos from Immich | The Immich address you give | Your key, a question about which photos were taken on a plan's days, and a request for the ones a plan shows. Nothing in Immich is changed |
| Connect a media or book server (Jellyfin, Emby, Audiobookshelf, Calibre, Calibre-Web, Kavita or another OPDS catalog) | The server you name | Your key or sign-in, and requests to read its list and covers. Life Is only reads. Nothing on the server is changed |
| Turn on a second backup copy (only on a Life Is you host) | The WebDAV folder you name, or a folder on a second drive of the server Life Is runs on | Everything Life Is holds, as one backup file locked with your passphrase, so only the passphrase opens it. It goes once a night, and when you press Send a copy now, to the one place you chose. The newest three copies are kept there and older ones are removed. Whoever runs a WebDAV folder can see that a file arrived, and how large it is |
| Sign in with single sign-on (only on a Life Is you host, after the admin turns it on) | The sign-in provider the admin chose (such as Authentik, Authelia or Pocket ID) | Only while someone signs in that way: the one-time code from that sign-in, this Life Is's client ID and secret, and its own web address to send the person back to. The provider answers with the person's ID there, name, username and email. Your browser goes to the provider's own sign-in page, so the provider also sees that visit |
| Turn on bank reading through SimpleFIN (only on a Life Is you host) | The SimpleFIN server your setup token names | Your setup token, once, to claim a private access address. After that, only when you press "Read now": a request for the accounts you chose and their transactions for the dates you picked, signed in with that access address. Nothing from Life Is is sent. |

Each of those services has its own privacy policy, and sees the internet address the request comes from, as any website does.

### A link to your busy times (only on a Life Is you host)

You can make a link to give someone who is planning around you. The page behind it shows blocks of busy and free time for the next four weeks and nothing else: no titles, names, places or notes. It is off until you make one, it ends on the day you pick, and you can turn it off at once. It is a page on your own Life Is, so nothing is sent to anyone until that person opens it.

Reading bank accounts through SimpleFIN is off until you turn it on, and it is read only. It is offered only on a Life Is you host, never in the app while it keeps everything on your phone. The access address SimpleFIN gives you is kept sealed on your own server. It is never shown to a page, written to a log, or put in a download. You can disconnect at any time, which forgets it. SimpleFIN has its own privacy policy and sees the internet address the request comes from.

### Personal keys, for voice shortcuts (only on a Life Is you host)

A personal key lets a shortcut on your phone, such as one you build in Apple's Shortcuts app and run with Siri, ask your own Life Is for a few things: the grocery list, what is on today, the week's meals, adding groceries, adding a reminder, adding a jotting, moving a thing to a place, and saying where a thing is. Keys are off until you make one, are offered only on a Life Is you host (never in the app while it keeps everything on your phone), and each does only what you checked for it. A key sees only what you can see, and never reaches guns or ammunition, measures, hidden gifts, money or mail.

The key is shown once, when you make it. Your Life Is keeps only a scrambled form of it, the key's name, what it may do, and the last day it was used. You can turn a key off or delete it at any time, and it stops working at once. Life Is sends nothing to anyone because of a key: the request goes from your phone to your own Life Is. Siri turns your speech into text on your device or on Apple's side, as it always does, and that is covered by Apple's own privacy information, not by this policy.

### Use Life Is from your AI app (only on a Life Is you host)

This lets an AI app you already use, such as Claude, read the parts of your Life Is you check, and add, change or remove things there with the boxes for those checked too. It is off until the person in charge turns it on, and each person then connects their own. It is offered only on a Life Is you host, never in the app while it keeps everything on your phone.

**What is sent, and to whom.** Something is sent only when the AI app asks. Then what Life Is holds in the parts you checked goes to the company that makes that AI app (Anthropic, for Claude), through that company's servers. That company's own privacy policy covers what it does with it. Nothing is sent at any other time.

**What it can read.** Only the parts you check for that connection, and only what you can see yourself:

- **Kitchen:** your recipes, pantry, grocery list and planned meals.
- **Calendar:** events and plans. Calendars you follow show only as busy. Meals, chores and project dates show there only when Kitchen, Things or Projects is checked too.
- **Things:** what you own and where it is kept.
- **Projects:** your projects, with their steps, their notes, what they use, each cost, planned or paid, and the captions of their pictures. The pictures themselves are never sent. It can see how much more of something a project needs. How much you have, and where it is kept, show only when Things is checked too.
- **Lists:** your lists of films, shows, music, books and games.
- **Wishlist:** wishes for the people in your household.
- **Money:** what you spent, a month at a time, and your budget for each category.
- **Jottings:** your own private jottings.

**What it can add, change and remove.** Each kind has its own box, and works only in the parts you checked. All of these boxes are off until you check them, except the one for pantry items.

- **It may add things:** grocery lines, events, reminders, titles on your lists, planned meals, recipes, pantry items, things you own, places to keep things in, projects with their steps, what they use and planned costs, jottings and spending. It never marks a cost paid.
- **It may move pantry items to the trash:** this sits under "It may add things", and is checked unless you uncheck it.
- **It may change pantry amounts:** set how much there is, or mark it used up.
- **It may check off and remove grocery lines.**
- **It may add to and change the wishlist:** add a wish, change one, or mark it got. It never takes one off.
- **It may change things:** events, reminders, planned meals, recipes, things you own, projects, jottings and spending. It can also check off a jotting, a project or a title on a list, change pantry amounts, check off grocery lines, and check off, change or move a project's steps, what it uses and its planned costs. A cost already paid is left alone. A change replaces what was there.
- **It may remove things (to the trash):** events, reminders, planned meals, recipes, things you own, projects, parts of a project (its steps, what it uses and its planned costs), titles on a list, jottings, spending, grocery lines and pantry items.

What it removes waits in your trash for 30 days, where you can bring it back. After that, Life Is deletes it for good. The AI app itself can't delete anything for good. A title taken off a list stays in your collection if it is kept there. Life Is marks each removal so your AI app can ask you first, but whether it asks is up to that app. The person in charge sees a line on Home saying which AI app removed how many, from which part, and for whom. It does not say what they were.

**What it never reaches, whatever you check.** Guns and ammunition, measures, medicines, checkups, daily check-ins, the incident log, gift ideas, any wish meant as a gift for you, spending made for gifts, passwords and keys, the house manual, mail, and notes on the calendar.

**What you can see and stop.** Settings lists what each connection read, added, changed and removed, for 90 days. You can change or cut off a connection at any time, and the person in charge can turn the whole thing off. Either takes effect at once. A connection nobody uses for 90 days ends by itself.

Each connection in the second table is off until you turn it on, says what it sends, and connects your server directly to the service you name. Settings lists them all, under Connections, AI and Your own tools.

The phone app can also show its own morning reminders as notifications made on the device. Nothing is sent for those.

## Photos and the camera

When you take or choose a photo of a recipe, a food label, a handwritten note or a shelf of spines, the words are read from it on your device. The photo is not sent anywhere and is not kept.

If you set up the assistant with an AI model that can look at pictures, you can choose to have that model read a handwritten recipe card, a handwritten note or a shelf of spines instead, and a photo you take with the camera in search goes to it only when you tap one of the two AI choices after your device can't tell what it is. Then the photo alone goes to that model, at the address you gave, and none of your records go with it. With a model on your own network, it doesn't leave home. Each screen says where the photo goes before you choose it.

For **List what's on a shelf**, you add the photo in your own AI app. Life Is never gets that photo.

The camera is used only when you choose to scan a barcode or take a photo.

## The microphone

In the app, the mic in search listens after you tap it and stops when you stop talking. On an iPhone or iPad, and on an Android phone that can, the sound is turned into words on the device. It is not sent anywhere and is not kept. On an Android phone that can't, voice search is the one listed in the first table above, and it is off until you turn it on.

On an iPhone or iPad, cooking mode can listen for "Next step" and "Go back", only after you turn on Voice there. That sound stays on the device too, and is not kept.

## Payments

The phone app has a free trial. On an iPhone or iPad you start it yourself, and Apple's App Store records it as a $0 purchase on your Apple account. Unlocking it is a one-time payment made through the store you got the app from: Google Play, or Apple's App Store. That store's own terms and privacy policy cover the payment, and the store knows which account paid. The app asks the store whether the unlock is yours when it opens, when you come back to it, and when you tap **Restore my purchase**. We do not receive your name, your email or your card details. Each store sends us sales reports. Google Play's lists each purchase with its date, the phone's model, and the buyer's state, postal code and country. A Life Is you host yourself is free.

## Ratings

Now and then, after you finish cooking, the phone app asks the store you got it from (Google Play, or Apple's App Store) to show its own rating box. You can close it. If you rate or write a review, it goes to that store, under its own terms, not to us. Life Is sends nothing about you, and the store does not tell the app what you did.

## Children

Life Is is a household tool for general use and is not directed at children. Since it collects nothing from anyone, it collects nothing from children.

## Your rights and your data

Measures, the numbers a person keeps over time, are seen only by that person: there is no way to share them, and they are left out of search, reminders, the assistant, voice keys and everyone else's download. The same is true of jottings, checkups, the daily check-in and the incident log. The one exception is jottings: the assistant, or an AI app you connect, can read your own if you check Jottings for it. Medicines are kept the same way, and a person may share one with chosen people in the house. Because everything is kept by you, you already hold it. You can read, change, export, back up or delete it at any time, in the app. Uninstalling the app removes everything it kept on that device. There is nothing for us to delete, correct or hand over, because we have nothing.

## This website

The website at lifeis.living is plain pages. It sets no cookies, has no trackers or ads, and loads nothing from any other site. It is hosted by GitHub Pages. Like any host, GitHub receives the internet address of each visitor and keeps its own records, under GitHub's privacy statement. We do not see those records and do not count visitors. Our printed codes open lifeis.living/get with a word for the place, such as "poster". If you tap a store button there, that word goes to the store with your tap, and the store counts installs by place. The site itself sends and keeps nothing.

## Changes to this policy

If this policy changes, the new version will be published at this address with a new date at the top. If a change ever meant the app would start collecting anything, the app itself would say so before it did.

## Contact

Questions about this policy: hello@lifeis.living

Published by Life Is, lifeis.living.
