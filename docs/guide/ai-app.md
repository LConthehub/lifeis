---
title: Use Life Is from your AI app (MCP server)
blurb: Life Is has a built-in MCP server. Connect Claude to the Life Is you host, pick what it may see, and ask about meals, groceries, things and plans.
---
# Use Life Is from your AI app

This lets an AI app you already use, such as Claude, look at parts of your Life Is and add, change or remove things when you ask it to. It is off until the person in charge turns it on, and you choose what each connection may see.

This is not the built-in assistant in Settings. That one sits inside Life Is and uses the same tools, but it only suggests a change, and you tap **Yes** for each one. This one lets your own AI app come in from outside. Life Is needs no key from you for it. If you know the term, this is an MCP server (Model Context Protocol), built in to the Life Is you host. The AI app uses your own plan with its company.

## What you need

- **A Life Is someone hosts, at an https web address the internet can reach.** It does not work in the phone app while it keeps everything on the phone, because there is no server for the AI app to reach. It does not work on an address that only works on a home network. Life Is never opens anything up to the internet by itself. If your Life Is is not reachable yet, [On your phone](phone.html#reaching-a-life-is-at-home) shows ways to do that.
- **An AI app that can add a custom connector.** Only Claude has been tested. Other apps that use the same open connector standard should work, but they have not been tested.

**Only use the phone app?** Two things work there with any AI app that can read a request and write an answer: [dinners for the days you have open](kitchen.html#the-week) and [a list of what's on a shelf](home.html#list-what-s-on-a-shelf-with-your-ai-app). You share a request and paste the answer back. Nothing connects to Life Is.

## Turn it on

1. The person in charge opens **Settings**, then **AI**, and taps **Use Life Is from your AI app** to open it.
2. They turn it on for the household. Nothing is shared yet. It only lets each person make their own connection.

Settings shows a reason if your address cannot work, such as an address that is not https.

## Connect Claude

Each person connects their own.

1. In **Settings**, then **AI**, copy the address shown under **Use Life Is from your AI app**. It ends in `/mcp`.
2. In Claude, add a custom connector and paste that address.
3. Claude sends you to Life Is. Sign in to Life Is if it asks.
4. Give the connection a name, like `Claude on my iPad`.
5. Check what it may see. Everything starts unchecked.
6. Check **It may add things** only if you want that. The box under it, **It may move pantry items to the trash**, then shows checked. Uncheck it if you don't want that.
7. Choose **Allow**. Choose **Don't allow** to say no.

The page tells you what will be sent, and to whom, before you choose.

## Things to ask

[Things to ask](../things-to-ask) has 20 requests to copy, such as a photo of a shelf, food to use up, a family recipe card or a grocery receipt. Each one says which boxes it needs, and some only look.

## Plan a week of meals

The [Meal plan prompt builder](../meal-prompt) writes the request for you. Tap the days, the meals, how many people each meal is for, how much time you have and any food needs. Copy the prompt and paste it into Claude. It needs the meals, recipes and pantry sections checked, and **It may add things** to put the plan on your calendar.

## Add the weekly meal planner to Claude

This is optional. A skill is a page of instructions Claude follows, so you don't have to paste a long request each time. With this one, you can say "plan our dinners this week" and Claude looks at your pantry, your recipes and what is already planned. Then it shows you a plan and a shopping list. It is told to add them only after you say yes.

It needs Kitchen and **It may add things** checked. With Calendar checked too, it can plan something quick for a busy night.

1. Download [the meal planner skill](../skills/life-is-plan-the-week.zip). Leave it as a zip file.
2. On a computer, open Claude on the web. In its settings, turn on **Create and edit files**. Claude needs that on to use any skill.
3. In Claude, open **Customize**, then **Skills**, and choose to upload a skill. Pick the zip file. Claude moves its menus around, so it may be under **Plugins** instead.
4. Start a new chat and ask it to plan your week.

**Tell it about allergies every time.** Your allergy settings in Life Is are not shared with an AI app. Check the labels yourself.

The file holds only instructions, and nothing about you. It gives Claude no more reach than the boxes you checked. To stop using it, remove it in Claude.

## What it can read

Only the sections you check for that connection, and only what you can see yourself:

- **Kitchen:** the grocery list, the week's meals, the pantry, and recipes. A recipe the household starred as a go-to says so, and the app can list just those, so it can find your staple meals. Your own personal stars are never shown.
- **Calendar:** events and plans coming up, or any stretch of past days when you ask it to look back. Meals, chores and project dates show there only when their own section is checked too. It never reads the note on an event.
- **Things:** what you own and where it is, and the places you keep things in.
- **Projects:** your projects, with their steps, notes, what they use, what they cost, and the captions of their pictures. Never the pictures. If Things is checked too, it also sees where each thing a project uses is kept.
- **Lists:** your lists of films, shows, books and music.
- **Money:** your spending, a month at a time, and your budget for each category. This one carries its own warning on the page.
- **Wishlist:** the wishlists of the people in your household, with price, link and note. A wish someone put on your own list as a gift for you is never shown.
- **Jottings:** your own private jottings. This one carries its own warning on the page too.

What it reads now carries the id Life Is gives each thing, so it can name the exact one to change or remove.

It can also read **your trash**: what you deleted in the last 30 days, only from the sections you checked. It never lists a gun or ammunition, a recipe from a book, or spending for a gift.

## What it can add

Only when you check **It may add things** and also check the section it belongs to:

- A line on the grocery list (Kitchen).
- A calendar event (Calendar), on a day to come or one that has passed. It can come with a note, such as where the lights are kept. Life Is keeps the note for you and never reads it back to your AI app. It can be one that repeats every week, every two weeks or every month.
- A reminder (Calendar).
- A title on a list (Lists).
- A meal on the meal plan (Kitchen). It names the day and the meal (breakfast, lunch, dinner, a snack, any time, or one of your own meal names), and either one of your saved recipes or plain words, like "Tacos". The same meal already planned that day is left alone. Nothing is cooked, and your pantry and grocery list stay as they are.
- A new recipe (Kitchen), with its ingredients, steps, servings, times, tags and the web address it came from, if it knows them. A recipe with the same name already saved is left alone.
- A thing you own, with where it is (Things).
- A place to keep things in (Things): a room, or a spot inside one, such as "Bedroom" and then "Desk". A place you already have is never added twice, whatever its capitals. A thing can only go in a place that exists, so your AI app adds a missing place first. You rename, move or remove a place yourself, in the list of places.
- A project (Projects), with its steps, what it uses and what it should cost, or more of these on a project you already have. See **Set up a repair** below.
- A note on a project (Projects). The words go under the notes that are already there, with the day. Nothing is replaced.
- A jotting (Jottings).
- Spending, with the amount, day and what it was for (Money).
- More of something in the pantry, with an amount if it knows one (Kitchen). Something already there gets more, and a new one is made. It can give a use-by day and a place. A food that already has a use-by day keeps the earlier one, and one that is kept somewhere stays there.

To change a planned meal or a saved recipe, see **Change and remove almost anything** below.

## Bring something back

Ask your AI app to bring back something you deleted, such as "bring back the recipe I deleted yesterday". With **It may add things** checked, it finds it in your trash and puts it back whole, the way **Bring back** does in Settings under **Your data**. It can only bring back what it can see in the trash. If something can't come back, it says why.

Each grocery line, event, reminder, title, meal and recipe it adds is marked "Added by" and the connection's name. The pantry has no place for that mark, so a pantry add shows only in the log.

## Set up a repair

Your AI app can set up a whole repair for you, such as a lawn mower tune-up, a leaky faucet or a bike. Check **Things**, **Projects** and **It may add things** for the connection. Then ask it, in your own words.

When it connects, Life Is tells it how to go about it:

1. It looks at what you already own, and where you keep it, before it says to buy something.
2. It asks for what it needs to know, such as the make, model and year.
3. It makes one project with the steps in order, the tools and parts it uses, and what you still have to pay for.
4. It is told never to guess a size, an amount or a torque, and to say in the notes where each one came from. Check them yourself before you start. An AI app can still be wrong.

A tool or part you own is linked to the project, so the project shows where it is. Something you still have to get goes on by name. When you have it, your AI app can add it to your things and link it.

With **It may change things** checked as well, it can check off a step when you say it is done, change a step or move it, and change what the project uses or a cost you planned.

It never marks a cost paid, and it never changes or removes a paid one, because that is in your spending too. You do that on the project's own page.

## Remove pantry items

Under **It may add things** is one more box, **It may move pantry items to the trash**. It is checked when you connect, and you can uncheck it then or later. With it, and with Kitchen checked, your AI app can take an item out of your pantry, with all its batches.

It finds an item by the id Life Is gives it, or by its exact name. If a name is only part of an item's name ("milk" for "Milk chocolate"), or fits more than one item, nothing is removed and it asks you which one. Life Is marks removing so your AI app can ask you first. Whether it asks is up to that app.

A removed item goes to your trash, in Settings under **Your data**. It waits there for 30 days, and **Bring back** puts it back as it was. After 30 days it is deleted for good. Your AI app never deletes anything for good.

## What it can change

This has its own box, **It may change pantry amounts**. It needs Kitchen checked too. Then it can set how much of one thing in the pantry there is, or mark it used up. Used up means the amount goes to 0 and the item stays in your pantry. It cannot make a new item this way, and it changes nothing else. Checking **It may add things** does not turn this on. **It may change things**, below, covers it too.

## Change and remove almost anything

Two more boxes, both off when you connect. You turn them on in Settings, under **Use Life Is from your AI app**, with **Change** on that connection. Each also needs the section checked.

**It may change things** lets your AI app:

- Change a calendar event or reminder: its name, day, last day or time. It can add words under the note, and never replaces or reads what is there.
- Change a planned meal, or move it to another day or meal.
- Change a recipe: its name, ingredients, steps, servings, times or tags.
- Change a thing you own, or where it is.
- Change a project, or mark it done. Check off, change or move its steps, and change what it uses and the costs you planned.
- Mark a title on a list watched, read or played.
- Change a jotting, or check it off.
- Change a line of spending.
- Change a pantry amount, and check off a grocery line.

**It may remove things (to the trash)** lets it remove events, reminders, planned meals, recipes, things you own, projects or parts of one, titles on a list, jottings and spending. It covers grocery lines and pantry items too.

It finds each one by the id Life Is gives it, never by a name. Life Is marks removing so your AI app can ask you first, but whether it asks is up to that app. It should only remove something you asked it to. What it removes goes to your trash, in Settings under **Your data**, for 30 days, and **Bring back** puts it back. It never deletes anything for good, and it never takes a wish off a list.

**The person in charge is told.** When an AI app or the built-in assistant moves something to the trash, Home shows the person in charge an **AI removals** line under **Don't forget** for a week, saying who it was for and how many. It does not say what was removed.

Reminders have no done mark, so it can change or remove a reminder but not check one off.

## Check off and remove grocery lines

This has its own box, **It may check off and remove grocery lines**. It needs Kitchen checked too. **It may change things** also covers checking off, and **It may remove things (to the trash)** also covers removing. Then your AI app can:

- **Check off** a grocery line, as if you bought it. It changes nothing in your pantry. It can also **uncheck** a line, so it goes back to still to buy.
- **Remove** a grocery line. It goes to your trash for 30 days, where you can bring it back.

It finds a line by the id Life Is gives it. For checking off, it may also use the name. If a name fits more than one line, nothing changes and it asks you which one. It removes a line only by id, never by a name.

Checking off happens at once. Life Is marks removing so your AI app can ask you first. Many apps show a button to allow or refuse. Whatever happens, the log shows it.

It never removes anything without its box checked, and what it removes always goes to your trash first.

## Add to and change the wishlist

This has its own box, **It may add to and change the wishlist**. It is off when you connect, and you turn it on in Settings, under **Use Life Is from your AI app**, with **Change** on that connection. It needs Wishlist checked too, and **It may add things** does not turn it on. Then your AI app can:

- **Add** a wish to someone's list: what it is, who it is for, and, if it knows them, the price, a link and a note. The note ends with "Added by" and the connection's name.
- **Change** a wish: its name, link, note, price or who it is for. Only what it sends changes.
- **Mark** a wish **got**, or put it back as not got yet. The wish stays on the list.

It never takes a wish off a list. Only you can do that, on the Groceries page.

A wish meant as a gift for you stays hidden from you, and so from your AI app. It cannot read one, change one, mark one got, or put one on your own list. It is told "not found", the same as for a wish that was never there.

The log shows each wish it adds, and **Undo** takes that wish off again if it is still there. Changes and got marks are in the log without an Undo.

## What it never reaches

Whatever you check, it never reaches guns and ammunition, measures, gifts (including a wish meant as a gift for you), passwords and keys, the house manual, or mail. Other calendars you follow show only as "busy".

## The log, and undo

Under **Use Life Is from your AI app** in Settings, the log lists what each connection read, added and changed (including checked off and removed grocery lines, and removed pantry items), with the date. It shows the newest 100 lines and keeps them for 90 days. Next to a grocery line, event, reminder, title, meal, recipe or wish it added, **Undo** takes it out again, if it is still there. A meal you already cooked stays. A recipe stays while a planned or cooked meal uses it, so undo the meals first. Pantry adds, pantry changes, and checking off or removing have no Undo in the log. Uncheck a line in the grocery list, bring a removed line or pantry item back from the trash, and fix an amount in the pantry by hand.

## Change it or cut it off

- **Change a connection:** rename it, or check and uncheck sections and the boxes for adding things, moving pantry items to the trash, changing pantry amounts, changing things, removing things to the trash, checking off and removing grocery lines, and adding to and changing the wishlist. It takes effect at once.
- **Cut it off:** it stops working at once. The log keeps its name, so you can still see what it did.
- **The household switch:** when the person in charge turns it off, every connection ends at once. Nobody's AI app can reach Life Is until it is turned on and people connect again.
- **Not used for 90 days:** a connection ends by itself. Each connection shows the day it will end if it is not used again.
- **Who sees what:** you see only your own connections and log.

Each person may have up to 10 live connections.

## What is sent, and to whom

Only when your AI app asks, what Life Is holds in the sections checked for that connection goes to the company that makes the app (Anthropic, for Claude), through that company's servers. That company's own privacy policy covers what it does with it. Nothing is sent at any other time. See the [privacy policy](../privacy#use-life-is-from-your-ai-app-only-on-a-life-is-you-host).

## For people who run their own Life Is

Requests come from the AI company's servers, not from the person's device. So the address must be reachable from the internet. These paths must be reachable: `/mcp`, `/connect`, `/oauth/` and `/.well-known/`. Everything else can stay closed. Anthropic publishes the address range its requests come from, and a reverse proxy can allow just that range for those paths.
