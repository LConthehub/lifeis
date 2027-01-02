---
title: Home Assistant
blurb: Show chores due, the grocery list, low pantry foods and your calendar in Home Assistant, and add to the grocery list by voice, with an API key.
---
# Home Assistant

The Life Is integration shows four things from your own Life Is on your Home Assistant dashboard: chores due today or late, how much is left on the grocery list, the pantry foods running low, and your calendar's events and reminders. It can also check movies out and in by title, with Assist. It also gives you the grocery list as a **to-do list**, so you can add, check off and remove items from Home Assistant. It uses an **API key** you make in Life Is. It only reads, unless you give the key **Change** on the grocery list or on Media.

## What you need

- **A Life Is you run.** API keys work only on a Life Is on your own server, not in the phone app while it keeps everything on the phone.
- **Home Assistant that can reach your Life Is.** On the same home network is fine. The address can start with `https://` or `http://`.
- **HACS** in Home Assistant, to add the integration. HACS has its own steps to set it up.

## What is read, and where it goes

Every 5 minutes, Home Assistant asks your Life Is for your chores, your grocery list, your pantry and the next two weeks of your calendar, with your key. Life Is sends those answers to your Home Assistant and nowhere else. The integration keeps only the counts and names it shows: chores due and who does them, what is left to buy, the foods running low, and your events and reminders.

Bills and renewals are never counted, and no amounts are shown. Life Is takes every amount of money out of what a key reads anyway.

## Make a key

1. In Life Is, open **Settings**, then **Your own tools**, then tap **API keys** to open it.
2. Choose **Make an API key**.
3. Name it for where it lives, like `Home Assistant`.
4. Under what it may reach, set **Chores and upkeep**, **Grocery list and shopping** and **Pantry** to **Read**. Leave everything else at **No**. You can leave out any of the three; its sensor is then left out too.
   To add, check off and remove grocery items from Home Assistant, set **Grocery list and shopping** to **Change** instead of Read.
   To check movies out and in, set **Media** to **Change** (see [Movies by voice](#movies-by-voice)).
   To show your events and reminders, set **Calendar** to **Read** (see [Your calendar](#your-calendar)).
5. Type your password and choose **Make the key**.
6. Copy the key. **Life Is shows it once.** If you lose it, make a new key and delete the old one.

A key nobody uses for a year stops by itself. Home Assistant uses it every few minutes, so it keeps working. If you turn the key off or delete it, Home Assistant asks you for a new one.

## Add the integration

This is the address HACS needs:

```
https://github.com/LConthehub/lifeis
```

1. In Home Assistant, open **HACS**, then the menu in the top corner, then **Custom repositories**.
2. Paste the address above and pick **Integration** as the type.
3. Find **Life Is** in HACS and download it. Restart Home Assistant when it asks.
4. Open **Settings**, then **Devices & services**, then **Add integration**, and pick **Life Is**.
5. Type the address you open Life Is at, and paste the key.

## What you get

| Name | Shows | The list behind it |
|---|---|---|
| Chores due | How many chores are due today or late | Each chore, when it was due ("Today" or "Was due Nov 17"), and who does it |
| Grocery list | How many things are left to buy | What is left to buy |
| Pantry running low | How many foods are at or under their low amount | The foods running low |
| Pantry needs restocking | On when any food is running low | The foods running low |
| Grocery list (to-do list) | The items on the list, checked ones as done | Add, check off, uncheck and remove, with Change on the key |
| Movies checked out | How many copies are out | Each title, who has it, and since when. Titles marked grown-ups only are counted, not named (needs Read on Media) |
| Calendar | On while an event is going on | Your events and reminders, on a calendar card (needs Read on Calendar) |
| Today on the calendar | How many events and reminders are today | Each one's name and time ("All day" or "2:30 PM") (needs Read on Calendar) |

The lists are in each sensor's `items` attribute, for cards and automations. A food counts as low only when it has a low amount set in Life Is (on the food's pantry line).

## The grocery to-do list

The **Grocery list** to-do list shows every item on your Life Is grocery list. Items you checked off in Life Is show as done, and an amount shows under the name. Find it on the **To-do** page in Home Assistant, or on a to-do list card.

With **Change** on the key's grocery list, you can:

- add an item (type "2 lb rice" and Life Is reads the amount),
- check an item off, or put it back,
- remove an item. Life Is keeps it in the trash for a while.

Checking an item off in Home Assistant does what it does in Life Is: if the food is kept in your pantry, it is added there. Putting an item back does not take it out of the pantry again.

Items can't be renamed from Home Assistant. Remove the item and add it again.

**With Assist** you can say, "Add milk to the grocery list". Assist needs the list to be exposed to it: in Home Assistant, open **Settings**, then **Voice assistants**, then **Expose**, and turn on **Grocery list**.

**Changes need Change on the key.** With only Read, the list shows and the add, check and remove controls are left out. If a change is refused anyway, for example after you took Change off the key, Home Assistant says the key can only read the grocery list, and nothing changes. In Life Is, open **Settings**, **Your own tools**, **API keys**, and set **Grocery list and shopping** to **Change**. Home Assistant notices within 5 minutes. To check, it asks Life Is to check off a grocery line that never exists. Nothing is changed by that.

## Your calendar

With **Read** on **Calendar**, Home Assistant shows the events and reminders you see in Life Is. That includes the events other adults at home put on the calendar, so one key is enough for the household. Anyone who can see the dashboard can see them.

- The **Calendar** works with Home Assistant's calendar card and the **Calendar** page. It shows any month you open, read from Life Is when you open it.
- **Today on the calendar** counts today's events and reminders. Its `items` attribute lists each one's `title` and `when` ("All day", "7:15 AM", or "Starts at 6:00 PM" on the first day of one that runs for several days), for a card or an automation.
- An event marked **Only me** in Life Is is left out, because a dashboard may be seen by the whole household.
- A timed event shows as one hour long, because Life Is keeps only when it starts. Times are shown in your Home Assistant's time zone.
- Birthdays and other yearly dates show every year.
- A date that repeats every week, every two weeks or every month shows each time it falls.
- Meals, chores and plans are not added to this calendar.

The calendar only reads. Add, change or remove events in Life Is.

Already using the integration? Update it, set **Calendar** to **Read** on your key, then remove Life Is from Home Assistant's **Devices & services** and add it again. It looks at what a key can reach only when it is added.

## Movies by voice

If your family borrows movies from the shelf, Home Assistant can check them out and in. See [Films, music and books](collection.html#checking-out-and-the-log). Give the key **Change** on **Media**. Add **Read** on Media for the **Movies checked out** sensor, which shows how many copies are out. Its `items` attribute lists each title, who has it, and since when. A title marked **Grown-ups only** is counted but never named, because a dashboard may be seen by kids. The sensor shows a `grown_ups` attribute such as "1 grown-ups title" instead. Checking a grown-ups only title out to a child is refused with "That one is for grown-ups."

Two actions are added. Both find the movie by its title, and both work with only **Change** on Media:

| Action | What you give it | What it does |
|---|---|---|
| `lifeis.check_out` | `title` and `person` | Checks the movie out. A name from your household is linked to that person. If a title has more than one copy, the first on the shelf goes. |
| `lifeis.check_in` | `title` | Puts it back on the shelf. It looks only at movies that are checked out. |

If nothing fits, or more than one title fits, nothing changes and Home Assistant says so. Assist can read it out: "Found Moana and Moana 2. Which one?" A title called exactly what you said is taken over longer names that contain it, so "Moana" is Moana, not Moana 2. A key without Change on Media is told so, in words that name the setting.

To use it with **Assist**, make an automation with a sentence trigger. In **Settings**, **Automations & scenes**, make a new automation, open the menu, choose **Edit in YAML**, and paste:

```yaml
alias: Check out a movie
triggers:
  - trigger: conversation
    command:
      - "check out {title} to {person}"
      - "check {title} out to {person}"
actions:
  - action: lifeis.check_out
    data:
      title: "{{ trigger.slots.title }}"
      person: "{{ trigger.slots.person }}"
    response_variable: result
  - set_conversation_response: "{{ result.message }}"
```

If the action can't go ahead, Assist says why instead, for example "Found Moana and Moana 2. Which one?" To check a movie in, make a second automation with the sentence `check in {title}` that calls `lifeis.check_in` with only the `title`. Home Assistant versions before 2024.10 name the settings `trigger:` and `action:` instead of `triggers:` and `actions:`.

Home Assistant sends the title and the name to your own Life Is, and nowhere else.

## Get alerts instead of waiting

The sensors above are checked every 5 minutes. For an alert the moment something comes due, use a Life Is **webhook**. Life Is sends a short message to your Home Assistant, and an automation reacts. Webhooks work only on a Life Is you run.

1. In Home Assistant, make an automation with the trigger **Webhook**. Copy its address (it ends in `/api/webhook/` and a name you pick). Leave **Allow external** off if your Life Is is on the same network.
2. In Life Is, open **Settings**, then **Your own tools**, then **Webhooks**, and choose **Make a webhook**. Paste the address. Pick **Chores and upkeep** for chores, **Pantry** for low foods, or both.
3. Choose **Send a test** to check it arrives.

Three alerts come from this, each sent once:

| Event | When | What it says |
|---|---|---|
| `chores.due` | A chore comes due | Its name, number and the day it is due |
| `chores.late` | A chore is past its day | The same |
| `pantry.low` | A food drops to its low amount or under | Its name, number, how much is left and its low amount |

A food is told again only after it was back over its low amount. Bills and renewals are never sent, and no money is ever in a message. Other changes (a grocery line added, say) also send a short message, without names. Life Is sends messages only to the addresses you make a webhook for, and says so on that page.

In the automation, use `{{ trigger.json.event }}` and `{{ trigger.json.name }}` to write the alert. Each message is signed with the webhook's secret in the `X-LifeIs-Signature` header; Home Assistant's webhook trigger does not check it, so keep the address private.

## If something goes wrong

- **"Couldn't reach Life Is at that address"**: open the address in a browser on the same network as Home Assistant. If Life Is runs in Docker next to Home Assistant, use the server's address, not `localhost`.
- **"Life Is didn't take that key"**: copy the key again, whole. In Life Is, check the key is turned on.
- **"The key can only read the grocery list"**: the key has Read, not Change, on the grocery list. Set it to **Change** in Life Is.
- **A sensor shows as unavailable**: the key no longer reaches that part. In Life Is, choose **Change** on the key and set the part back to **Read**.
- **The counts are a few minutes behind**: Home Assistant asks every 5 minutes. To see a change now, run the `homeassistant.update_entity` action on one of the sensors.
