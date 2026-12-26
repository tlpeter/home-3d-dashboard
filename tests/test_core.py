"""The integration in a real Home Assistant, with real logins."""

import asyncio
import json

import aiohttp
import pytest

from ha_server import CommandError, Server

COMMAND = "home_3d_dashboard/house"


@pytest.fixture(scope="module")
def loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
def server(tmp_path_factory, loop):
    server = Server(tmp_path_factory.mktemp("ha"))
    loop.run_until_complete(server.start())
    server.entry = loop.run_until_complete(server.add_dashboard())
    yield server
    server.stop()


@pytest.fixture
def ask(server, loop):
    async def one(who, command, **data):
        async with server.socket(who) as ws:
            return await ws.call(command, **data)

    return lambda who, command, **data: loop.run_until_complete(one(who, command, **data))


@pytest.fixture
def own_house(server):
    file = server.folder / "home_3d_dashboard" / "house.json"
    file.parent.mkdir(exist_ok=True)
    yield file
    file.unlink(missing_ok=True)


def small(**room):
    return json.dumps({
        "version": 1,
        "floors": [{"id": "ground", "name": "Ground floor", "elevation": 0}],
        "rooms": [{"id": "one", "name": "One", "floor": "ground", "points": [[0, 0], [4, 0], [4, 4]], **room}],
    })


def test_admin_gets_the_house_and_devices(ask):
    result = ask("admin", COMMAND)
    assert result["source"] == "example"
    assert "light.ceiling_lights" in result["entities"]["living"]
    assert result["entities"]["garden"] == ["valve.back_garden"]
    assert result["entities"]["hall"] == []


def test_normal_user_is_refused(ask):
    with pytest.raises(CommandError) as err:
        ask("user", COMMAND)
    assert err.value.args[0] == "unauthorized"


def test_panel_is_only_for_admins(ask):
    assert ask("admin", "get_panels")["home-3d-dashboard"]["require_admin"] is True
    assert "home-3d-dashboard" not in ask("user", "get_panels")


def test_own_house_with_area_name_and_listed_device(ask, own_house):
    own_house.write_text(small(area="Garage", entities=["light.bed_light"]))
    result = ask("admin", COMMAND)
    assert result["source"] == "own"
    assert result["entities"] == {"one": ["light.bed_light", "cover.garage_door"]}


def test_devices_can_be_left_out(ask, own_house):
    house = json.loads(small(area="living_room", exclude=["light.kitchen_lights"]))
    house |= {"types": ["light", "climate"], "exclude": ["light.*_light"]}
    own_house.write_text(json.dumps(house))
    assert sorted(ask("admin", COMMAND)["entities"]["one"]) == ["climate.heatpump", "light.ceiling_lights"]


def test_hidden_devices_are_left_out(ask):
    ask("admin", "config/entity_registry/update", entity_id="switch.ac", hidden_by="user")
    assert "switch.ac" not in ask("admin", COMMAND)["entities"]["kitchen"]
    ask("admin", "config/entity_registry/update", entity_id="switch.ac", hidden_by=None)
    assert "switch.ac" in ask("admin", COMMAND)["entities"]["kitchen"]


def test_mistake_in_own_house_is_told_and_not_replaced_by_the_example(ask, own_house):
    own_house.write_text(small(floor="cellar"))
    with pytest.raises(CommandError) as err:
        ask("admin", COMMAND)
    assert err.value.args[0] == "invalid_house"
    assert '"one"' in err.value.args[1]


def test_own_house_cannot_be_downloaded(server, loop, ask, own_house):
    own_house.write_text(small())
    files = ask("admin", "get_panels")["home-3d-dashboard"]["config"]["_panel_custom"]["module_url"].removesuffix("/panel.js")
    assert files.startswith("/home_3d_dashboard_static/")

    async def get(path):
        async with aiohttp.ClientSession() as http, http.get(server.url + path) as answer:
            return answer.status

    assert loop.run_until_complete(get(f"{files}/panel.js")) == 200
    for path in ("/house.json", "/%2e%2e/house.py", "/..%2f..%2f..%2fhome_3d_dashboard%2fhouse.json"):
        assert loop.run_until_complete(get(files + path)) in (400, 403, 404)


def test_ground_photo_is_only_for_admins(server, loop, own_house):
    house = json.loads(small()) | {"ground": {"image": "ground.png", "center": [0, 0], "size": [10, 10]}}
    own_house.write_text(json.dumps(house))
    photo = own_house.parent / "ground.png"

    async def get(who):
        headers = server.header(who) if who else {}
        async with aiohttp.ClientSession(headers=headers) as http, http.get(f"{server.url}/api/home_3d_dashboard/ground") as answer:
            return answer.status, await answer.read()

    assert loop.run_until_complete(get("admin"))[0] == 404
    photo.write_bytes(b"picture")
    assert loop.run_until_complete(get("admin")) == (200, b"picture")
    assert loop.run_until_complete(get("user"))[0] == 403
    assert loop.run_until_complete(get(None))[0] == 401
    photo.unlink()
    photo.symlink_to(server.folder / "configuration.yaml")
    assert loop.run_until_complete(get("admin"))[0] == 404
    photo.unlink()


def test_import_is_only_for_admins(server, loop, ask, own_house):
    house = json.loads(small()) | {"name": "Imported"}

    async def send(who, data):
        headers = server.header(who) if who else {}
        async with aiohttp.ClientSession(headers=headers) as http, http.post(f"{server.url}/api/home_3d_dashboard/house", data=data) as answer:
            return answer.status, await answer.text()

    def post(who, data):
        return loop.run_until_complete(send(who, data))

    assert post("user", json.dumps(house))[0] == 403
    assert post(None, json.dumps(house))[0] == 401
    assert not own_house.exists()
    status, text = post("admin", b"PK nonsense")
    assert status == 400
    assert "zip cannot be read" in text
    assert post("admin", b"x" * 13_000_000)[0] == 413
    assert not own_house.exists()
    assert post("admin", json.dumps(house))[0] == 200
    assert ask("admin", COMMAND)["house"]["name"] == "Imported"


def test_choose_devices_of_a_room(server, ask, own_house):
    command = "home_3d_dashboard/set_devices"
    own_house.write_text(small(area="garage"))
    assert ask("admin", COMMAND)["entities"]["one"] == ["cover.garage_door"]
    result = ask("admin", command, room="one", entities=["switch.ac"])
    assert result == {"entities": ["switch.ac"], "changed": True}
    # The choice stays when the house is imported again, and the area does not change.
    own_house.write_text(small(area="garage", name="Other name"))
    result = ask("admin", COMMAND)
    assert (result["entities"]["one"], result["changed"]) == (["switch.ac"], ["one"])
    for wrong in ({"room": "one", "entities": "all"}, {"room": "one", "entities": ["all"]}, {"room": "attic", "entities": []}, {"entities": []}):
        with pytest.raises(CommandError):
            ask("admin", command, **wrong)
    with pytest.raises(CommandError) as err:
        ask("user", command, room="one", entities=[])
    assert err.value.args[0] == "unauthorized"
    assert ask("admin", COMMAND)["entities"]["one"] == ["switch.ac"]
    assert ask("admin", command, room="one") == {"entities": ["cover.garage_door"], "changed": False}


def test_reload_and_remove(server, loop, ask):
    async def entry(method, path=""):
        url = f"{server.url}/api/config/config_entries/entry/{server.entry}{path}"
        async with aiohttp.ClientSession(headers=server.header("admin")) as http, http.request(method, url) as answer:
            assert answer.status == 200

    loop.run_until_complete(entry("POST", "/reload"))
    assert ask("admin", COMMAND)["source"] == "example"
    loop.run_until_complete(entry("DELETE"))
    assert "home-3d-dashboard" not in ask("admin", "get_panels")
    with pytest.raises(CommandError) as err:
        ask("admin", COMMAND)
    assert err.value.args[0] == "not_loaded"


def test_no_errors_in_the_log(server):
    text = (server.folder / "output.txt").read_text()
    assert not [line for line in text.splitlines() if "home_3d_dashboard" in line and "ERROR" in line]
