---
title: Your data
blurb: Where everything is kept, how it is locked, what can leave, and how to keep a copy.
---
# Your data

Nobody else holds your household. There is no Life Is account and no Life Is cloud.

## Where it is kept

- **In the phone app:** in an encrypted database on the phone. The key that opens it is kept in the phone's own secure storage.
- **On a computer you run:** in an encrypted database in the folder you chose, with the key kept apart from it.

A stolen disk shows only scrambled data.

## What can leave, and when

Life Is works without the internet. A few things reach outside, and each one is **off until you turn it on** (importing a recipe has no switch: it acts only when you paste an address) and **says exactly what it sends**. Each starts with a check box in Settings, such as **Turn on weather**. Uncheck it and the thing is off at once and asks nothing of the outside, but its setup (the account, link or key) is kept. A **Forget it** link under it wipes that setup, and asks first.

The things that can reach outside:

| What | Sends |
|---|---|
| Barcode look-ups | The number under the barcode, and nothing else |
| Owner's manual look-ups (on a Life Is you run) | The words in the search box, which start as the thing's make and model, to the Internet Archive. Nothing else about the thing. See [Find the owner's manual](home.html#find-the-owners-manual) |
| The weather (on a Life Is you run) | The town you type, then the place you pick, rounded to about half a mile |
| A recipe from a website | A request for that one page |
| Car recall checks | The make, model and year of each car, to the U.S. traffic safety agency (NHTSA) |
| An AI assistant | Your question, only when you ask it, to the model at the address you give. You ask in the Ask box on Home or with the chat button at the top of every other page, and Settings can turn the button off. The camera button in the search window takes a photo, with or without an AI. Each answer says **From your records** or **General idea**, and says when only part of a long list was looked at. Life Is reads its words on this device first, and a receipt, recipe or note it can tell goes nowhere. If it cannot tell what the photo is, you are asked, and the photo goes alone to that model (none of your records) only if you tap **Ask my AI what it is** or **Price sign or item**. A price sign or item is offered for your Wanted list. **Hide AI** in Settings hides every sign of AI and keeps the setup. It can look things up in the parts you allow, and it adds, changes or removes something only when you tap **Yes**. Everything that uses the AI carries a small AI mark |
| Reminders by ntfy, browser push or email (on a Life Is you run) | Each morning's reminder, to the ntfy server you choose, your browser maker's push service, or your own mail account. See [Upkeep](upkeep.html#how-you-are-told) |
| Your own mail account (on a Life Is you run) | Only between Life Is and your mail provider |
| Calendar links you follow (on a Life Is you run) | A request for the calendar, about once an hour |
| Photos from Immich, and media and book servers (on a Life Is you run) | Only to the servers you name, with the key you give. Life Is only reads, and changes nothing there |
| Film and show look-ups from TMDB (on a Life Is you run) | The title you type, with your own key |
| A personal key, for Siri Shortcuts (on a Life Is you run) | Nothing. A key only lets your own phone ask your own Life Is for a few things, with the key. Life Is sends nothing anywhere because of one. See [Siri and Shortcuts](siri.html) |
| Use Life Is from your AI app (on a Life Is you run) | Only when your AI app asks: what is in the sections you checked for that connection, to the company that makes the app (Anthropic, for Claude). See [Use Life Is from your AI app](ai-app.html) |
| A second backup copy (on a Life Is you run) | Everything, as one backup file locked with your passphrase, to the one place you chose. See below |
| Single sign-on (on a Life Is you run) | Only while someone signs in with it: the one-time code from that sign-in, Life Is's client ID and secret, and its web address, to the sign-in provider the admin chose. See [Get started](getting-started.html#single-sign-on) |
| Reading your bank | Only on a Life Is you run, and only when you press Read now. Your setup token once, then a read-only request for the accounts you chose. Nothing of yours is sent. See [Reading your bank](bank-reading.html) |

One more thing reaches outside in the Android app, and it is not Life Is's doing. The app from Google Play is built with Google's own code for the purchase and for the phone's built-in AI. That code tells Google how it is running, by itself, and there is no switch for it. Your records are not part of what it sends. The [privacy policy](../privacy) says what it sends. A Life Is you run has none of that code.

All the others are in **Settings**, under **Connections**, **AI** and **Your own tools**, and on one page of their own, below. The phone app can also show its own morning reminders, made on the phone, with nothing sent. The [privacy policy](../privacy) has the full list.

## What this app sends

**What this app sends** lists every outside connection Life Is can make, on or off, each with its own sentence and a link to its switch. It only reads. Open it from **Settings**, under **Connections**, from the privacy check-up below, or by searching Settings.

At the bottom, **Check for yourself** says how to see for yourself, so you do not have to take the page's word for it. There is one version for a Life Is you run (look at the page's requests in your browser, at your router, or block the computer's outside access and see that what you wrote still works) and one for the phone app (look at what the app uses the network for in the phone's own settings, or try airplane mode).

## The privacy check-up

In **Settings**, choose **Privacy check-up: what could other people see?** It lists, each with a link to the switch that changes it:

- what a guest sees (the House Manual link, and whether it includes pets),
- what the other people who sign in see (shared lists, spending categories, private things, trips),
- what shows when the app is left open, and how soon it signs out,
- what reminders show on a locked phone, by each way they go,
- which outside connections are on, with what each sends.

The page only reads. Nothing changes until you use a link.

## A link to your busy times

On a Life Is you run, **Settings › Calendars › A link to your busy times** makes a link for someone who is planning around you. The page behind it shows blocks of busy and free time for the next four weeks, taken from your calendar, and nothing else: no titles, names, places, notes or kinds. Anyone with the link can open it, with no sign-in. Pick **It works for** a day up to 3 months, choose **Make the link**, and **Copy the link**. **See what they'll see** opens it. **Turn it off** ends it at once.

## Personal keys

A personal key lets one shortcut on your phone, like Siri, read or add a few things in your Life Is without signing in. Keys are **off until you make one** (Settings, Account & sign-in, Personal keys), work only on a Life Is you run, and are shown once: Life Is keeps only a scrambled form. Each key does only what you checked, sees only what you can see, and never reaches guns or ammunition, measures, hidden gifts, money or mail. You can turn a key off or delete it at any time, and it stops working at once. Life Is keeps the name, the list of what it may do and the last day it was used, and nothing else about its use. Keys are not in your export. See [Siri and Shortcuts](siri.html).

## Use Life Is from your AI app

This lets an AI app you use, such as Claude, read the parts you check, and add, change or remove things only with the boxes for those checked. What it removes goes to your trash for 30 days, and the person in charge sees it on Home. It is **off until the person in charge turns it on** (Settings, AI), and works only on a Life Is someone hosts. It sends something only when the AI app asks: what is in the checked sections goes to the company that makes the app, through its servers, and that company's privacy policy covers the rest. It never reaches guns or ammunition, measures, gifts, passwords and keys, the house manual or mail. To stop it, cut off a connection, or have the person in charge turn it off, and it stops at once. The connections and the log are kept in Life Is, with the rest of your data. They are not in the download of everything. See [Use Life Is from your AI app](ai-app.html).

## Keeping a copy

**In the phone app:** Settings › Your data makes a backup file, locked with a passphrase you choose. Keep it wherever you like. Life Is makes no copies of itself anywhere.

**A backup every week, by itself:** about a week after you start using Life Is on a phone that keeps everything on the phone, and once something is saved, Home shows one card, **Back up your data**, once. **Yes, turn on weekly backups** asks for a passphrase (the same step as below), then **Save a copy somewhere else** opens the phone's share sheet so you pick where the locked file goes. Life Is sends it nowhere itself, and it can't be opened without your passphrase. **No thanks** ends it, and it never shows if weekly backups are already on. You can also turn it on yourself, in the same place and choose a passphrase once. The phone remembers it, locked away. Each week Life Is makes a fresh backup and puts it in the phone's Documents, in a folder called Life Is, keeping the newest two. These stay on the phone, so save a copy somewhere else now and then: one tap, nothing to type. On a new phone, choose **I have a backup** on the first screen. Before an app update changes what the phone holds, one more copy is made beside them, named life-is-before-update.

**Let this phone's own backup carry it (Android):** a checkbox under weekly backups, off unless you check it. When it is on, the phone's own backup (Google's, on an Android phone, if backup is on in the phone's settings) takes your newest weekly backup to your own account there and brings it back to a new phone. That one locked file is all it takes, and Life Is itself still sends nothing. On the new phone, the first screen finds it and asks only for your passphrase. A backup over 24 MB is too large to be carried; the app says so.

**On an iPhone or iPad** there is no such checkbox. If iCloud Backup is on, or you back up to a computer, Apple's own backup takes everything Life Is keeps there, locked, and your weekly backups, which are kept in the app's own storage. A new device may not be able to open it from there, so don't count on that alone: keep your passphrase and save a copy somewhere else too. To leave Life Is out of iCloud, turn it off in the device's iCloud settings, under Backups. Life Is itself sends nothing.

**A second copy, off the computer:** on a Life Is you run, the person in charge can turn on **A second backup copy** in **Settings › Your data**. It sends a copy of everything once a night, locked with a passphrase you choose, to a WebDAV folder you name (your own Nextcloud, say: an address, a user name and an app password) or to a folder on a second drive of the same computer, if whoever set the computer up allowed one. Choose **Turn on**, then **Send a copy now** to try it. The newest three copies are kept there and older ones are removed. The card says when the last one went, or that it did not work, and a failure is also in the person in charge's morning reminder. **Change it** edits the place or the passphrase, and **Turn it off** stops it. Nobody can open a copy without the passphrase, and nobody can recover it for you, so write it down. Whoever runs the folder can see that a file arrived, and how large it is.

**On a computer you run:** copy the data folder and the keys folder you chose when you [set it up](getting-started.html#run-it-on-your-own-computer). Keep both together: one is no use without the other. Life Is also saves a copy of the database by itself before every upgrade.

## Taking it with you

**Export everything** (Settings › Your data, under Import and export) makes one zip of it all. When Life Is is in Spanish, the README.txt inside the zip is in Spanish too (Russian and Turkish get English there); file names and spreadsheet headings stay the same, and bringing it back in works the same. Recipes export as a zip on their own. The home inventory prints or saves as a PDF. A backup holds everything. Wishlists are in it as `wishlists.csv`: who each gift is for, the item, the price, the store, the day its sale ends and who added it. A wish for you is never in your own download, so a gift stays a surprise. Wishlists are not brought in again. Car recall look-ups are not in the download, because they are copied from the safety agency and read again the next time you check (a recall you dismissed will show again).

**Letterboxd, in and out.** On the Lists tab, **From Letterboxd** brings in the zip from Letterboxd's Export your data: watched days, watchlist, lists, half-star ratings and reviews. The files are read here, you see the counts first, and nothing is kept until you say so. Reading the same download again adds nothing. Any list can also be saved as a CSV that Letterboxd's importer takes (**Make a Letterboxd file**). Neither way sends anything to Letterboxd: you carry the file yourself. Your ratings are in the download of everything too. [Films, music and books](collection.html#letterboxd) has the details.

**Bring in from MealBoard.** On the recipes page, choose **More**, then **Import one**, then **Many, from another app** and pick the MealBoard export zip. The file is read on your own device, and you see what it holds first: recipes, days of meals, your own meal names, saved weeks, aisles and names offered while you type. Nothing is kept until you choose **Import**. Bringing the same file in again adds nothing. [The kitchen](kitchen.html#recipes) says what is brought across. Without the file, **From MealBoard** under **More**, then **Import one**, takes recipes and the shopping list pasted from MealBoard's emails or messages.

**Bring in from HomeBox.** Under **Things from HomeBox**, choose **Bring in from HomeBox**, and pick the CSV that HomeBox exports. You see the kinds, places and tags first, and nothing is kept until you say so. Bringing in the same file again adds nothing. [Your home](home.html#bringing-in-from-homebox) says what is brought across.

## Sharing inside a household

See [Get started](getting-started.html). Nothing is seen by anyone else unless it is shared.

**Measures are yours alone.** The numbers you keep on the Measures chip of Routines can never be shared. They are in your own download of everything, and nobody else's.

## The privacy policy

It is short: [read it](../privacy).
