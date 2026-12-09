"""Life Is for Home Assistant: shows chores due, the grocery list and low pantry foods from your own Life Is.

It reads your Life Is with an API key you make in Life Is (Settings, API keys). It changes only the grocery list, and
only when the key has Change on groceries.
"""

from __future__ import annotations

from homeassistant.const import CONF_API_KEY, CONF_URL, CONF_VERIFY_SSL, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import LifeIsClient
from .coordinator import LifeIsConfigEntry, LifeIsCoordinator

PLATFORMS: list[Platform] = [Platform.BINARY_SENSOR, Platform.SENSOR, Platform.TODO]


async def async_setup_entry(hass: HomeAssistant, entry: LifeIsConfigEntry) -> bool:
    """Starts reading one Life Is."""
    session = async_get_clientsession(hass, verify_ssl=entry.data.get(CONF_VERIFY_SSL, True))
    client = LifeIsClient(session, entry.data[CONF_URL], entry.data[CONF_API_KEY])
    coordinator = LifeIsCoordinator(hass, entry, client)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: LifeIsConfigEntry) -> bool:
    """Stops reading it."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
