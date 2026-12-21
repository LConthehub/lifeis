"""What 'Download diagnostics' shares, with the key and address taken out."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.const import CONF_API_KEY, CONF_URL
from homeassistant.core import HomeAssistant

from .coordinator import LifeIsConfigEntry


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: LifeIsConfigEntry) -> dict[str, Any]:
    data = entry.runtime_data.data
    return {
        # The key and the server's address stay out: this file is often posted when asking for help.
        "entry": async_redact_data(dict(entry.data), {CONF_API_KEY, CONF_URL}),
        # Counts only: the names of chores, foods and events stay out of a file that may be shared for help.
        "counts": {
            "chores_due": None if data.chores is None else len(data.chores),
            "grocery_list": None if data.groceries is None else len(data.groceries),
            "pantry_low": None if data.pantry_low is None else len(data.pantry_low),
            "movies_out": None if data.movies_out is None else len(data.movies_out),
            "events_coming": None if data.events is None else len(data.events),
        },
        "reached": sorted(data.reached),
        "last_update_success": entry.runtime_data.last_update_success,
    }
