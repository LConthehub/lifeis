---
title: Films, music and books
blurb: Everything you own on every format, in one list. Shelves, servers, Kindle and the rest.
---
# Films, music and books

The **entertaining** section is what you own and what you have watched, read or heard. A title is the work itself. What you own of it is its copies: the paperback on the shelf, the audiobook on your server, the one on your Kindle. One book on three formats is one title with three copies.

## Adding

- **Scan the barcode.** A book's ISBN fills in its title and author. This looks it up outside, so it is off until you turn it on. On a Life Is you host, a film, album or game can be looked up too. In the phone app, type its title: the barcode is kept.
- **Type it.** A title is enough. What it is on can be any word: VHS, Vinyl, Kindle.
- **Say where it is kept.** In **Where it is**, type a few letters of a spot, or pick one used lately. You can add a spot while you add the book. See [Your home](home.html#places).

## A whole shelf at once

Tap **Add a whole shelf** at the top of Collection. Say where the shelf is, or name a new spot, then take a photo of the shelf. You check the list before anything is saved. Reading with the AI assistant needs a model that can look at pictures. **Read without AI** works without one, on titles that are easy to read. A shelf that already has things on it also has **Add from a photo**, on the Shelves view.

## Finding things by format

The entertaining section has two tabs: **Collection** and **Connections**. In the Collection, pick Books, Films, Shows or Music from **Show**, and a row of chips shows what you own it on, each with a count:

- **Books:** Print, eBooks, Audiobooks. A book on CD or tape counts as an audiobook.
- **Films and shows:** DVD, Blu-ray, 4K, Digital.
- **Music:** Vinyl, CD, Cassette, Digital.
- **Other** holds any format that fits none of those.

A chip only shows once you own something in it, and the row is left out when there would be only **All**. A title on two formats is under both chips.

## Shelves

The Collection has two views: **Titles** and **Shelves**. **Shelves** lists your copies by where they are kept, a shelf, a bin or a bag, in the order they sit. **Up** and **Down** change the order, **A to Z** shows one list, and a search says which shelf each match is on. **Add to this shelf** puts loose titles on a shelf. Shelves are for adults.

**Add from a photo.** On a shelf, **Add from a photo** reads a photo of the shelf, column by column, the way you would read a rack. There are two ways:

- **With your own AI model**, if you set up the assistant with a model that can look at pictures. Only the photo goes to that model, none of your records go with it, and it is not kept. The screen names the model and says whether it is on your own network or a cloud AI before you choose a photo.
- **Read without AI.** The photo stays on your device. It works best on spines that face front and are easy to read.

Then you check each spine: a match you can change or clear, ones to check, and new ones you can add with a type and format. Things lying across the top or in front go after the row. Nothing is saved until you tap **Save**.

## A library on your own server

Under **Connections**, connect a server you run and its library is brought in and kept in step:

- **Jellyfin** and **Emby** for films, shows and music.
- **Audiobookshelf** for audiobooks and eBooks. It asks for an API token.
- **Calibre** itself, through its Content server (Connect/share, then Start Content server). A username and password only if you set it to ask.
- **Calibre-Web** for eBooks. It asks for your username and password, and reads the catalog at `/opds`.
- **Kavita** for eBooks and comics. It asks for your API key.
- **Any other OPDS catalog** (Komga, COPS). Give the address of a list of books, not of a menu.

Life Is only reads from a server. The server itself is never changed. The sign-in is stored locked on your Life Is server and is never shown again. Each book keeps a link that opens it on its server.

If the server is on the same computer as Life Is, and Life Is runs in Docker, use `http://host.docker.internal` and the port, not `localhost`.

## Kindle, Apple Books and Google Play Books

These offer no way for another program to read your library, so Life Is cannot link to them as it does to a server. Two ways round it:

- **Import a list.** In the Collection, choose **More**, then **Import a list**. It takes the file Goodreads gives you (My Books, then Import and export), one from StoryGraph, any spreadsheet saved as CSV with a Title column, or plain lines such as `Dune by Frank Herbert`. You see what was found before anything is added. Books on a to-read shelf can become books you want. A book you already have is not added twice, so you can import the same list again later.
- **Keep a link on a copy.** Open the book in Kindle, Apple Books or Google Play Books, copy its address or use Share, and paste it into the copy. Life Is shows an **Open in Kindle** button. The link is only followed when you press it.

Nothing in a list is looked up or sent anywhere.

Life Is does not read books itself. It keeps track of them and opens them where they live.

## Your copies among your things

Printed books, discs, records and cartridges you own are things too. On the **Things** page, the **Collection** chip lists them as rows, with format, place and worth, and counts them in the totals. See [Your home](home.html#your-collection-among-your-things).

## Lists

The **Lists** tab holds lists of titles. A list can mix films, shows, music, books and games, in the order you choose (choose **Change order**, use the up and down buttons, then **Done**). Everyone has two lists that stay: **To watch, read or hear** and **Wanted**. Wanted is every title you marked as wanted. You can make more lists, such as "Rainy day" or "Gift ideas".

You can choose **Pick one I own** to add a title from your Collection. You can also type a title onto a list even if you do not own it: a name, what kind it is, and a year or note if you like. It is kept, and search finds it, but it is not counted in your Collection, its formats, the printable list or any totals until you add a copy. Each title has one main button, **Watched today** (or **Read today**, **Heard today**), and **More**. Under More are **I have it now**, which adds the copy, and **Take off**. On Wanted the main button is **I have it now**. Marking a title watched, read or heard takes it off To watch.

A list is only yours unless you choose **Share with the household**. Then it belongs to the household: everyone who signs in can see it, add titles, take any off, change the order and mark a title watched. That goes in their own log, and the title comes off the list for everyone. Only you can rename it, stop sharing it or delete it. Deleting a list never removes a title: ones you do not own stay in search and can go on another list. A list you do not share is not seen by anyone else, in search or in their downloads.

Lists and ratings are in the download of everything, and come back when you bring it in. Bringing the same file in twice adds nothing. Nothing on a list is sent anywhere.

## Ratings

Any title can have your own rating, from half a star to five stars, in half steps. Open the title and choose from **Your rating**. It is yours alone: nobody else sees it, not even on a list you share. The Collection can be sorted by **My rating, highest first**, and so can any list of yours (choose **Sort by my rating**). Titles you have not rated come last.

## Letterboxd

**Bringing in a Letterboxd download.** On Letterboxd, open Settings, then Data, and choose Export your data. On the **Lists** tab choose **From Letterboxd** and pick the zip you got (or its files one by one). The files are opened here, on your device or your own Life Is, and nothing is sent to Letterboxd or anywhere else. You see counts first, and nothing is kept until you choose **Bring it in**.

- Every film you watched becomes a title. You do not own them, so they are not counted in your Collection (see Lists above). Each entry in your diary becomes a day in that title's log.
- A film that Letterboxd says you watched, but that has no diary entry, gets one day: the day you logged it on Letterboxd.
- Your watchlist goes on **To watch, read or hear**. Each Letterboxd list becomes a list of the same name, in the same order.
- Star ratings are kept, half stars included. A review is kept word for word as the note of the day it was written for. A rating you already set here is not replaced.
- Bringing the same download in again adds nothing. A film is matched by its Letterboxd link, or else by its name and year.
- Posters and directors are not fetched. A film keeps its name, year and a link to it on Letterboxd.

**Making a file for Letterboxd.** Open any list and choose **Make a Letterboxd file**. Life Is saves a CSV with the title, year, director if known and, on your own lists, your rating, the days you watched it and your reviews. On Letterboxd, use its Import your data page (it has a help page called Importing your data) and choose the file. Only films go in it. If the list also holds shows, music, books or games, they are left out, and Life Is says how many. On a list someone else shared with you, only titles and years go in the file, never their ratings or days.

## Grown-ups only

Some titles are not for kids. On a title, check **Grown-ups only** in its form. Only adults can do this.

- **Several at once.** Tap **More**, then **Choose several**, on the Collection. Check the titles, then tap **Grown-ups only**. **Open to kids** takes the mark off.
- **What kids see.** A title marked grown-ups only is gone for a kid sign-in. It is not in the collection, search, a barcode scan, the Checked out list, who had what before, the counts, a list, or a Letterboxd file. It is not named anywhere else a kid can look.
- **No checking out to a kid.** Life Is will not check a grown-ups only copy out to a child in your household, or to a name typed for a kid sign-in. It says "That one is for grown-ups." This is true in the app, for an API key and by voice.
- **Copies already out.** Marking a title does not check its copies back in. The adult still sees them, with the mark. A kid can no longer see them.

## Checking out and the log

A copy can be checked out to someone, with the day. This is for the family's own shelf: a child borrows a movie for the TV in their room.

- **Checked out.** On the Collection, tap **Checked out**. It has a box for each person, with what they have, its format and when it is due. Each has **Back on the shelf**.
- **Check out a stack.** On that page, tap **Check out a stack**. Tap who is taking them (or **Someone else** and type a name), then scan one thing after another. Tap another name to change who is taking them.
  - A copy on the shelf is checked out to that person. A copy that is out, to anyone, comes back.
  - **Just scanned** lists each one, with **Undo** and **Change date**. Tap **Done** when you finish.
  - The camera acts once on each barcode, however long you hold it there. If you scanned one by mistake, tap **Undo**.
  - No camera? Type the number under the bars. A copy needs its barcode saved first (scan it, or type it in the copy's form).
  - If several copies share a barcode and are not alike, Life Is asks which one.
- **Check out one.** On a title's page, tap **Check out** by a copy, then tap a person.
- **Due dates.** A check out is due in 14 days. To change that number, tap **Change** under the list on the Checked out page. It counts from then on. To change one item's date, tap the item on the Checked out page, or **Change date** while scanning.
- **Who had it.** On a title's page, tap **Who had it** to see where each copy is now and who had it before, from which day to which. On the Checked out page, **Who had what before** shows all of it, by person. This list starts with what comes back or goes out from now on.
- **Reminders.** Something past its due date shows in your morning list: "Moana is with Sam, was due Dec 4". Something already out from before there were due dates still shows after a month.
- **Who can do it.** Adults can check a copy out to anyone. A kid sign-in can check out only to themself (**Check out to me**, or **Check out a stack**) and put back only what is with them. In the lists of who had what, a kid sees only their own turns. A kid cannot change dates, add, rate or remove anything, and never sees prices, purchase details or what a copy is worth.
- **The person picker.** Each person shows once. A household member who also signs in is one choice, not two. If a sign-in and a household member have the same name, you see the member.
- **Voice and scripts.** With Home Assistant, say "check out Moana to Sam". See [Home Assistant](home-assistant.html#movies-by-voice). An API key with **Change** on Media can check copies out and in and change a due date. A key cannot read who had what before.

The copy's own form still has **Lent to** and **Lent on**, for a correction or a date in the past.

Each time you watch, read or listen can go in the title's log, and a log line can belong to a project session: "listened while sewing".
