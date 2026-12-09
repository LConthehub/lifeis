---
title: Troubleshooting
blurb: When something does not open, scan or arrive.
---
# Troubleshooting

## Life Is does not open

- **On a computer you run:** is Docker running? Open a terminal in the folder with your `docker-compose.yml` and run `docker compose ps`. Start it with `docker compose up -d`.
- **After a restart of the computer:** Docker Desktop may need opening before Life Is comes back.
- **From another device:** a Life Is set to answer "this computer only" will not answer your phone. See [Get started](getting-started.html#run-it-on-your-own-computer).

## The phone app says it couldn't open what's kept on the phone

Choose **Try again**. If it still will not open, **Start fresh on this phone** makes a new, empty Life Is and leaves the old file on the phone. Then bring a backup back with **I have a backup**. See [On your phone](phone.html#if-the-phone-can-t-open-its-data).

## I cannot make the first account

The first account can only be made from your home network: on the computer Life Is runs on, at `http://localhost:8020` (or the port you chose), or from another computer at home. Not through a web address. That is deliberate: otherwise whoever found the address first could make themselves the admin.

Behind a proxy of your own (Caddy, Nginx Proxy Manager), name it in the `TRUSTED_PROXY` setting, and a computer at home can make the first account through it.

## I forgot my password

Nobody can reset it for you. That is deliberate: there is no back door, for you or for anyone else. Keep your password somewhere safe, such as a password manager. If someone else in your Life Is forgets theirs, the admin can add them again as a new person.

## The camera will not scan

- In a browser the camera works only over **https**, or on the computer itself.
- Allow the camera for the site in your browser's settings.
- Typing the number under the barcode always works.

## A barcode was not found

Look-ups are off until you turn them on. When they are on and still find nothing, the catalog does not know that barcode: type the name, and Life Is keeps the barcode for next time. Numbers that stores print themselves, on things they weigh or label, mean nothing anywhere else and are not looked up.

## A reminder did not arrive

- Reminders go only on days there is something to say.
- Use **Send one now** under Settings › Reminders to test each way.
- Browser reminders need Life Is opened over https, and the browser allowed to show notifications.

See [Upkeep](upkeep.html#how-you-are-told).

## It was signed out

Life Is signs out after a while unused. Change how long under **Settings › Account & sign-in**.

## Everyone is told to wait after wrong passwords

Life Is slows down anyone who guesses wrong again and again. If a web server such as Caddy sits in front of Life Is, every visitor looks the same unless you name that server. Set `TRUSTED_PROXY` to its address in the setup file next to your `docker-compose.yml`, for example `TRUSTED_PROXY=172.18.0.2`, then start Life Is again. To find the address, run `docker network inspect` on the network both share and look for the web server's address. Several addresses go in one line, separated by commas. Leave it empty if nothing sits in front of Life Is.

## Something else

Write to hello@lifeis.living, or ask on [r/lifeisliving](https://www.reddit.com/r/lifeisliving/).
