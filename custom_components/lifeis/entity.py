"""What every Life Is sensor shares: one device per Life Is key, named for the server."""

from __future__ import annotations

from homeassistant.const import CONF_URL
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import LifeIsCoordinator


class LifeIsEntity(CoordinatorEntity[LifeIsCoordinator]):
    """A sensor that reads one part of Life Is."""

    _attr_has_entity_name = True
    part: str

    def __init__(self, coordinator: LifeIsCoordinator, key: str) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name=entry.title,
            manufacturer="Life Is",
            entry_type=DeviceEntryType.SERVICE,
            configuration_url=entry.data[CONF_URL],
        )

    @property
    def available(self) -> bool:
        return super().available and self.part in self.coordinator.data.reached
