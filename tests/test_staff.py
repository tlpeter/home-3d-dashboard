"""Access per person, in a real Home Assistant with real logins."""

import asyncio
import json
from pathlib import Path
import signal
import sys

import aiohttp
import pytest

from ha_server import CommandError, Server

sys.path.insert(0, str(Path(__file__).parent / "proof"))
import try_permissions  # noqa: E402

BED, CEILING, SECRET = "light.bed_light", "light.ceiling_lights", "light.kitchen_lights"
STAFF, SAVE, UNDO, HOUSE = (f"home_3d_dashboard/{name}" for name in ("staff", "staff_save", "staff_undo", "house"))
EXTRA = """
mobile_app:
light:
  - platform: group
    name: Both
    unique_id: both
    entities: [light.kitchen_lights, light.bed_light]
"""


def access(**more):
    return {"role": "own", "pages": ["house"], "rooms": {}, "types": {}, "devices": {}} | more


@pytest.fixture(scope="module")
def loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture
def run(loop, tmp_path):
    """Every test gets its own Home Assistant, because they change logins."""
    server = Server(tmp_path)
    server.extra = EXTRA
    loop.run_until_complete(server.start())
    server.entry = loop.run_until_complete(server.add_dashboard())
    yield lambda test: loop.run_until_complete(asyncio.wait_for(test(Helper(server)), 200))
    if server.process.poll() is None:
        server.stop()


class Helper:
    def __init__(self, server):
        self.server = server

    async def ask(self, who, command, **data):
        async with self.server.socket(who) as ws:
            return await ws.call(command, **data)

    async def user(self):
        return next(p["id"] for p in (await self.ask("admin", STAFF))["people"] if p["name"] == "Test User")

    async def give(self, wanted, login=True):
        result = await self.ask("admin", SAVE, user=await self.user(), access=wanted)
        if login:
            await self.server.login()
        return result

    async def rest(self, who, method, path, **more):
        headers = self.server.header(who) if who else {}
        async with aiohttp.ClientSession(headers=headers) as http, http.request(method, self.server.url + path, **more) as answer:
            return answer.status, await answer.read()

    async def state(self, entity):
        return next(s for s in await self.ask("admin", "get_states") if s["entity_id"] == entity)["state"]

    async def light(self, who, entity, service="toggle"):
        await self.ask(who, "call_service", domain="light", service=service, service_data={"entity_id": entity})

    async def seen(self, who="user"):
        return {s["entity_id"] for s in await self.ask(who, "get_states")}

    async def refused(self, who, command, **data):
        with pytest.raises(CommandError) as err:
            await self.ask(who, command, **data)
        return err.value.args[0]


def test_every_known_way_around_is_closed(loop):
    """The whole attack of tests/proof on the real Staff page."""
    rows = loop.run_until_complete(asyncio.wait_for(try_permissions.run("staff"), 240))
    assert len(rows) > 75
    assert [row for row in rows if row[2]] == []


def test_levels_of_rooms_types_and_devices(run):
    async def test(h):
        await h.give(access(rooms={"living": 2, "bedroom": 1, "garage": 2}, types={"light": 2, "cover": 2, "climate": 1}, devices={CEILING: 1, SECRET: 0}))
        house = await h.ask("user", HOUSE)
        levels = house["me"]["levels"]
        assert levels[BED] == 2
        assert levels[CEILING] == 1
        assert SECRET not in levels
        assert levels["climate.heatpump"] == 1
        assert levels["light.office_rgbw_lights"] == 1  # the room may only be viewed
        assert levels["cover.garage_door"] == 1  # a garage door is never moved
        assert await h.seen() == set(levels)
        before = await h.state(BED)
        await h.light("user", BED)
        assert await h.state(BED) != before
        for entity in (CEILING, SECRET, "light.office_rgbw_lights"):
            assert await h.refused("user", "call_service", domain="light", service="toggle", service_data={"entity_id": entity})
        assert await h.refused("user", "call_service", domain="cover", service="open_cover", service_data={"entity_id": "cover.garage_door"})

    run(test)


def test_house_has_no_names_of_closed_rooms(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        text = json.dumps(house := await h.ask("user", HOUSE))
        assert "Living room" in text
        for word in ("Kitchen\"", "Bedroom", "kitchen_lights_x", "Front garden", "switch."):
            assert word not in text
        assert house["me"] | {"levels": 0} == {"admin": False, "name": "Test User", "pages": ["house"], "levels": 0}
        assert sum(bool(r.get("locked")) for r in house["house"]["rooms"]) == 10
        # The preview of the admin is the same house.
        preview = await h.ask("admin", HOUSE, as_user=await h.user())
        assert preview["me"].pop("preview")
        assert preview == house

    run(test)


def test_only_admins_manage_and_admins_are_not_restricted(run):
    async def test(h):
        for command, data in ((STAFF, {}), (SAVE, {"user": await h.user(), "access": None}), (UNDO, {}), (HOUSE, {})):
            assert await h.refused("user", command, **data) == "unauthorized"
        admin = next(p for p in (await h.ask("admin", STAFF))["people"] if p["owner"])
        assert admin["kind"] == "admin"
        assert await h.refused("admin", SAVE, user=admin["id"], access=access()) == "not_allowed"
        for wrong in ({}, access(role="boss"), access(pages=["staff"]), access(rooms={"living": 3}), access(rooms={"living": True}), access(devices={"all": 2}), access(types={"script": 2})):
            assert await h.refused("admin", SAVE, user=await h.user(), access=wrong) == "invalid_format"
        assert await h.refused("admin", SAVE, user=await h.user()) == "invalid_format"
        assert len(await h.seen()) > 50  # still an ordinary user

    run(test)


def test_no_access_change_undo_and_open_again(run):
    async def test(h):
        old = h.server.tokens["user"]
        await h.give(access(), login=False)
        assert (await h.rest("user", "GET", "/api/states"))[0] == 401  # logged out
        await h.server.login()
        assert h.server.tokens["user"] != old
        assert await h.seen() == set()
        await h.give(access(rooms={"living": 1}, types={"light": 1}), login=False)
        assert len(await h.seen()) == 3
        result = await h.ask("admin", UNDO)
        assert [entry["what"] for entry in result["log"]] == ["undone", "changed", "restricted"]
        assert await h.seen() == set()
        await h.give(None, login=False)
        assert len(await h.seen()) > 50
        assert await h.refused("user", HOUSE) == "unauthorized"
        assert next(p for p in (await h.ask("admin", STAFF))["people"] if p["name"] == "Test User")["kind"] == "open"

    run(test)


def test_taking_away_ends_what_is_open(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        async with h.server.socket("user") as ws:
            await ws.call("subscribe_entities")
            await h.give(access(), login=False)
            await h.light("admin", CEILING)
            found = [m async for m in _rest_of(ws)]
            assert not any("+" in json.dumps(m) and '"c"' in json.dumps(m) for m in found)
        assert await h.seen() == set()

    run(test)


async def _rest_of(ws):
    try:
        async with asyncio.timeout(2):
            while True:
                message = await ws.ws.receive()
                if message.type != aiohttp.WSMsgType.TEXT:
                    return
                yield json.loads(message.data)
    except TimeoutError:
        return


def test_a_group_of_lamps_works_but_its_lamps_stay_hidden(run):
    async def test(h):
        await h.ask("admin", "home_3d_dashboard/set_devices", room="hall", entities=["light.both"])
        await h.give(access(rooms={"hall": 2}, types={"light": 2}))
        assert await h.seen() == {"light.both"}
        await h.light("user", "light.both", "turn_off")
        assert (await h.state(BED), await h.state(SECRET)) == ("off", "off")

    run(test)


def test_new_names_and_new_devices(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}, devices={SECRET: 0}))
        assert SECRET not in await h.seen()
        await h.ask("admin", "config/entity_registry/update", entity_id=SECRET, new_entity_id="light.other_name")
        await asyncio.sleep(3)
        assert await h.seen() == {BED, CEILING}  # still closed
        await h.ask("admin", "home_3d_dashboard/set_devices", room="living", entities=[BED, "light.entrance_color_white_lights"])
        assert await h.seen() == {BED, "light.entrance_color_white_lights"}

    run(test)


def test_phone_app(run):
    async def test(h):
        await h.give(access(rooms={"living": 2}, types={"light": 2}, devices={SECRET: 0}))
        phone = {"device_id": "one", "app_id": "app", "app_name": "App", "app_version": "1", "device_name": "Phone", "manufacturer": "x", "model": "x", "os_name": "x", "os_version": "1", "supports_encryption": False}
        status, body = await h.rest("user", "POST", "/api/mobile_app/registrations", json=phone)
        assert status == 201
        hook = f"/api/webhook/{json.loads(body)['webhook_id']}"

        async def send(kind, data=None):
            return (await h.rest(None, "POST", hook, json={"type": kind, "data": data or {}}))[0]

        assert await send("get_config") == 200
        assert await send("update_location", {"gps": [1, 2], "gps_accuracy": 10}) == 200
        assert await send("register_sensor", {"name": "Battery", "state": 50, "type": "sensor", "unique_id": "battery"}) == 201
        assert await send("update_sensor_states", [{"state": 40, "type": "sensor", "unique_id": "battery"}]) == 200
        before = await h.state(BED)
        assert await send("call_service", {"domain": "light", "service": "toggle", "service_data": {"entity_id": BED}}) == 200
        assert await h.state(BED) != before
        for kind, data in (("render_template", {"a": {"template": "x"}}), ("fire_event", {"event_type": "x", "event_data": {}}), ("conversation_process", {"text": "x"}), ("get_zones", {}), ("scan_tag", {"tag_id": "x"}), ("stream_camera", {"camera_entity_id": "camera.demo_camera"}), ("call_service", {"domain": "script", "service": "turn_on"})):
            assert await send(kind, data) == 403, kind
        # Taking away the access also counts for the phone.
        await h.give(access(), login=False)
        before = await h.state(BED)
        await send("call_service", {"domain": "light", "service": "toggle", "service_data": {"entity_id": BED}})
        assert await h.state(BED) == before

    run(test)


def test_restart_crash_and_disable(run):
    async def test(h):
        server = h.server
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        await asyncio.sleep(2)
        server.stop()
        stored = json.loads((server.folder / ".storage" / "auth").read_text())["data"]["users"]
        assert next(u for u in stored if u["name"] == "Test User")["is_active"] is False  # locked while it is off
        assert next(u for u in stored if u["is_owner"])["is_active"] is True
        await server.again()
        assert len(await h.seen()) == 3  # works again, without a new login

        # A crash: nothing is locked first, but the rules are there.
        await asyncio.sleep(2)
        server.process.send_signal(signal.SIGKILL)
        server.process.wait()
        await server.again()
        assert len(await h.seen()) == 3
        assert (await h.rest("user", "GET", "/api/logbook"))[0] == 403

        # Switched off: no gate, so no access. On again: works again.
        for off, status in (("user", 401), (None, 200)):
            await h.ask("admin", "config_entries/disable", entry_id=server.entry, disabled_by=off)
            assert (await h.rest("user", "GET", "/api/states"))[0] == status

    run(test)


def test_an_account_that_the_admin_closed_stays_closed(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        await h.ask("admin", "config/auth/update", user_id=await h.user(), is_active=False)
        await asyncio.sleep(2)
        h.server.stop()
        await h.server.again()
        person = next(p for p in (await h.ask("admin", STAFF))["people"] if p["name"] == "Test User")
        assert person["active"] is False

    run(test)


def test_removing_the_integration(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        user = await h.user()
        assert (await h.rest("admin", "DELETE", f"/api/config/config_entries/entry/{h.server.entry}"))[0] == 200
        assert (await h.rest("user", "GET", "/api/states"))[0] == 401
        person = next(u for u in await h.ask("admin", "config/auth/list") if u["id"] == user)
        assert (person["group_ids"], person["is_active"]) == (["system-users"], False)
        # The admin opens the account again in Home Assistant itself.
        await h.ask("admin", "config/auth/update", user_id=user, is_active=True)
        await h.server.login()
        assert len(await h.seen()) > 50

    run(test)


def test_broken_house_file_means_no_access(run):
    async def test(h):
        await h.give(access(rooms={"living": 1}, types={"light": 1}))
        file = h.server.folder / "home_3d_dashboard" / "house.json"
        file.parent.mkdir(exist_ok=True)
        file.write_text("{")
        await h.ask("admin", "config/area_registry/create", name="Something")
        await asyncio.sleep(3)
        assert await h.seen() == set()
        assert await h.refused("user", HOUSE) == "invalid_house"

    run(test)


LIGHT = "home_3d_dashboard/set_light"


def test_places_of_lights(run):
    async def test(h):
        # Only an admin, only a real light of that room, only a real place.
        assert await h.refused("user", LIGHT, room="living", entity=BED, place=[1, -5]) == "unauthorized"
        for room, entity in (("kitchen", BED), ("nowhere", BED), ("living", "light.gone"), ("living", "climate.heatpump"), (["living"], BED), ("living", {})):
            assert await h.refused("admin", LIGHT, room=room, entity=entity, place=[1, -5]) == "not_found"
        for place in ([1], [1, "2"], [1, True], [1, 1e9], "1,2", {}):
            assert await h.refused("admin", LIGHT, room="living", entity=BED, place=place) == "invalid_format"
        assert await h.refused("admin", LIGHT, room="living", entity=BED) == "invalid_format"
        assert (await h.ask("admin", HOUSE))["lights"] == {}
        await h.ask("admin", LIGHT, room="living", entity=BED, place=[1, -5])
        await h.ask("admin", LIGHT, room="living", entity=SECRET, place=[2, -5.5])
        assert (await h.ask("admin", HOUSE))["lights"] == {"living": {BED: [1, -5], SECRET: [2, -5.5]}}
        # A restricted person knows only the places of lights that are open, and cannot move them.
        await h.give(access(rooms={"living": 2}, types={"light": 2}, devices={SECRET: 0}))
        assert (await h.ask("user", HOUSE))["lights"] == {"living": {BED: [1, -5]}}
        assert await h.refused("user", LIGHT, room="living", entity=BED, place=[3, -5])
        await h.give(access(rooms={"living": 0}, types={"light": 2}), login=False)
        assert (await h.ask("user", HOUSE))["lights"] == {}
        # Another name, a restart, and back to automatic.
        await h.ask("admin", "config/entity_registry/update", entity_id=SECRET, new_entity_id="light.other_name")
        await asyncio.sleep(1)
        h.server.stop()
        await h.server.again()
        assert (await h.ask("admin", HOUSE))["lights"] == {"living": {BED: [1, -5], "light.other_name": [2, -5.5]}}
        await h.ask("admin", LIGHT, room="living", entity=BED, place=None)
        assert (await h.ask("admin", HOUSE))["lights"] == {"living": {BED: None, "light.other_name": [2, -5.5]}}
        # Hide it.
        assert await h.refused("admin", LIGHT, room="living", entity=BED, shown="no") == "invalid_format"
        await h.ask("admin", LIGHT, room="living", entity=BED, shown=False)
        assert (await h.ask("admin", HOUSE))["lights"] == {"living": {"light.other_name": [2, -5.5]}}
        # A broken file is the same as no file.
        (h.server.folder / "home_3d_dashboard" / "lights.json").write_text('{"rooms": {"living": {"light.a": [1], "x": [1, 2]}, "hall": 3}}')
        assert (await h.ask("admin", HOUSE))["lights"] == {"living": {}}

    run(test)
