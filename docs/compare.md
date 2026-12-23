# Life Is next to other apps

Life Is is one app for food, the things you own, upkeep, money and plans. Other apps do one part of that, some of them very well. This page says what each one is, where its data lives, what it costs, and who should pick it instead of Life Is.

Everything about the other apps comes from each app's own site, checked on Nov 24, 2026. Where a site did not say, this page says that too. Prices and features change, so check the app's site before you decide.

## What Life Is is

- **Where data lives:** on your phone, or on a computer you run at home. It is encrypted. There is no Life Is cloud, so nobody else holds a copy.
- **Price:** free on your own computer, with every part included. The phone app keeps the kitchen by hand free for good (up to 25 recipes). Cooking mode, printing, scanning, prices, plan 2 weeks, belongings, upkeep, projects, calendar and money are free for 14 days. One payment of $14.99 through Google Play, for that phone, keeps them and adds more recipes and color themes. No subscription.
- **Platforms:** any web browser (including on an iPhone, through a Life Is you run), and an Android app on Google Play. There is no iPhone app yet.
- **AI:** optional, and off until you set it up. Bring your own: a local AI or a cloud model of your choice. No AI costs are built into the price, and there are no ads, ever.
- **What it covers:** recipes kept as you wrote them, the week's meals (with a two-week dinner plan from your pantry), a grocery list that knows your pantry and what things cost, and allergy word checks on recipes and labels; things and places with receipts and warranties, QR stickers for shelves, upkeep, chores, routines and workouts, pets, a House Manual; a monthly budget; a calendar, projects, plans, holidays and trips; medicines, caring for a parent, a garden; books, films, music and games. On a Life Is you run: sign-ins for kids and helpers, a family screen for a shared tablet or computer, and Home Assistant.

## HomeBox

A self-hosted inventory for the home. Items sit in locations with tags and custom fields, with photos, documents, warranties, purchase details and maintenance. It runs as a Docker container and the pages work on phones and tablets. The data is a SQLite database on your server. Its pages did not state a price. The project accepts donations and lists hosted options.

- **Choose HomeBox if** all you want is a home inventory, kept on your own server, from a project that does only that.
- **Choose Life Is if** you want the inventory to connect to recipes, upkeep, projects and the calendar, or you want it on a phone with no server. Life Is can bring in a HomeBox CSV export.
- **Where Life Is lacks:** HomeBox is a focused tool with a community around it. Life Is is newer and does not have that history.

Checked: the project's page at https://github.com/sysadminsmedia/homebox

## Grocy

A self-hosted "groceries and household management" tool. It tracks food stock, makes shopping lists from minimum amounts, plans meals from recipes, and tracks chores, tasks, equipment and batteries. It reads barcodes, has a REST API, and runs in a browser, as a Windows program, in Docker or as a Home Assistant add-on. It is open source and asks only for donations. Data lives on the server you run.

- **Choose Grocy if** you want the most detailed food stock tracking, with minimum amounts, due dates and an API, and you are happy to run a server.
- **Choose Life Is if** you want food to sit beside the rest of the home (things, upkeep, money), and you want a phone app that works without any server.
- **Where Life Is lacks:** Grocy has a larger set of add-ons and community apps. Life Is has a REST API too, with API keys, and a Home Assistant integration (through HACS) that shows chores, the grocery list and low pantry foods. It can add, check off and remove grocery items, and check movies out and in, when you allow it.

Checked: https://grocy.info/

## Mealie

A self-hosted recipe manager and meal planner. It imports recipes from websites, plans breakfast, lunch, dinner and snacks on a calendar, builds shopping lists from recipes, shares recipes in groups, has a REST API and makes backups from its admin page. Data lives on your server, in SQLite by default, with PostgreSQL as an option. Its front page did not state a price. It names a hosted option from the same maker.

- **Choose Mealie if** recipes and meal plans are all you need, you cook for a group of people, and you want a polished recipe site on your own server.
- **Choose Life Is if** you also want the pantry, prices by store, and the rest of the home in the same place, or you want it on a phone with no server.
- **Where Life Is lacks:** Mealie has a longer record as a recipe site. Life Is can read recipes pasted as text or as recipe JSON.

Checked: https://mealie.io/

## Cozi

A free family organizer: a shared calendar color-coded by person, shopping and to-do lists that update live on everyone's phone, a meal planner and a recipe box. It runs on iPhone, Android and the web. The paid plans are Gold ($39 a year) and Max ($79 a year, with AI tools). Its page did not say where data is stored, only that the family shares one account and the content syncs to every phone.

- **Choose Cozi if** your main need is a family calendar and lists that everyone sees at once on their own phone, and a company-run service is fine with you.
- **Choose Life Is if** you want your household's records to stay on a device you control, with no ads and no subscription.
- **Where Life Is lacks:** Cozi has iPhone and Android apps today, shared live lists, and imports of school and sports schedules. Life Is has no iPhone app yet, and phone-only Life Is does not sync between family phones. To share, run Life Is on a home computer.

Checked: https://cozi.com/

## Paprika

A recipe manager for iPhone, iPad, Mac, Android and Windows. It saves recipes from websites, has a cooking mode with spoken steps, merges grocery lists and sorts them by aisle, and plans meals by day, week and month. Data syncs through Paprika's cloud, which is a Premium feature. The free version holds 50 recipes. Its page showed no dollar amounts: it says prices differ by region and show in your app store.

- **Choose Paprika if** you want a mature recipe app on every kind of device, with a spoken cooking mode, and cloud sync is fine.
- **Choose Life Is if** you want recipes kept word for word on your own device, with the pantry, prices and the week connected to them.
- **Where Life Is lacks:** Paprika works on iPhone, Mac and Windows as apps. Life Is has no spoken cooking mode and no iPhone app yet.

Checked: https://www.paprikaapp.com/

## Sortly

A cloud inventory service built for teams that track items and assets across locations. It scans barcodes and QR codes and prints labels, works offline on phones and syncs later, sends low stock and date alerts, and handles pick lists, stock counts and purchase orders. It has iOS and Android apps, a desktop app and a web sign-in. Plans listed on its pricing page: Free at $0, Advanced $24 a month, Ultra $74, Premium $149, and Enterprise by quote. The site marks those as discounted first-year prices. Its page did not say where data is stored.

- **Choose Sortly if** you run a shop, a crew or a small business and need purchase orders and many users on a paid service.
- **Choose Life Is if** you want a home inventory with receipts, warranties and shelf stickers, for a one-time price or free, kept on your own device.
- **Where Life Is lacks:** Life Is has no purchase orders, pick lists or business tools, and no iPhone app yet.

Checked: https://www.sortly.com/ and https://www.sortly.com/pricing/

## MealBoard

An app for saving recipes, planning meals and making shopping lists, which it calls an all-in-one kitchen app. Its site shows an App Store link for iPhone and iPad. Its site did not state a price or where data is stored.

- **Choose MealBoard if** you use an iPhone or iPad and want a kitchen app from the App Store. Its site says little more than that, so read it before you decide.
- **Choose Life Is if** you want recipes and the pantry connected to the rest of the home, and your data on your own device.
- **Where Life Is lacks:** MealBoard has an iPhone and iPad app. Life Is does not yet.

Checked: https://www.mealboard.com/

## iCollect Everything

An app for cataloging collections: movies, books, music, comics, games, action figures, wine, vinyl and more. It runs on iPhone, iPad, Android, Mac, Windows and the web, and syncs between devices. Its page did not say where data is stored or what it costs.

- **Choose iCollect Everything if** your main need is a catalog of collectibles of every kind, on many platforms, with sync.
- **Choose Life Is if** your collection is books, films, music and games, and you want it next to your other things, with who borrowed what, on your own device.
- **Where Life Is lacks:** iCollect covers many more kinds of collectibles from the start and has apps for more platforms. Life Is has no iPhone app and no Mac app yet. On those it runs in a browser, through a Life Is you run.

Checked: https://www.icollecteverything.com/

## Choose Life Is if

- You want your household's records on a device you control, with no ads and no subscription.
- You want food, the things you own, upkeep, money and plans in one place that knows how they connect.
- You are fine with a phone-only start, or with running a small program at home to share with the people you live with.

## Where Life Is is behind

- No iPhone app yet. An iPhone can use a Life Is you run, through the browser.
- No live sharing between phones unless you run Life Is on a computer at home.
- Newer than most of these apps, with fewer users and no add-on ecosystem.
- Fewer ways in for other programs than the older apps here. There are API keys, webhooks, a Home Assistant integration and a connector for AI apps, but no plugin system.

## How this was checked

Checked on Nov 24, 2026 against each app's own site:

- HomeBox: https://github.com/sysadminsmedia/homebox
- Grocy: https://grocy.info/
- Mealie: https://mealie.io/
- Cozi: https://cozi.com/
- Paprika: https://www.paprikaapp.com/
- Sortly: https://www.sortly.com/ and https://www.sortly.com/pricing/
- MealBoard: https://www.mealboard.com/
- iCollect Everything: https://www.icollecteverything.com/

Each line about Life Is is true of the app as built today. If something here is wrong, write to hello@lifeis.living and it will be fixed.
