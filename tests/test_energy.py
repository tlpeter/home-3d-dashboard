"""The Energy page: the numbers, and who may see them."""

import asyncio
from datetime import datetime, timedelta
import json
from zoneinfo import ZoneInfo

import pytest

import energy_demo
from ha_server import CommandError, Server
from test_house import prices

ENERGY, CHARGER, SAVE, STAFF = (f"home_3d_dashboard/{name}" for name in ("energy", "set_charger", "staff_save", "staff"))
HOME = ZoneInfo("Europe/Amsterdam")
MIDNIGHT = datetime(2026, 3, 1, tzinfo=HOME)


# --- without Home Assistant


@pytest.mark.parametrize("attributes", [
    {"prices": [{"start_time": "2026-02-28T23:00:00.000Z", "price": 0.2}, {"start_time": "2026-03-01T00:00:00.000Z", "price": 0.3}, {"start_time": "2026-02-28T22:00:00.000Z", "price": 9}]},
    {"raw_today": [{"start": MIDNIGHT, "end": None, "value": 0.2}], "raw_tomorrow": [{"start": MIDNIGHT + timedelta(hours=1), "value": 0.3}]},
    {"forecast": [{"datetime": "2026-03-01T00:00:00", "electricity_price": 0.2}, {"datetime": "2026-03-01T01:00:00", "electricity_price": 0.3}, {"datetime": "no", "electricity_price": 1}, 7, {"datetime": "2026-03-01T02:00:00", "electricity_price": "x"}]},
])
def test_prices_of_several_integrations(attributes):
    slots = prices.read_prices(attributes, MIDNIGHT)
    assert [slot["price"] for slot in slots] == [0.2, 0.3]
    assert datetime.fromisoformat(slots[0]["start"]) == MIDNIGHT


def test_no_prices():
    for attributes in ({}, {"prices": "none"}, {"prices": [1, 2]}, {"today": [0.1, 0.2]}):
        assert prices.read_prices(attributes, MIDNIGHT) == []


def test_the_right_power_sensor():
    pick = prices.pick_power
    assert pick("sensor.p1_energy_import", ["sensor.p1_power_phase_1", "sensor.p1_power"]) == ("sensor.p1_power", None)
    assert pick("sensor.meter_energy_import", ["sensor.meter_production_power", "sensor.meter_power"]) == ("sensor.meter_power", None)
    # Two one-way sensors: what goes back must be taken off.
    both = ["sensor.dsmr_power_production", "sensor.dsmr_power_consumption", "sensor.dsmr_power_consumption_phase_l1"]
    assert pick("sensor.dsmr_energy_consumption_tarif_1", both) == ("sensor.dsmr_power_consumption", "sensor.dsmr_power_production")
    # A power strip: the socket of this meter.
    assert pick("sensor.strip_socket_2_energy", ["sensor.strip_socket_1_power", "sensor.strip_socket_2_power"])[0] == "sensor.strip_socket_2_power"
    assert pick("sensor.x_energy", []) == (None, None)
    assert prices.device_total(["sensor.s_1_power", "sensor.s_2_power"]) == ["sensor.s_1_power", "sensor.s_2_power"]
    assert prices.device_total(["sensor.m_power", "sensor.m_power_phase_1", "sensor.m_production_power"]) == ["sensor.m_power"]


# --- in a real Home Assistant


@pytest.fixture(scope="module")
def loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
def server(tmp_path_factory, loop):
    server = Server(tmp_path_factory.mktemp("ha"))
    energy_demo.prepare(server)
    loop.run_until_complete(server.start())
    loop.run_until_complete(server.add_dashboard())
    yield server
    server.stop()


async def ask(server, who, command, **data):
    async with server.socket(who) as ws:
        return await ws.call(command, **data)


async def refused(server, who, command, **data):
    with pytest.raises(CommandError) as err:
        await ask(server, who, command, **data)
    return err.value.args[0]


async def person(server, access):
    user = next(p["id"] for p in (await ask(server, "admin", STAFF))["people"] if p["name"] == "Test User")
    await ask(server, "admin", SAVE, user=user, access=access)
    await server.login()
    return user


def access(**more):
    return {"role": "own", "pages": ["house", "energy"], "rooms": {}, "types": {}, "devices": {}} | more


def test_energy_page(server, loop):
    async def test():
        # Nothing is set up yet: say so, and show no empty parts.
        page = await ask(server, "admin", ENERGY)
        assert page["ready"] is False
        assert "totals" not in page

        async with server.socket("admin") as ws:
            await energy_demo.fill(ws)
        for _ in range(30):
            page = await ask(server, "admin", ENERGY)
            if page.get("totals") and page["totals"][0]["used_month"] is not None and page["devices"][0]["today"] is not None:
                break
            await asyncio.sleep(3)
        today, month = energy_demo.hours()
        assert page["now"] == {"grid": 1500, "home": 1500}  # no solar panels, so they are not there
        assert page["price"]["now"] == 0.25
        assert len(page["price"]["slots"]) == 48
        rows = {row["kind"]: row for row in page["totals"]}
        assert set(rows) == {"grid", "back", "gas"}
        assert rows["grid"]["used_month"] == pytest.approx(month * 0.5, abs=1.1)
        assert rows["grid"]["used_today"] == pytest.approx(today * 0.5, abs=1.1)
        assert rows["grid"]["cost_month"] == pytest.approx(month * 0.12, abs=0.3)
        assert rows["gas"]["cost_month"] is None
        devices = {d["name"]: d for d in page["devices"]}
        assert set(devices) == {"Boiler", "Fridge plug", "Cooker"}  # the cooker is only there once
        assert (devices["Boiler"]["power"], devices["Fridge plug"]["power"], devices["Boiler"]["room"]) == (1200, 80, "kitchen")
        assert devices["Cooker"]["today"] == pytest.approx(today * 0.03, abs=0.07)
        assert page["rooms"] == {"kitchen": 1280, "bedroom": 0}  # not the study: that is the meter of the whole house
        assert [line["id"] for line in page["charger"]] == ["sensor.test_charger_status", "sensor.test_charger_power"]

    loop.run_until_complete(asyncio.wait_for(test(), 200))


def test_choose_the_charger(server, loop):
    async def test():
        for wrong in ("x", ["light.bed_light"], ["sensor.a"] * 13, [1]):
            assert await refused(server, "admin", CHARGER, entities=wrong) == "invalid_format"
        assert await refused(server, "admin", CHARGER) == "invalid_format"
        await ask(server, "admin", CHARGER, entities=["sensor.test_charger_wi_fi", "sensor.gone"])
        page = await ask(server, "admin", ENERGY)
        assert [(line["state"], line["unit"]) for line in page["charger"]] == [("80", "%")]
        assert page["charger_chosen"] is True
        await ask(server, "admin", CHARGER, entities=None)
        assert len((await ask(server, "admin", ENERGY))["charger"]) == 2

    loop.run_until_complete(test())


def test_who_may_see_energy(server, loop):
    async def test():
        # An ordinary user may not.
        assert await refused(server, "user", ENERGY) == "unauthorized"
        assert await refused(server, "user", CHARGER, entities=None) == "unauthorized"
        try:
            # Restricted, without the page: no. Not by the ways of Home Assistant itself either.
            user = await person(server, access(pages=["house"], rooms={"kitchen": 2}, types={"light": 2}))
            assert await refused(server, "user", ENERGY) == "unauthorized"
            assert await refused(server, "admin", ENERGY, as_user=user) == "unauthorized"
            for command, data in (("energy/get_prefs", {}), ("energy/info", {}), ("recorder/list_statistic_ids", {}), ("recorder/statistic_during_period", {"statistic_id": "sensor.test_meter_energy_import"})):
                assert await refused(server, "user", command, **data)
            # With the page: the whole house together, but only the devices of open rooms.
            await person(server, access(rooms={"bedroom": 1}))
            page = await ask(server, "user", ENERGY)
            assert page["now"]["home"] == 1500
            assert [d["name"] for d in page["devices"]] == ["Cooker"]
            assert set(page["rooms"]) == {"bedroom"}
            assert "Boiler" not in json.dumps(page)
            assert page == await ask(server, "admin", ENERGY, as_user=user)
            assert await refused(server, "user", CHARGER, entities=None)
            assert await refused(server, "user", "energy/get_prefs")
            assert "sensor.water_heater_power" not in {s["entity_id"] for s in await ask(server, "user", "get_states")}
        finally:
            await person(server, None)

    loop.run_until_complete(asyncio.wait_for(test(), 100))
