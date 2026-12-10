"""Two services for movies on the shelf: lifeis.check_out (title, person) and lifeis.check_in (title).

They find the movie by its title. When no title fits, or more than one does, they stop and say which ones fit, in words
Assist can read out ("Found Moana and Moana 2. Which one?"). They need a key with Change on Media.
"""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv

from .api import LifeIsBadKey, LifeIsConflict, LifeIsError, LifeIsGone, LifeIsNoReach, LifeIsReadOnly
from .const import DOMAIN
from .coordinator import LifeIsCoordinator

SERVICE_CHECK_OUT = "check_out"
SERVICE_CHECK_IN = "check_in"
SHOWN = 5

CHECK_OUT_SCHEMA = vol.Schema({vol.Required("title"): cv.string, vol.Required("person"): cv.string})
CHECK_IN_SCHEMA = vol.Schema({vol.Required("title"): cv.string})


def words(text: str) -> str:
    """Case, punctuation and spacing don't matter when titles are compared."""
    return " ".join(re.sub(r"[\W_]+", " ", text.casefold()).split())


def names(titles: list[dict[str, Any]]) -> str:
    """'Moana and Moana 2', or 'A, B and C'. A year is added only to tell two of the same name apart."""
    same = [words(t["title"]) for t in titles]
    labels = [f"{t['title']} ({t['year']})" if same.count(words(t["title"])) > 1 and t.get("year") else t["title"] for t in titles]
    shown = labels[:SHOWN]
    if len(labels) > SHOWN:
        return ", ".join(shown) + f" and {len(labels) - SHOWN} more"
    return shown[0] if len(shown) == 1 else ", ".join(shown[:-1]) + " and " + shown[-1]


def choose(query: str, titles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The titles that fit what was said. One title that is called exactly that wins over longer names that contain it."""
    said = words(query)
    exact = [t for t in titles if words(t["title"]) == said]
    if len(exact) == 1:
        return exact
    return exact or [t for t in titles if said and said in words(t["title"])]


def _coordinator(hass: HomeAssistant) -> LifeIsCoordinator:
    for entry in hass.config_entries.async_entries(DOMAIN):
        if entry.state is ConfigEntryState.LOADED:
            return entry.runtime_data
    raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_life_is")


async def _titles(coordinator: LifeIsCoordinator, query: str) -> list[dict[str, Any]]:
    """What the collection holds that fits the words. If the whole phrase finds nothing, its longest word is tried."""
    found = choose(query, await coordinator.client.find_titles(query))
    if not found:
        longest = max(query.split(), key=len, default="")
        if longest and longest != query:
            found = choose(query, await coordinator.client.find_titles(longest))
    return found


def _refused(err: LifeIsError) -> HomeAssistantError:
    """Life Is's reason, in plain words."""
    if isinstance(err, LifeIsReadOnly):
        return ServiceValidationError(translation_domain=DOMAIN, translation_key="media_needs_change")
    if isinstance(err, LifeIsNoReach):
        return ServiceValidationError(translation_domain=DOMAIN, translation_key="media_no_reach")
    if isinstance(err, LifeIsBadKey):
        return HomeAssistantError(translation_domain=DOMAIN, translation_key="key_stopped")
    if isinstance(err, LifeIsConflict):
        return ServiceValidationError(translation_domain=DOMAIN, translation_key="said", translation_placeholders={"message": str(err)})
    if isinstance(err, LifeIsGone):
        return ServiceValidationError(translation_domain=DOMAIN, translation_key="copy_gone")
    return HomeAssistantError(translation_domain=DOMAIN, translation_key="cannot_reach", translation_placeholders={"error": str(err)})


def async_register_services(hass: HomeAssistant) -> None:
    async def check_out(call: ServiceCall) -> dict[str, str]:
        coordinator = _coordinator(hass)
        title, person = call.data["title"].strip(), call.data["person"].strip()
        if not person:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_person")
        try:
            fits = await _titles(coordinator, title)
            if not fits:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_match", translation_placeholders={"title": title})
            if len(fits) > 1:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="many", translation_placeholders={"names": names(fits)})
            movie = await coordinator.client.get_title(fits[0]["id"])
            shelf = [c for c in movie["copies"] if not c.get("lent_to")]
            if not shelf:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="already_out",
                                             translation_placeholders={"title": movie["title"], "person": movie["copies"][0]["lent_to"]})
            await coordinator.client.check_out(shelf[0]["id"], person)
        except LifeIsError as err:
            raise _refused(err) from err
        await coordinator.async_refresh()
        return {"message": f"{movie['title']} is checked out to {person}."}

    async def check_in(call: ServiceCall) -> dict[str, str]:
        coordinator = _coordinator(hass)
        title = call.data["title"].strip()
        try:
            fits = await _titles(coordinator, title)
            out = [t for t in fits if t.get("lent_to")]
            if not fits:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_match", translation_placeholders={"title": title})
            if not out and len(fits) > 1:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="none_out", translation_placeholders={"names": names(fits)})
            if not out:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_out", translation_placeholders={"title": fits[0]["title"]})
            if len(out) > 1:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="many", translation_placeholders={"names": names(out)})
            movie = await coordinator.client.get_title(out[0]["id"])
            for copy in movie["copies"]:
                if copy.get("lent_to"):
                    await coordinator.client.check_in(copy["id"])
        except LifeIsError as err:
            raise _refused(err) from err
        await coordinator.async_refresh()
        return {"message": f"{movie['title']} is back on the shelf."}

    hass.services.async_register(DOMAIN, SERVICE_CHECK_OUT, check_out, schema=CHECK_OUT_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, SERVICE_CHECK_IN, check_in, schema=CHECK_IN_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
