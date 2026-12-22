"""Counts for a dashboard: chores due today or late, groceries still to buy, pantry foods running low, movies checked out,
and what is on the calendar today."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorEntityDescription, SensorStateClass
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util

from .const import PART_CALENDAR, PART_CHORES, PART_GROCERIES, PART_MEDIA, PART_PANTRY
from .coordinator import LifeIsConfigEntry, LifeIsCoordinator, LifeIsData, events_on
from .entity import LifeIsEntity

PARALLEL_UPDATES = 0


@dataclass(frozen=True, kw_only=True)
class LifeIsSensorDescription(SensorEntityDescription):
    part: str
    items: Callable[[LifeIsData], list[Any] | None]
    # How many more there are that are counted but not named (grown-ups-only titles).
    hidden: Callable[[LifeIsData], int] = lambda d: 0


SENSORS = (
    LifeIsSensorDescription(
        key="chores_due",
        part=PART_CHORES,
        icon="mdi:broom",
        native_unit_of_measurement="chores",
        state_class=SensorStateClass.MEASUREMENT,
        items=lambda d: d.chores,
    ),
    LifeIsSensorDescription(
        key="grocery_list",
        part=PART_GROCERIES,
        icon="mdi:cart",
        native_unit_of_measurement="items",
        state_class=SensorStateClass.MEASUREMENT,
        items=lambda d: d.groceries,
    ),
    LifeIsSensorDescription(
        key="pantry_low",
        part=PART_PANTRY,
        icon="mdi:food-variant",
        native_unit_of_measurement="items",
        state_class=SensorStateClass.MEASUREMENT,
        items=lambda d: d.pantry_low,
    ),
    LifeIsSensorDescription(
        key="movies_out",
        part=PART_MEDIA,
        icon="mdi:movie-open",
        native_unit_of_measurement="movies",
        state_class=SensorStateClass.MEASUREMENT,
        items=lambda d: d.movies_out,
        hidden=lambda d: d.movies_hidden,
    ),
    LifeIsSensorDescription(
        key="events_today",
        part=PART_CALENDAR,
        icon="mdi:calendar-today",
        native_unit_of_measurement="events",
        state_class=SensorStateClass.MEASUREMENT,
        items=lambda d: None if d.events is None else events_on(d.events, dt_util.now().date().isoformat()),
    ),
)


async def async_setup_entry(hass: HomeAssistant, entry: LifeIsConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    async_add_entities(LifeIsSensor(coordinator, d) for d in SENSORS if d.part in coordinator.parts)


class LifeIsSensor(LifeIsEntity, SensorEntity):
    """The count is the state. The list behind it is in the 'items' attribute, for cards and automations."""

    entity_description: LifeIsSensorDescription

    def __init__(self, coordinator: LifeIsCoordinator, description: LifeIsSensorDescription) -> None:
        self.entity_description = description
        self.part = description.part
        super().__init__(coordinator, description.key)

    @property
    def native_value(self) -> int | None:
        items = self.entity_description.items(self.coordinator.data)
        return None if items is None else len(items) + self.entity_description.hidden(self.coordinator.data)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        items = self.entity_description.items(self.coordinator.data)
        attributes: dict[str, Any] = {"items": items or []}
        hidden = self.entity_description.hidden(self.coordinator.data)
        if hidden:
            attributes["grown_ups"] = f"{hidden} grown-ups title" + ("" if hidden == 1 else "s")
        return attributes
