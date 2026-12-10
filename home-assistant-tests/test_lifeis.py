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

PATHS = {"/api/things/upkeep": "chores", "/api/kitchen/grocery": "groceries", "/api/kitchen/pantry": "pantry", "/api/media/out": "media"}
MOVIES = "lip_" + "m" * 43
MOVIES_READ = "lip_" + "v" * 43
TITLES = [
    {"id": 1, "title": "Moana", "year": 2016, "copies": [{"id": 11, "format": "DVD", "lent_to": None}]},
    {"id": 2, "title": "Moana 2", "year": 2024, "copies": [{"id": 21, "format": "DVD", "lent_to": None}]},
    {"id": 3, "title": "Up", "year": 2009, "copies": [{"id": 31, "format": "Blu-ray", "lent_to": "Sam", "lent_on": "2026-11-03"}]},
    {"id": 4, "title": "Dune", "year": 1984, "copies": [{"id": 41, "format": "VHS", "lent_to": None}]},
    {"id": 5, "title": "Dune", "year": 2021, "copies": [{"id": 51, "format": "DVD", "lent_to": None}]},
    {"id": 6, "title": "Wall-E", "year": 2008, "copies": [{"id": 61, "format": "DVD", "lent_to": None}]},
    {"id": 7, "title": "Cars", "year": 2006, "copies": [{"id": 71, "format": "DVD", "lent_to": None}, {"id": 72, "format": "Blu-ray", "lent_to": None}]},
]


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
        self.keys[MOVIES] = {"chores", "groceries", "pantry", "media"}
        self.keys[MOVIES_READ] = {"media"}
        self.read_only.add(MOVIES_READ)
        self.titles = [{**t, "copies": [dict(c) for c in t["copies"]]} for t in TITLES]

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

    def _who(self, request: web.Request, writing: bool) -> web.Response | None:
        key = request.headers.get("Authorization", "").removeprefix("Bearer ")
        self.seen_keys.append(key)
        if key not in self.keys:
            return web.json_response({"detail": "That key isn't working."}, status=401)
        if "media" not in self.keys[key]:
            return web.json_response({"detail": "This key can't reach media."}, status=403)
        if writing and key in self.read_only:
            return web.json_response({"detail": "This key can only read media."}, status=403)
        return None

    def _summary(self, title: dict) -> dict:
        return {"id": title["id"], "title": title["title"], "year": title["year"], "lent_to": [c["lent_to"] for c in title["copies"] if c["lent_to"]]}

    async def media_search(self, request: web.Request) -> web.Response:
        refused = self._who(request, False)
        if refused:
            return refused
        q = request.query.get("q", "").lower()
        return web.json_response([self._summary(t) for t in self.titles if q in t["title"].lower()])

    async def media_title(self, request: web.Request) -> web.Response:
        refused = self._who(request, False)
        if refused:
            return refused
        found = next((t for t in self.titles if t["id"] == int(request.match_info["id"])), None)
        return web.json_response(found) if found else web.json_response({"detail": "That title isn't here."}, status=404)

    async def media_out(self, request: web.Request) -> web.Response:
        refused = self._who(request, False)
        if refused:
            return refused
        groups: dict[str, list] = {}
        for t in self.titles:
            for c in t["copies"]:
                if c["lent_to"]:
                    groups.setdefault(c["lent_to"], []).append({"copy_id": c["id"], "media_id": t["id"], "title": t["title"], "format": c["format"], "since": c.get("lent_on"),
                                                                "grown_ups": bool(t.get("grown_ups"))})
        return web.json_response([{"person": p, "member_id": None, "items": items} for p, items in sorted(groups.items())])

    async def media_write(self, request: web.Request) -> web.Response:
        refused = self._who(request, True)
        if refused:
            return refused
        copy_id = int(request.match_info["id"])
        found = next(((t, c) for t in self.titles for c in t["copies"] if c["id"] == copy_id), None)
        if not found:
            return web.json_response({"detail": "That copy isn't here."}, status=404)
        title, copy = found
        body = await request.json() if request.can_read_body else {}
        self.writes.append((request.method, request.path, body or None))
        if request.path.endswith("check-out"):
            if copy["lent_to"] and copy["lent_to"] != body["to"]:
                return web.json_response({"detail": f"{title['title']} is with {copy['lent_to']}. Check it in first."}, status=409)
            if title.get("grown_ups") and body["to"] == "Sam":  # Sam is a kid in this house
                return web.json_response({"detail": "That one is for grown-ups."}, status=409)
            copy["lent_to"], copy["lent_on"] = body["to"], "2026-12-08"
        else:
            copy["lent_to"] = None
        return web.json_response(title)

    async def start(self) -> str:
        app = web.Application()
        app.router.add_get("/api/media/out", self.media_out)
        app.router.add_get("/api/media", self.media_search)
        app.router.add_get("/api/media/{id:\d+}", self.media_title)
        app.router.add_post("/api/media/copies/{id:\d+}/check-out", self.media_write)
        app.router.add_post("/api/media/copies/{id:\d+}/check-in", self.media_write)
        for path in PATHS:
            if path != "/api/media/out":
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


class MovieWords(unittest.TestCase):
    """How a spoken title is matched, and how the candidates are named."""

    def test_exact_name_wins_over_longer_names(self) -> None:
        from custom_components.lifeis.services import choose

        got = choose("moana", [{"title": "Moana"}, {"title": "Moana 2"}])
        self.assertEqual([t["title"] for t in got], ["Moana"])
        got = choose("Moan", [{"title": "Moana"}, {"title": "Moana 2"}])
        self.assertEqual([t["title"] for t in got], ["Moana", "Moana 2"])
        self.assertEqual(choose("Wall E", [{"title": "Wall-E"}]), [{"title": "Wall-E"}])
        self.assertEqual(choose("Cars", [{"title": "Up"}]), [])

    def test_names_for_assist_to_say(self) -> None:
        from custom_components.lifeis.services import names

        self.assertEqual(names([{"title": "Moana"}, {"title": "Moana 2"}]), "Moana and Moana 2")
        self.assertEqual(names([{"title": "A"}, {"title": "B"}, {"title": "C"}]), "A, B and C")
        self.assertEqual(names([{"title": "Dune", "year": 1984}, {"title": "Dune", "year": 2021}]), "Dune (1984) and Dune (2021)")
        self.assertEqual(names([{"title": t} for t in "ABCDEFG"]), "A, B, C, D, E and 2 more")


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

    async def movie(self, service: str, **data):
        return await self.hass.services.async_call("lifeis", service, data, blocking=True, return_response=True)

    def copy(self, copy_id: int) -> dict:
        return next(c for t in self.life.titles for c in t["copies"] if c["id"] == copy_id)

    async def test_movie_sensor_lists_who_has_what(self) -> None:
        result = await self.add(MOVIES)
        self.assertEqual(result["data"]["parts"], ["chores", "groceries", "pantry", "media"])
        out = self.state("movies_out")
        self.assertEqual(out.state, "1")
        self.assertEqual(out.attributes["items"], [{"title": "Up", "person": "Sam", "since": "2026-11-03", "format": "Blu-ray"}])
        self.assertEqual(out.attributes["unit_of_measurement"], "movies")

    async def refresh(self) -> None:
        await self.hass.config_entries.async_entries("lifeis")[0].runtime_data.async_refresh()
        await self.hass.async_block_till_done()

    async def test_movie_sensor_leaves_out_the_names_of_grown_ups_titles(self) -> None:
        self.life.titles.append({"id": 8, "title": "Grim Night", "year": 2020, "grown_ups": True,
                                 "copies": [{"id": 81, "format": "Blu-ray", "lent_to": "Hank", "lent_on": "2026-12-01"}]})
        await self.add(MOVIES)
        out = self.state("movies_out")
        self.assertEqual(out.state, "2")  # still counted
        self.assertEqual(out.attributes["items"], [{"title": "Up", "person": "Sam", "since": "2026-11-03", "format": "Blu-ray"}])
        self.assertEqual(out.attributes["grown_ups"], "1 grown-ups title")
        self.assertNotIn("Grim", str(out.attributes))
        self.assertNotIn("Hank", str(out.attributes))
        # Two of them say so in the plural.
        self.life.titles.append({"id": 9, "title": "Late Show", "year": 2021, "grown_ups": True,
                                 "copies": [{"id": 91, "format": "DVD", "lent_to": "Hank", "lent_on": "2026-12-02"}]})
        await self.refresh()
        self.assertEqual(self.state("movies_out").attributes["grown_ups"], "2 grown-ups titles")
        self.assertNotIn("Late", str(self.state("movies_out").attributes))
        # With none out, nothing is said about them.
        self.life.titles[-2]["copies"][0]["lent_to"] = None
        self.life.titles[-1]["copies"][0]["lent_to"] = None
        await self.refresh()
        self.assertNotIn("grown_ups", self.state("movies_out").attributes)

    async def test_checking_a_grown_ups_title_out_to_a_kid_says_why(self) -> None:
        self.life.titles.append({"id": 8, "title": "Grim Night", "year": 2020, "grown_ups": True,
                                 "copies": [{"id": 81, "format": "Blu-ray", "lent_to": None}]})
        await self.add(MOVIES)
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Grim Night", person="Sam")
        self.assertEqual(str(raised.exception).rstrip("."), "That one is for grown-ups")  # Home Assistant may leave off the last full stop
        self.assertIsNone(self.copy(81)["lent_to"])
        got = await self.movie("check_out", title="Grim Night", person="Hank")
        self.assertEqual(got, {"message": "Grim Night is checked out to Hank."})

    async def test_check_out_and_check_in_by_title(self) -> None:
        await self.add(MOVIES)
        got = await self.movie("check_out", title="Wall E", person="Sam")
        self.assertEqual(got, {"message": "Wall-E is checked out to Sam."})
        self.assertEqual(self.copy(61)["lent_to"], "Sam")
        self.assertIn(("POST", "/api/media/copies/61/check-out", {"to": "Sam"}), self.life.writes)
        self.assertEqual(self.state("movies_out").state, "2")  # read again after the change

        got = await self.movie("check_in", title="wall-e")
        self.assertEqual(got, {"message": "Wall-E is back on the shelf."})
        self.assertIsNone(self.copy(61)["lent_to"])
        self.assertEqual(self.state("movies_out").state, "1")

    async def test_the_exact_title_is_taken_and_the_first_copy_on_the_shelf(self) -> None:
        await self.add(MOVIES)
        await self.movie("check_out", title="moana", person="Mia")  # Moana 2 also fits, but Moana is exactly it
        self.assertEqual(self.copy(11)["lent_to"], "Mia")
        self.assertIsNone(self.copy(21)["lent_to"])
        await self.movie("check_out", title="Cars", person="Mia")
        self.assertEqual((self.copy(71)["lent_to"], self.copy(72)["lent_to"]), ("Mia", None))

    async def test_more_than_one_match_names_them(self) -> None:
        await self.add(MOVIES)
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Moan", person="Sam")
        self.assertEqual(str(raised.exception), "Found Moana and Moana 2. Which one?")
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Dune", person="Sam")
        self.assertEqual(str(raised.exception), "Found Dune (1984) and Dune (2021). Which one?")
        self.assertEqual(self.life.writes, [])

    async def test_no_match_and_not_out_and_already_out(self) -> None:
        await self.add(MOVIES)
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Frozen", person="Sam")
        self.assertEqual(str(raised.exception).rstrip("."), "Life Is has no title called Frozen")  # Home Assistant may leave off the last full stop
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_in", title="Moana")
        self.assertEqual(str(raised.exception).rstrip("."), "Moana isn't checked out")  # Home Assistant may leave off the last full stop
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_in", title="Moan")
        self.assertEqual(str(raised.exception).rstrip("."), "None of Moana and Moana 2 are checked out")  # Home Assistant may leave off the last full stop
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Up", person="Mia")
        self.assertEqual(str(raised.exception).rstrip("."), "Up is already with Sam. Check it in first")  # Home Assistant may leave off the last full stop
        self.assertEqual(self.life.writes, [])

    async def test_check_in_only_among_the_ones_that_are_out(self) -> None:
        await self.add(MOVIES)
        await self.movie("check_out", title="Moana 2", person="Sam")
        got = await self.movie("check_in", title="moan")  # Moana is on the shelf, so only one fits
        self.assertEqual(got, {"message": "Moana 2 is back on the shelf."})

    async def test_a_key_that_only_reads_media_says_so(self) -> None:
        await self.add(MOVIES_READ)
        self.assertEqual(self.state("movies_out").state, "1")
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_out", title="Moana", person="Sam")
        self.assertIn("can only read Media", str(raised.exception))
        self.assertIn("Change", str(raised.exception))
        self.assertEqual(self.life.writes, [])

    async def test_a_key_without_media_says_so(self) -> None:
        await self.add(GOOD)  # chores, groceries and pantry only
        with self.assertRaises(HomeAssistantError) as raised:
            await self.movie("check_in", title="Up")
        self.assertIn("can't reach Media", str(raised.exception))

    async def test_diagnostics_leave_out_key_address_and_names(self) -> None:
        from custom_components.lifeis.diagnostics import async_get_config_entry_diagnostics

        await self.add()
        entry = self.hass.config_entries.async_entries("lifeis")[0]
        diag = await async_get_config_entry_diagnostics(self.hass, entry)
        text = str(diag)
        self.assertNotIn(GOOD, text)
        self.assertNotIn("127.0.0.1", text)
        self.assertNotIn("Milk", text)
        self.assertEqual(diag["counts"], {"chores_due": 3, "grocery_list": 2, "pantry_low": 2, "movies_out": None})


if __name__ == "__main__":
    unittest.main()
