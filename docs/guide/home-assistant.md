---
title: Home Assistant
blurb: Show chores due, the grocery list and low pantry foods on your Home Assistant dashboard, with an API key.
---
# Home Assistant

The Life Is integration shows three things from your own Life Is on your Home Assistant dashboard: chores due today or late, how much is left on the grocery list, and the pantry foods running low. It reads with an **API key** you make in Life Is. It changes nothing in Life Is.

## What you need

- **A Life Is you run.** API keys work only on a Life Is on your own computer or server, not in the phone app while it keeps everything on the phone.
- **Home Assistant that can reach your Life Is.** On the same home network is fine. The address can start with `https://` or `http://`.
- **HACS** in Home Assistant, to add the integration. HACS has its own steps to set it up.

## What is read, and where it goes

Every 5 minutes, Home Assistant asks your Life Is for your chores, your grocery list and your pantry, with your key. Life Is sends those answers to your Home Assistant and nowhere else. The integration keeps only the counts and names it shows: chores due and who does them, what is left to buy, and the foods running low.

Bills and renewals are never counted, and no amounts are shown. Life Is takes every amount of money out of what a key reads anyway.

## Make a key

1. In Life Is, open **Settings**, then **Connections**, then tap **API keys** to open it.
2. Choose **Make an API key**.
3. Name it for where it lives, like `Home Assistant`.
4. Under what it may reach, set **Chores and upkeep**, **Grocery list and shopping** and **Pantry** to **Read**. Leave everything else at **No**. You can leave out any of the three; its sensor is then left out too.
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

The lists are in each sensor's `items` attribute, for cards and automations. A food counts as low only when it has a low amount set in Life Is (on the food's pantry line).

## Get alerts instead of waiting

The sensors above are checked every 5 minutes. For an alert the moment something comes due, use a Life Is **webhook**. Life Is sends a short message to your Home Assistant, and an automation reacts. Webhooks work only on a Life Is you run.

1. In Home Assistant, make an automation with the trigger **Webhook**. Copy its address (it ends in `/api/webhook/` and a name you pick). Leave **Allow external** off if your Life Is is on the same network.
2. In Life Is, open **Settings**, then **Connections**, then **Webhooks**, and choose **Make a webhook**. Paste the address. Pick **Chores and upkeep** for chores, **Pantry** for low foods, or both.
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

- **"Couldn't reach Life Is at that address"**: open the address in a browser on the same network as Home Assistant. If Life Is runs in Docker next to Home Assistant, use the computer's address, not `localhost`.
- **"Life Is didn't take that key"**: copy the key again, whole. In Life Is, check the key is turned on.
- **A sensor shows as unavailable**: the key no longer reaches that part. In Life Is, choose **Change** on the key and set the part back to **Read**.
- **The counts are a few minutes behind**: Home Assistant asks every 5 minutes. To see a change now, run the `homeassistant.update_entity` action on one of the sensors.
