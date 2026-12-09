"""Tests for the Life Is Home Assistant integration, against a real Home Assistant core and a stand-in Life Is.

Run from the top folder of the project, with a Python that has Home Assistant installed:

    python -m unittest discover -s home-assistant-tests -v
"""

from __future__ import annotations

import sys
from pathlib import Path
import unittest

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from harness import start_home_assistant, stop_home_assistant  # noqa: E402

from homeassistant.config_entries import SOURCE_USER  # noqa: E402
from homeassistant.data_entry_flow import FlowResultType  # noqa: E402
from homeassistant.exceptions import HomeAssistantError  # noqa: E402
from homeassistant.helpers import entity_registry as er  # noqa: E402

GOOD = "lip_" + "a" * 43
GROCERIES_ONLY = "lip_" + "g" * 43
NEW = "lip_" + "n" * 43

TODAY = "2026-12-08"

UPKEEP = [
    {"id": 1, "name": "Take out the trash", "kind": "chore", "assigned_to": {"id": 2, "name": "Sam"}, "member": None,
     "due": {"state": "due", "next_day": TODAY}},
    {"id": 2, "name": "Water the plants", "kind": "chore", "assigned_to": None, "member": {"id": 5, "name": "Kid"},
     "due": {"state": "overdue", "next_day": "2026-11-17"}},
    {"id": 3, "name": "Clean the fridge", "kind": "chore", "assigned_to": None, "member": None,
     "due": {"state": "soon", "next_day": "2026-12-15"}},
    {"id": 4, "name": "Water bill", "kind": "bill", "assigned_to": None, "member": None,
     "due": {"state": "due", "next_day": TODAY}},
    {"id": 5, "name": "Change the furnace filter", "kind": "job", "assigned_to": None, "member": None,
     "due": {"state": "overdue", "next_day": None}},
]
GROCERY = [
    {"id": 1, "label": "Milk", "amount": "", "done": False},
    {"id": 2, "label": "Eggs", "amount": "1 dozen", "done": True},
    {"id": 3, "label": "Bananas", "amount": "", "done": False},
]
READ_ONLY = "lip_" + "r" * 43
PANTRY = {"items": [], "low": ["rice", "Black beans"], "expiring": [], "fridges": []}

PATHS = {"/api/things/upkeep": "chores", "/api/kitchen/grocery": "groceries", "/api/kitchen/pantry": "pantry"}


class FakeLifeIs:
    """Answers like a Life Is server does for an API key: 401 for a key that isn't working, 403 outside its parts."""

    def __init__(self) -> None:
        self.keys: dict[str, set[str]] = {GOOD: {"chores", "groceries", "pantry"}, GROCERIES_ONLY: {"groceries"},
                                          READ_ONLY: {"chores", "groceries", "pantry"}}
        # Keys that may only read. A key not listed here has Change on every part it reaches.
        self.read_only: set[str] = {READ_ONLY}
        self.seen_keys: list[str] = []
        self.groceries = [dict(item) for item in GROCERY]
        self.writes: list[tuple[str, str, dict | None]] = []

    async def handle(self, request: web.Request) -> web.Response:
        auth = request.headers.get("Authorization", "")
        key = auth.removeprefix("Bearer ")
        self.seen_keys.append(key)
        if key not in self.keys:
            return web.json_response({"detail": "That key isn't working."}, status=401)
        part = PATHS[request.path]
        if part not in self.keys[key]:
            return web.json_response({"detail": "This key can't reach that."}, status=403)
        return web.json_response({"chores": UPKEEP, "groceries": self.groceries, "pantry": PANTRY}[part])

    async def write(self, request: web.Request) -> web.Response:
        """The grocery add, tick and delete addresses, as Life Is answers them."""
        key = request.headers.get("Authorization", "").removeprefix("Bearer ")
        self.seen_keys.append(key)
        if key not in self.keys:
            return web.json_response({"detail": "That key isn't working."}, status=401)
        if "groceries" not in self.keys[key]:
            return web.json_response({"detail": "This key can't reach the grocery list and shopping."}, status=403)
        if key in self.read_only:
            return web.json_response({"detail": "This key can only read the grocery list and shopping."}, status=403)
        body = await request.json() if request.can_read_body else None
        item_id = request.match_info.get("id")
        if item_id is not None and int(item_id) not in {i["id"] for i in self.groceries}:
            return web.json_response({"detail": "That grocery item isn't here anymore."}, status=404)
        self.writes.append((request.method, request.path, body))
        if request.method == "POST" and item_id is None:
            self.groceries.append({"id": max(i["id"] for i in self.groceries) + 1, "label": body["label"], "amount": "", "done": False})
            return web.json_response(self.groceries, status=201)
        if request.method == "POST":
            next(i for i in self.groceries if i["id"] == int(item_id))["done"] = body["done"]
            return web.json_response(self.groceries)
        self.groceries = [i for i in self.groceries if i["id"] != int(item_id)]
        return web.Response(status=204)

    async def start(self) -> str:
        app = web.Application()
        for path in PATHS:
            app.router.add_get(path, self.handle)
        app.router.add_post("/api/kitchen/grocery", self.write)
        app.router.add_post("/api/kitchen/grocery/{id:\\d+}/tick", self.write)
        app.router.add_delete("/api/kitchen/grocery/{id:\\d+}", self.write)
        app.router.add_get("/", lambda r: web.Response(text="<html>not Life Is</html>", content_type="text/html"))
        self.runner = web.AppRunner(app)
        await self.runner.setup()
        site = web.TCPSite(self.runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]  # noqa: SLF001
        return f"http://127.0.0.1:{port}"

    async def stop(self) -> None:
        await self.runner.cleanup()


class PureParts(unittest.TestCase):
    """The few rules the integration applies to what Life Is sends."""

    def test_chores_due_today_and_late_only_and_never_bills(self) -> None:
        from custom_components.lifeis.coordinator import chores_due

        got = chores_due(UPKEEP)
        self.assertEqual([c["name"] for c in got], ["Change the furnace filter", "Water the plants", "Take out the trash"])
        self.assertEqual(got[1], {"name": "Water the plants", "due": "Was due Nov 17", "who": "Kid", "late": True})
        self.assertEqual(got[2]["due"], "Today")
        self.assertEqual(got[2]["who"], "Sam")
        self.assertEqual(got[0]["due"], "Due now")

    def test_groceries_and_pantry(self) -> None:
        from custom_components.lifeis.coordinator import groceries_left, pantry_low

        self.assertEqual(groceries_left(GROCERY), ["Milk", "Bananas"])
        self.assertEqual(pantry_low(PANTRY), ["Black beans", "rice"])

    def test_clean_url(self) -> None:
        from custom_components.lifeis.config_flow import clean_url

        self.assertEqual(clean_url("lifeis.example.com/"), "https://lifeis.example.com")
        self.assertEqual(clean_url(" http://192.168.1.5:8020 "), "http://192.168.1.5:8020")
        self.assertIsNone(clean_url("ftp://example.com"))
        self.assertIsNone(clean_url("https://user:pass@example.com"))


class WithHomeAssistant(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.life = FakeLifeIs()
        self.url = await self.life.start()
        self.hass, self.folder = await start_home_assistant()

    async def asyncTearDown(self) -> None:
        await stop_home_assistant(self.hass, self.folder)
        await self.life.stop()

    async def add(self, key: str = GOOD, url: str | None = None):
        flow = await self.hass.config_entries.flow.async_init("lifeis", context={"source": SOURCE_USER})
        self.assertEqual(flow["type"], FlowResultType.FORM)
        result = await self.hass.config_entries.flow.async_configure(
            flow["flow_id"], {"url": url or self.url, "api_key": key, "verify_ssl": True})
        await self.hass.async_block_till_done()
        return result

    def state(self, unique: str):
        entity_id = er.async_get(self.hass).async_get_entity_id(
            "binary_sensor" if unique == "pantry_running_low" else "sensor", "lifeis",
            f"{self.hass.config_entries.async_entries('lifeis')[0].entry_id}_{unique}")
        return None if entity_id is None else self.hass.states.get(entity_id)

    async def test_add_and_read_everything(self) -> None:
        result = await self.add()
        self.assertEqual(result["type"], FlowResultType.CREATE_ENTRY, result)
        self.assertEqual(result["data"]["parts"], ["chores", "groceries", "pantry"])
        self.assertTrue(result["title"].startswith("Life Is (127.0.0.1:"))

        chores = self.state("chores_due")
        self.assertEqual(chores.state, "3")
        self.assertEqual(chores.attributes["unit_of_measurement"], "chores")
        self.assertEqual(chores.attributes["friendly_name"].split(") ")[-1], "Chores due")
        self.assertEqual(chores.attributes["items"][1]["due"], "Was due Nov 17")
        self.assertNotIn("Water bill", [c["name"] for c in chores.attributes["items"]])

        groceries = self.state("grocery_list")
        self.assertEqual(groceries.state, "2")
        self.assertEqual(groceries.attributes["items"], ["Milk", "Bananas"])

        pantry = self.state("pantry_low")
        self.assertEqual(pantry.state, "2")
        self.assertEqual(self.state("pantry_running_low").state, "on")

        # Every request carried the key, and only as a Bearer header.
        self.assertTrue(all(k == GOOD for k in self.life.seen_keys))

    def todo_id(self) -> str:
        entity_id = er.async_get(self.hass).async_get_entity_id(
            "todo", "lifeis", f"{self.hass.config_entries.async_entries('lifeis')[0].entry_id}_grocery_todo")
        self.assertIsNotNone(entity_id, "no to-do list was made")
        return entity_id

    async def todo_call(self, service: str, **data):
        await self.hass.services.async_call("todo", service, {"entity_id": self.todo_id(), **data}, blocking=True)
        await self.hass.async_block_till_done()

    async def todo_items(self) -> list[dict]:
        got = await self.hass.services.async_call(
            "todo", "get_items", {"entity_id": self.todo_id()}, blocking=True, return_response=True)
        return got[self.todo_id()]["items"]

    async def test_todo_list_shows_items(self) -> None:
        from homeassistant.components.todo import TodoListEntityFeature

        await self.add()
        self.assertEqual(self.hass.states.get(self.todo_id()).state, "2")  # what is still to do
        items = await self.todo_items()
        self.assertEqual([(i["summary"], i["status"]) for i in items],
                         [("Milk", "needs_action"), ("Eggs", "completed"), ("Bananas", "needs_action")])
        self.assertEqual(items[1]["description"], "1 dozen")
        self.assertNotIn("description", items[0])
        features = self.hass.states.get(self.todo_id()).attributes["supported_features"]
        self.assertEqual(features, int(TodoListEntityFeature.CREATE_TODO_ITEM | TodoListEntityFeature.UPDATE_TODO_ITEM
                                       | TodoListEntityFeature.DELETE_TODO_ITEM))

    async def test_todo_add_check_off_and_delete(self) -> None:
        await self.add()
        await self.todo_call("add_item", item="Rice")
        self.assertIn(("POST", "/api/kitchen/grocery", {"label": "Rice"}), self.life.writes)
        items = await self.todo_items()
        self.assertEqual([i["summary"] for i in items], ["Milk", "Eggs", "Bananas", "Rice"])  # read again after the change

        await self.todo_call("update_item", item="Milk", status="completed")
        self.assertIn(("POST", "/api/kitchen/grocery/1/tick", {"done": True}), self.life.writes)
        self.assertEqual((await self.todo_items())[0]["status"], "completed")
        await self.todo_call("update_item", item="Milk", status="needs_action")
        self.assertEqual((await self.todo_items())[0]["status"], "needs_action")

        await self.todo_call("remove_item", item=["Eggs"])
        self.assertIn(("DELETE", "/api/kitchen/grocery/2", None), self.life.writes)
        self.assertEqual([i["summary"] for i in await self.todo_items()], ["Milk", "Bananas", "Rice"])

        # A rename is not something Life Is can do through a key: say so, change nothing.
        before = len(self.life.writes)
        with self.assertRaises(HomeAssistantError) as raised:
            await self.todo_call("update_item", item="Milk", rename="Oat milk")
        self.assertIn("can't be renamed", str(raised.exception))
        self.assertEqual(len(self.life.writes), before)

    async def test_todo_read_only_key_shows_list_and_refuses_changes(self) -> None:
        await self.add(READ_ONLY)
        self.assertEqual(self.state("grocery_list").state, "2")  # everything else works as before
        self.assertEqual([i["summary"] for i in await self.todo_items()], ["Milk", "Eggs", "Bananas"])
        self.assertEqual(self.hass.states.get(self.todo_id()).attributes["supported_features"], 0)
        # Home Assistant itself turns the buttons off. Asking anyway is refused, and nothing reaches Life Is.
        with self.assertRaises(HomeAssistantError):
            await self.todo_call("add_item", item="Rice")
        self.assertEqual(self.life.writes, [])
        # The probe that finds this out changed nothing.
        self.assertEqual(self.life.groceries, GROCERY)

    async def test_todo_key_loses_change_after_setup_says_why(self) -> None:
        await self.add()
        self.life.read_only.add(GOOD)  # the key was set back to Read in Life Is, and Home Assistant has not noticed yet
        with self.assertRaises(HomeAssistantError) as raised:
            await self.todo_call("add_item", item="Rice")
        message = str(raised.exception)
        self.assertIn("can only read the grocery list", message)
        self.assertIn("Change", message)
        self.assertEqual(self.life.writes, [])
        # It noticed: the buttons are gone now.
        self.assertEqual(self.hass.states.get(self.todo_id()).attributes["supported_features"], 0)

    async def test_todo_item_deleted_elsewhere_says_so(self) -> None:
        await self.add()
        self.life.groceries = [i for i in self.life.groceries if i["id"] != 1]
        with self.assertRaises(HomeAssistantError) as raised:
            await self.todo_call("update_item", item="Milk", status="completed")
        self.assertIn("isn't on the grocery list anymore", str(raised.exception))

    async def test_part_the_key_cannot_reach_has_no_sensor(self) -> None:
        result = await self.add(GROCERIES_ONLY)
        self.assertEqual(result["data"]["parts"], ["groceries"])
        self.assertEqual(self.state("grocery_list").state, "2")
        self.assertIsNone(self.state("chores_due"))
        self.assertIsNone(self.state("pantry_low"))
        self.assertIsNone(self.state("pantry_running_low"))

    async def test_setup_errors(self) -> None:
        self.assertEqual((await self.add("lik_" + "x" * 43))["errors"], {"api_key": "not_api_key"})
        self.assertEqual((await self.add("lip_" + "x" * 43))["errors"], {"api_key": "bad_key"})
        self.assertEqual((await self.add(url="ftp://nowhere"))["errors"], {"url": "bad_url"})
        self.assertEqual((await self.add(url="http://127.0.0.1:9"))["errors"], {"base": "cannot_connect"})
        self.life.keys["lip_" + "z" * 43] = set()
        self.assertEqual((await self.add("lip_" + "z" * 43))["errors"], {"base": "no_parts"})

    async def test_same_key_twice(self) -> None:
        await self.add()
        result = await self.add()
        self.assertEqual(result["type"], FlowResultType.ABORT)
        self.assertEqual(result["reason"], "already_configured")

    async def test_part_taken_away_later_shows_unavailable(self) -> None:
        await self.add()
        self.life.keys[GOOD] = {"chores", "groceries"}
        await self.hass.config_entries.async_entries("lifeis")[0].runtime_data.async_refresh()
        await self.hass.async_block_till_done()
        self.assertEqual(self.state("pantry_low").state, "unavailable")
        self.assertEqual(self.state("pantry_running_low").state, "unavailable")
        self.assertEqual(self.state("grocery_list").state, "2")

    async def test_key_stops_then_new_key(self) -> None:
        await self.add()
        entry = self.hass.config_entries.async_entries("lifeis")[0]
        del self.life.keys[GOOD]
        await entry.runtime_data.async_refresh()
        await self.hass.async_block_till_done()
        flows = [f for f in self.hass.config_entries.flow.async_progress() if f["context"]["source"] == "reauth"]
        self.assertEqual(len(flows), 1)

        self.life.keys[NEW] = {"chores", "groceries", "pantry"}
        result = await self.hass.config_entries.flow.async_configure(flows[0]["flow_id"], {"api_key": NEW})
        await self.hass.async_block_till_done()
        self.assertEqual(result["reason"], "reauth_successful")
        self.assertEqual(entry.data["api_key"], NEW)
        self.assertEqual(self.state("grocery_list").state, "2")

    async def test_diagnostics_leave_out_key_address_and_names(self) -> None:
        from custom_components.lifeis.diagnostics import async_get_config_entry_diagnostics

        await self.add()
        entry = self.hass.config_entries.async_entries("lifeis")[0]
        diag = await async_get_config_entry_diagnostics(self.hass, entry)
        text = str(diag)
        self.assertNotIn(GOOD, text)
        self.assertNotIn("127.0.0.1", text)
        self.assertNotIn("Milk", text)
        self.assertEqual(diag["counts"], {"chores_due": 3, "grocery_list": 2, "pantry_low": 2})


if __name__ == "__main__":
    unittest.main()
