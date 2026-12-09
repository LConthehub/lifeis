"""One alert: on when any pantry food is running low. Handy for a dashboard badge or an automation."""

from __future__ import annotations

from typing import Any

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import PART_PANTRY
from .coordinator import LifeIsConfigEntry, LifeIsCoordinator
from .entity import LifeIsEntity

PARALLEL_UPDATES = 0


async def async_setup_entry(hass: HomeAssistant, entry: LifeIsConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    if PART_PANTRY in coordinator.parts:
        async_add_entities([PantryRunningLow(coordinator)])


class PantryRunningLow(LifeIsEntity, BinarySensorEntity):
    part = PART_PANTRY
    _attr_icon = "mdi:basket-unfilled"

    def __init__(self, coordinator: LifeIsCoordinator) -> None:
        super().__init__(coordinator, "pantry_running_low")

    @property
    def is_on(self) -> bool | None:
        low = self.coordinator.data.pantry_low
        return None if low is None else len(low) > 0

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"items": self.coordinator.data.pantry_low or []}
