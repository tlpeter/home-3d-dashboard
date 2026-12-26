"""Fills a test server with made-up energy settings and history."""

from datetime import UTC, datetime, timedelta
import shutil

from ha_server import ROOT

EXTRA = "energy:\nrecorder:\n  commit_interval: 0\nocpp:\n"
ROOMS = {"Water heater": "kitchen", "Fridge plug": "kitchen", "Cooker": "bedroom", "Test meter": "study"}
GRID = {
    "type": "grid", "stat_energy_from": "sensor.test_meter_energy_import", "stat_energy_to": "sensor.test_meter_energy_export", "stat_cost": "sensor.test_meter_cost",
    "entity_energy_price": "sensor.test_meter_price", "number_energy_price": None, "stat_compensation": None, "entity_energy_price_export": None, "number_energy_price_export": None,
}
GAS = {"type": "gas", "stat_energy_from": "sensor.test_meter_gas", "stat_cost": None, "entity_energy_price": None, "number_energy_price": None}
DEVICES = [
    {"stat_consumption": "sensor.water_heater_energy", "name": "Boiler"}, {"stat_consumption": "sensor.fridge_plug_energy"},
    {"stat_consumption": "sensor.cooker_energy_export", "name": "Cooker"}, {"stat_consumption": "sensor.cooker_energy_import"},
]
PER_HOUR = {"sensor.test_meter_energy_import": 0.5, "sensor.test_meter_gas": 0.1, "sensor.test_meter_cost": 0.12, "sensor.water_heater_energy": 0.2, "sensor.fridge_plug_energy": 0.05, "sensor.cooker_energy_import": 0.03}


def prepare(server) -> None:
    """Before the start: the made-up devices."""
    server.extra += EXTRA
    shutil.copytree(ROOT / "tests" / "demo_energy", server.folder / "custom_components" / "ocpp")


def hours() -> tuple[int, int]:
    """The whole hours since midnight, and since the start of the month."""
    now = datetime.now(UTC)
    return now.hour, (now.day - 1) * 24 + now.hour


async def fill(ws) -> None:
    """After the start: rooms, energy settings and history."""
    names = {d["id"]: d["name"] for d in await ws.call("config/device_registry/list")}
    for device, name in names.items():
        if name in ROOMS:
            await ws.call("config/device_registry/update", device_id=device, area_id=ROOMS[name])
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    first = now.replace(day=1, hour=0) - timedelta(hours=2)
    for meter, step in PER_HOUR.items():
        unit, kind = ("m³", "volume") if "gas" in meter else ("EUR", None) if "cost" in meter else ("kWh", "energy")
        count = int((now - first).total_seconds() // 3600)
        stats = [{"start": (first + timedelta(hours=i)).isoformat(), "state": 100 + step * (i + 1), "sum": step * (i + 1)} for i in range(count)]
        await ws.call("recorder/import_statistics", metadata={"mean_type": 0, "has_sum": True, "name": None, "source": "recorder", "statistic_id": meter, "unit_class": kind, "unit_of_measurement": unit}, stats=stats)
    await ws.call("energy/save_prefs", energy_sources=[GRID, GAS], device_consumption=DEVICES)
