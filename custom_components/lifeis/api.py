"""Talks to a Life Is server with a person's API key. It reads, and changes only the grocery list, and only when asked."""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any
from urllib.parse import urlencode

import aiohttp

from .const import CALENDAR_DAYS, PART_CALENDAR, PART_PATHS

TIMEOUT = aiohttp.ClientTimeout(total=20)


class LifeIsError(Exception):
    """Something went wrong talking to Life Is."""


class LifeIsCannotConnect(LifeIsError):
    """Life Is did not answer, or answered with something that is not Life Is."""


class LifeIsBadKey(LifeIsError):
    """The key is wrong, turned off, deleted or unused for a year."""


class LifeIsNoReach(LifeIsError):
    """The key works but was not given this part of Life Is."""


class LifeIsReadOnly(LifeIsError):
    """The key may read this part but was not given Change on it."""


class LifeIsGone(LifeIsError):
    """The item is not on the list anymore."""


class LifeIsConflict(LifeIsError):
    """Life Is would not do it, and said why in words for a person (a movie already with someone else)."""


async def _detail(resp: aiohttp.ClientResponse) -> str:
    """The sentence Life Is gave with a refusal, or nothing."""
    try:
        return str((await resp.json(content_type=None)).get("detail", ""))
    except (aiohttp.ClientError, ValueError, AttributeError):
        return ""


class LifeIsClient:
    """A small reader for the Life Is API."""

    def __init__(self, session: aiohttp.ClientSession, url: str, key: str) -> None:
        self._session = session
        self._url = url.rstrip("/")
        self._key = key

    async def read_part(self, part: str, today: date | None = None) -> Any:
        """Reads one part (chores, groceries, pantry, media or calendar) and returns what Life Is sent.

        The calendar is read from `today` (the server's own day when not given) for CALENDAR_DAYS days.
        """
        if part == PART_CALENDAR:
            return await self.events(today or date.today(), CALENDAR_DAYS)
        return await self._get(PART_PATHS[part])

    async def events(self, start: date, days: int) -> Any:
        """The events and reminders on the calendar from `start`, for 1 to 62 days, each once."""
        # A Life Is from before Dec 2026 has no such address: its calendar is then out of reach, like a part the key lacks.
        return await self._get(PART_PATHS[PART_CALENDAR] + "?" + urlencode({"start": start.isoformat(), "days": int(days)}), missing_is_no_reach=True)

    async def can_change_groceries(self) -> bool:
        """Whether the key has Change on groceries.

        Life Is has no call that lists a key's grants, so this asks to tick off grocery line 0, which never exists.
        A key with only Read is refused with a 403 before anything happens. A key with Change gets "not here" (404).
        Nothing is changed either way.
        """
        try:
            await self._send("POST", "/api/kitchen/grocery/0/tick", {"done": False})
        except LifeIsReadOnly:
            return False
        except LifeIsGone:
            return True
        return True

    async def find_titles(self, words: str) -> list[dict[str, Any]]:
        """The titles in the collection that match some words (the title, who made it, or a genre)."""
        found = await self._get("/api/media?" + urlencode({"q": words}))
        return [t for t in found if isinstance(t, dict)] if isinstance(found, list) else []

    async def get_title(self, title_id: int) -> dict[str, Any]:
        """One title, with its copies and who has each."""
        return await self._get(f"/api/media/{int(title_id)}")

    async def check_out(self, copy_id: int, person: str) -> None:
        """Checks a copy out to a person. Life Is links the name to someone in the household when it is one."""
        await self._send("POST", f"/api/media/copies/{int(copy_id)}/check-out", {"to": person}, media=True)

    async def check_in(self, copy_id: int) -> None:
        """Puts a copy back on the shelf."""
        await self._send("POST", f"/api/media/copies/{int(copy_id)}/check-in", media=True)

    async def add_grocery(self, label: str) -> None:
        """Adds a line to the grocery list. Life Is reads amounts typed into the name, like "2 lb rice"."""
        await self._send("POST", "/api/kitchen/grocery", {"label": label})

    async def tick_grocery(self, item_id: int, done: bool) -> None:
        """Checks a line off, or puts it back. Life Is puts checked foods in the pantry, as it does in its own pages."""
        await self._send("POST", f"/api/kitchen/grocery/{int(item_id)}/tick", {"done": done})

    async def delete_grocery(self, item_id: int) -> None:
        """Removes a line. Life Is keeps it in the trash for a while."""
        await self._send("DELETE", f"/api/kitchen/grocery/{int(item_id)}")

    async def _send(self, method: str, path: str, body: dict[str, Any] | None = None, media: bool = False) -> None:
        try:
            async with self._session.request(
                method,
                self._url + path,
                json=body,
                headers={"Authorization": f"Bearer {self._key}", "Accept": "application/json"},
                timeout=TIMEOUT,
                allow_redirects=False,
            ) as resp:
                if resp.status == 401:
                    raise LifeIsBadKey
                if resp.status == 403:
                    # For media, tell "can't reach it at all" from "may only read it" by what Life Is says.
                    if media and "can't reach" in await _detail(resp):
                        raise LifeIsNoReach
                    raise LifeIsReadOnly
                if resp.status == 404:
                    raise LifeIsGone
                if resp.status == 409 and media:
                    raise LifeIsConflict(await _detail(resp))
                if resp.status == 429:
                    raise LifeIsCannotConnect("Life Is asked to slow down")
                if resp.status not in (200, 201, 204):
                    raise LifeIsCannotConnect(f"Life Is answered {resp.status}")
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise LifeIsCannotConnect(str(err)) from err

    async def _get(self, path: str, missing_is_no_reach: bool = False) -> Any:
        try:
            async with self._session.get(
                self._url + path,
                headers={"Authorization": f"Bearer {self._key}", "Accept": "application/json"},
                timeout=TIMEOUT,
                allow_redirects=False,
            ) as resp:
                if resp.status == 401:
                    raise LifeIsBadKey
                if resp.status == 403 or (resp.status == 404 and missing_is_no_reach):
                    raise LifeIsNoReach
                if resp.status == 429:
                    raise LifeIsCannotConnect("Life Is asked to slow down")
                if resp.status != 200:
                    raise LifeIsCannotConnect(f"Life Is answered {resp.status}")
                if "json" not in resp.headers.get("Content-Type", ""):
                    raise LifeIsCannotConnect("That address did not answer like Life Is")
                return await resp.json()
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise LifeIsCannotConnect(str(err)) from err
