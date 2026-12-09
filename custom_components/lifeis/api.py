"""Reads a Life Is server with a person's API key. It only reads: it never changes anything."""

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


class LifeIsClient:
    """A small reader for the Life Is API."""

    def __init__(self, session: aiohttp.ClientSession, url: str, key: str) -> None:
        self._session = session
        self._url = url.rstrip("/")
        self._key = key

    async def read_part(self, part: str) -> Any:
        """Reads one part (chores, groceries or pantry) and returns what Life Is sent."""
        return await self._get(PART_PATHS[part])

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
