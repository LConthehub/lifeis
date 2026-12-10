"""Asks Life Is every few minutes and turns what it sends into the few numbers the sensors show."""

from __future__ import annotations

from dataclasses import dataclass, field
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import LifeIsBadKey, LifeIsClient, LifeIsError, LifeIsNoReach
from .const import CHORE_KINDS, CONF_PARTS, DOMAIN, PART_CHORES, PART_GROCERIES, PART_MEDIA, PART_PANTRY, SCAN_INTERVAL

_LOGGER = logging.getLogger(__name__)

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

type LifeIsConfigEntry = ConfigEntry[LifeIsCoordinator]


@dataclass
class LifeIsData:
    """What the sensors show. None means the key can't reach that part right now."""

    chores: list[dict[str, Any]] | None = None
    groceries: list[str] | None = None
    grocery_items: list[dict[str, Any]] | None = None
    can_change_groceries: bool = False
    pantry_low: list[str] | None = None
    movies_out: list[dict[str, Any]] | None = None
    # How many copies that are out are of titles marked "grown-ups only". Their names are never kept, because a dashboard may be seen by kids.
    movies_hidden: int = 0
    reached: set[str] = field(default_factory=set)


def short_day(day: str) -> str:
    """'2026-11-17' as 'Nov 17'."""
    try:
        _, month, date = day.split("-")
        return f"{MONTHS[int(month) - 1]} {int(date)}"
    except (ValueError, IndexError):
        return day


def chores_due(jobs: Any) -> list[dict[str, Any]]:
    """The chores due today or late, late ones first, as Life Is words them ('Was due Nov 17')."""
    if not isinstance(jobs, list):
        raise UpdateFailed("Life Is sent chores in a shape this integration doesn't know")
    out = []
    for job in jobs:
        if not isinstance(job, dict) or job.get("kind") not in CHORE_KINDS:
            continue
        due = job.get("due") or {}
        state = due.get("state")
        if state not in ("overdue", "due"):
            continue
        next_day = due.get("next_day")
        if state == "due":
            when = "Today"
        elif next_day:
            when = f"Was due {short_day(next_day)}"
        else:
            when = "Due now"
        who = (job.get("assigned_to") or job.get("member") or {}).get("name")
        out.append({"name": job.get("name", ""), "due": when, "who": who, "late": state == "overdue"})
    out.sort(key=lambda c: (not c["late"], c["name"].lower()))
    return out


def groceries_left(items: Any) -> list[str]:
    """What is still to buy: the lines not yet checked off."""
    if not isinstance(items, list):
        raise UpdateFailed("Life Is sent the grocery list in a shape this integration doesn't know")
    return [item.get("label", "") for item in items if isinstance(item, dict) and not item.get("done")]


def grocery_items(items: Any) -> list[dict[str, Any]]:
    """Every line on the grocery list, checked or not, with the amount Life Is shows for it."""
    if not isinstance(items, list):
        raise UpdateFailed("Life Is sent the grocery list in a shape this integration doesn't know")
    return [
        {"id": item["id"], "label": str(item.get("label", "")), "amount": str(item.get("amount") or ""), "done": bool(item.get("done"))}
        for item in items
        if isinstance(item, dict) and isinstance(item.get("id"), int)
    ]


def movies_out(groups: Any) -> tuple[list[dict[str, Any]], int]:
    """Every copy that is checked out, as the title, who has it, and since when, by person.

    A copy of a title marked "grown-ups only" is only counted, never named (and neither is who has it): a dashboard may be seen by kids.
    """
    if not isinstance(groups, list):
        raise UpdateFailed("Life Is sent the checked out list in a shape this integration doesn't know")
    out = []
    hidden = 0
    for group in groups:
        if not isinstance(group, dict):
            continue
        for item in group.get("items") or []:
            if item.get("grown_ups"):
                hidden += 1
                continue
            out.append({"title": str(item.get("title", "")), "person": str(group.get("person", "")),
                        "since": item.get("since"), "format": item.get("format")})
    return out, hidden


def pantry_low(pantry: Any) -> list[str]:
    """The foods running low (at or under the low amount set on them in Life Is)."""
    if not isinstance(pantry, dict) or not isinstance(pantry.get("low"), list):
        raise UpdateFailed("Life Is sent the pantry in a shape this integration doesn't know")
    return sorted((str(name) for name in pantry["low"]), key=str.lower)


class LifeIsCoordinator(DataUpdateCoordinator[LifeIsData]):
    """One reader per Life Is key."""

    config_entry: LifeIsConfigEntry

    def __init__(self, hass: HomeAssistant, entry: LifeIsConfigEntry, client: LifeIsClient) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=SCAN_INTERVAL)
        self.client = client
        self.parts: list[str] = list(entry.data[CONF_PARTS])

    async def _async_update_data(self) -> LifeIsData:
        data = LifeIsData()
        for part in self.parts:
            try:
                raw = await self.client.read_part(part)
            except LifeIsBadKey as err:
                raise ConfigEntryAuthFailed("The Life Is key isn't working. It may be off, deleted or unused for a year.") from err
            except LifeIsNoReach:
                # The key was changed in Life Is and no longer reaches this part. Its sensor shows as unavailable.
                _LOGGER.warning("The Life Is key can no longer read %s. Check what it reaches in Life Is, Settings, API keys.", part)
                continue
            except LifeIsError as err:
                raise UpdateFailed(f"Couldn't reach Life Is: {err}") from err
            if part == PART_CHORES:
                data.chores = chores_due(raw)
            elif part == PART_GROCERIES:
                data.groceries = groceries_left(raw)
                data.grocery_items = grocery_items(raw)
                try:
                    data.can_change_groceries = await self.client.can_change_groceries()
                except LifeIsBadKey as err:
                    raise ConfigEntryAuthFailed("The Life Is key isn't working. It may be off, deleted or unused for a year.") from err
                except LifeIsError as err:
                    raise UpdateFailed(f"Couldn't reach Life Is: {err}") from err
            elif part == PART_PANTRY:
                data.pantry_low = pantry_low(raw)
            elif part == PART_MEDIA:
                data.movies_out, data.movies_hidden = movies_out(raw)
            data.reached.add(part)
        return data
