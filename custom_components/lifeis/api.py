"""Talks to a Life Is server with a person's API key. It reads, and changes only the grocery list, and only when asked."""

from __future__ import annotations

import asyncio
from typing import Any

import aiohttp

from .const import PART_PATHS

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


class LifeIsClient:
    """A small reader for the Life Is API."""

    def __init__(self, session: aiohttp.ClientSession, url: str, key: str) -> None:
        self._session = session
        self._url = url.rstrip("/")
        self._key = key

    async def read_part(self, part: str) -> Any:
        """Reads one part (chores, groceries or pantry) and returns what Life Is sent."""
        return await self._get(PART_PATHS[part])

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

    async def add_grocery(self, label: str) -> None:
        """Adds a line to the grocery list. Life Is reads amounts typed into the name, like "2 lb rice"."""
        await self._send("POST", "/api/kitchen/grocery", {"label": label})

    async def tick_grocery(self, item_id: int, done: bool) -> None:
        """Checks a line off, or puts it back. Life Is puts checked foods in the pantry, as it does in its own pages."""
        await self._send("POST", f"/api/kitchen/grocery/{int(item_id)}/tick", {"done": done})

    async def delete_grocery(self, item_id: int) -> None:
        """Removes a line. Life Is keeps it in the trash for a while."""
        await self._send("DELETE", f"/api/kitchen/grocery/{int(item_id)}")

    async def _send(self, method: str, path: str, body: dict[str, Any] | None = None) -> None:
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
                    raise LifeIsReadOnly
                if resp.status == 404:
                    raise LifeIsGone
                if resp.status == 429:
                    raise LifeIsCannotConnect("Life Is asked to slow down")
                if resp.status not in (200, 201, 204):
                    raise LifeIsCannotConnect(f"Life Is answered {resp.status}")
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise LifeIsCannotConnect(str(err)) from err

    async def _get(self, path: str) -> Any:
        try:
            async with self._session.get(
                self._url + path,
                headers={"Authorization": f"Bearer {self._key}", "Accept": "application/json"},
                timeout=TIMEOUT,
                allow_redirects=False,
            ) as resp:
                if resp.status == 401:
                    raise LifeIsBadKey
                if resp.status == 403:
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
