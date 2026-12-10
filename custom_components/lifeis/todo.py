"""The grocery list as a Home Assistant to-do list: add, check off, and remove, by hand or by voice with Assist."""

from __future__ import annotations

from homeassistant.components.todo import TodoItem, TodoItemStatus, TodoListEntity, TodoListEntityFeature
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .api import LifeIsBadKey, LifeIsError, LifeIsGone, LifeIsReadOnly
from .const import DOMAIN, PART_GROCERIES
from .coordinator import LifeIsConfigEntry, LifeIsCoordinator
from .entity import LifeIsEntity

PARALLEL_UPDATES = 1


async def async_setup_entry(hass: HomeAssistant, entry: LifeIsConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    if PART_GROCERIES in coordinator.parts:
        async_add_entities([GroceryTodoList(coordinator)])


class GroceryTodoList(LifeIsEntity, TodoListEntity):
    part = PART_GROCERIES

    def __init__(self, coordinator: LifeIsCoordinator) -> None:
        super().__init__(coordinator, "grocery_todo")

    @property
    def supported_features(self) -> TodoListEntityFeature:
        """Changes are offered only while the key has Change on groceries."""
        if not self.coordinator.data.can_change_groceries:
            return TodoListEntityFeature(0)
        return TodoListEntityFeature.CREATE_TODO_ITEM | TodoListEntityFeature.UPDATE_TODO_ITEM | TodoListEntityFeature.DELETE_TODO_ITEM

    @property
    def todo_items(self) -> list[TodoItem] | None:
        lines = self.coordinator.data.grocery_items
        if lines is None:
            return None
        return [
            TodoItem(
                uid=str(line["id"]),
                summary=line["label"],
                description=line["amount"] or None,
                status=TodoItemStatus.COMPLETED if line["done"] else TodoItemStatus.NEEDS_ACTION,
            )
            for line in lines
        ]

    async def async_create_todo_item(self, item: TodoItem) -> None:
        name = (item.summary or "").strip()
        if item.description:
            name = f"{item.description.strip()} {name}"
        await self._change(self.coordinator.client.add_grocery(name))

    async def async_update_todo_item(self, item: TodoItem) -> None:
        current = next((line for line in self.coordinator.data.grocery_items or [] if str(line["id"]) == item.uid), None)
        if current is None:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="item_gone")
        if (item.summary or "").strip() != current["label"]:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="cannot_rename")
        await self._change(self.coordinator.client.tick_grocery(int(current["id"]), item.status == TodoItemStatus.COMPLETED))

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        for uid in uids:
            await self._change(self.coordinator.client.delete_grocery(int(uid)), refresh=False)
        await self.coordinator.async_refresh()

    async def _change(self, call, refresh: bool = True) -> None:
        """Runs one change in Life Is, says why in plain words when it can't, and reads the list again."""
        try:
            await call
        except LifeIsReadOnly as err:
            await self.coordinator.async_refresh()
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="needs_change") from err
        except LifeIsGone as err:
            await self.coordinator.async_refresh()
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="item_gone") from err
        except LifeIsBadKey as err:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="key_stopped") from err
        except LifeIsError as err:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="cannot_reach", translation_placeholders={"error": str(err)}) from err
        if refresh:
            await self.coordinator.async_refresh()
