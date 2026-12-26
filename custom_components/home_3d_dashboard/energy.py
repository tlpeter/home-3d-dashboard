"""The Energy page: what the house uses now, today and this month.

It uses the energy settings of Home Assistant. What is not set up there is left
out. A restricted person only gets this when an admin opened the Energy page,
and then only the devices and rooms that are open.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
import json
from pathlib import Path
import time
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.components.sensor import SensorDeviceClass
from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT, UnitOfPower
from homeassistant.core import HomeAssistant, callback, valid_entity_id
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.translation import async_translate_state
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import PowerConverter

from . import permissions
from .choices import is_device_list
from .const import DOMAIN, HOUSE_FOLDER
from .house import HouseError
from .prices import device_total, pick_power, read_prices
from .staff import get_staff
from .upload import write_file

SETTINGS_FILE = "energy.json"
KEY = f"{DOMAIN}_energy"
KEEP = 60  # seconds that the sums of today and this month are kept
MAX_CHARGER = 12
CHARGERS = {
    "alfen_wallbox", "chargepoint", "easee", "evse", "go_echarger", "goecharger_api2", "keba", "ocpp", "ohme",
    "openevse", "peblar", "tesla_wall_connector", "v2c", "wallbox", "webasto", "zaptec",
}
CHARGER_PARTS = ("_status", "_power", "_session_energy")


def load_charger(folder: Path) -> list[str] | None:
    """What the admin chose to show for the charger. None: find it."""
    try:
        chosen = json.loads((folder / SETTINGS_FILE).read_text(encoding="utf-8")).get("charger")
    except (OSError, ValueError, AttributeError, RecursionError):
        return None
    return chosen if is_device_list(chosen) else None


def save_charger(folder: Path, chosen: list[str] | None) -> None:
    """Remember what to show for the charger."""
    folder.mkdir(exist_ok=True)
    write_file(folder / SETTINGS_FILE, json.dumps({"version": 1, "charger": chosen}, indent=2).encode())


class Energy:
    """Collects the numbers. Sums from the database are kept for a minute."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Nothing is read until somebody opens the page."""
        self.hass = hass
        self.sums: dict[str, tuple[float | None, float | None]] = {}
        self.when = 0.0
        self.what: tuple[Any, ...] = ()
        self.busy = asyncio.Lock()

    # --- settings and sums

    async def settings(self) -> dict[str, Any] | None:
        """The energy settings of Home Assistant."""
        if "energy" not in self.hass.config.components:
            return None
        from homeassistant.components.energy.data import async_get_manager  # noqa: PLC0415

        manager = await async_get_manager(self.hass)
        return manager.data if manager.data and manager.data.get("energy_sources") else None

    async def sum_up(self, wanted: list[str]) -> dict[str, tuple[float | None, float | None]]:
        """How much every meter counted today and this month."""
        today = dt_util.start_of_local_day()
        async with self.busy:
            what = (*wanted, today)
            if self.what != what or time.monotonic() - self.when > KEEP:
                from homeassistant.components.recorder import get_instance  # noqa: PLC0415

                self.sums = await get_instance(self.hass).async_add_executor_job(self._read, wanted, today)
                self.when, self.what = time.monotonic(), what
            return self.sums

    def _read(self, wanted: list[str], today: datetime) -> dict[str, tuple[float | None, float | None]]:
        from homeassistant.components.recorder.statistics import statistic_during_period  # noqa: PLC0415

        def change(start: datetime, meter: str) -> float | None:
            units = {"energy": "kWh", "volume": "m³"}
            return statistic_during_period(self.hass, dt_util.as_utc(start), None, meter, {"change"}, units).get("change")

        return {meter: (change(today, meter), change(today.replace(day=1), meter)) for meter in wanted}

    # --- sensors

    @callback
    def watts(self, entity_id: str | None) -> float | None:
        """The power of a sensor in watt."""
        state = self.hass.states.get(entity_id) if entity_id else None
        try:
            return PowerConverter.convert(float(state.state), state.attributes[ATTR_UNIT_OF_MEASUREMENT], UnitOfPower.WATT)
        except (AttributeError, KeyError, ValueError, TypeError):
            return None
        except Exception:  # noqa: BLE001  a unit that is not power
            return None

    @callback
    def _power_sensors(self, device_id: str) -> list[str]:
        return [e.entity_id for e in er.async_entries_for_device(er.async_get(self.hass), device_id) if _is_power(e)]

    @callback
    def power_of(self, item: dict[str, Any], meter: str) -> tuple[str | None, str | None]:
        """The power sensors for a meter: from the settings, or else of the same device."""
        if rate := item.get("stat_rate"):
            return rate, None
        entry = er.async_get(self.hass).async_get(meter)
        return pick_power(meter, self._power_sensors(entry.device_id)) if entry and entry.device_id else (None, None)

    @callback
    def flow(self, item: dict[str, Any], meter: str | None) -> float | None:
        """The power of a source in watt. What goes back counts as less."""
        if not meter and not item.get("stat_rate"):
            return None
        power, back = self.power_of(item, meter or "")
        value = self.watts(power)
        return value if value is None or not back else value - (self.watts(back) or 0)

    @callback
    def room_of(self, entity_id: str, areas: dict[str, str]) -> str | None:
        """The room of the house that a sensor is in."""
        entry = er.async_get(self.hass).async_get(entity_id)
        if not entry:
            return None
        device = dr.async_get(self.hass).async_get(entry.device_id) if entry.device_id else None
        return areas.get(entry.area_id or (device.area_id if device else None) or "")

    @callback
    def _name(self, meter: str) -> str:
        entry = er.async_get(self.hass).async_get(meter)
        device = dr.async_get(self.hass).async_get(entry.device_id) if entry and entry.device_id else None
        state = self.hass.states.get(meter)
        return (device and (device.name_by_user or device.name)) or (state and state.name) or meter

    # --- the page

    async def page(self, house: dict[str, Any], open_rooms: set[str] | None) -> dict[str, Any]:
        """Everything for the page. `open_rooms`: only show devices in these rooms. None: all."""
        settings = await self.settings()
        folder = Path(self.hass.config.path(HOUSE_FOLDER))
        chosen = await self.hass.async_add_executor_job(load_charger, folder)
        areas = self._areas(house)
        result: dict[str, Any] = {
            "ready": settings is not None,
            "currency": self.hass.config.currency,
            "charger": self.charger(chosen),
            "charger_chosen": chosen is not None,
            "rooms": self.rooms(settings, areas, open_rooms),
        }
        if settings is None:
            return result
        sources = settings["energy_sources"]
        devices = self.devices(settings, areas, open_rooms)
        costs = self.hass.data.get("energy", {}).get("cost_sensors", {})
        rows = self._rows(sources, costs)
        meters = [m for row in rows for m in (*row["meters"], *row["costs"])] + [m for d in devices for m in d["meters"]]
        sums = await self.sum_up(list(dict.fromkeys(meters)))
        for row in rows:
            for key in ("meters", "costs"):
                name = "used" if key == "meters" else "cost"
                for i, when in enumerate(("today", "month")):
                    row[f"{name}_{when}"] = _total([sums[m][i] for m in row[key]])
        for device in devices:
            device["today"] = max((v for m in device["meters"] if (v := sums[m][0]) is not None), default=None)
        public = ("name", "room", "power", "today")
        return result | {
            "now": self.now(sources),
            "price": self.price(sources),
            "totals": [{k: v for k, v in row.items() if k not in ("meters", "costs")} for row in rows],
            "devices": [{key: d[key] for key in public} for d in devices if d["power"] is not None or d["today"] is not None],
        }

    def _areas(self, house: dict[str, Any]) -> dict[str, str]:
        registry, areas = ar.async_get(self.hass), {}
        for room in house["rooms"]:
            name = room["area"]
            area = name and (registry.async_get_area(name) or registry.async_get_area_by_name(name))
            if area:
                areas.setdefault(area.id, room["id"])
        return areas

    @callback
    def now(self, sources: list[dict[str, Any]]) -> dict[str, float | None]:
        """The power of now. The house uses what comes in from everywhere together."""
        parts: dict[str, list[float | None]] = {}
        for source in sources:
            if source["type"] in ("grid", "solar", "battery"):
                parts.setdefault(source["type"], []).append(self.flow(source, source.get("stat_energy_from")))
        flows = {kind: None if None in values else sum(values) for kind, values in parts.items()}
        whole = [self.flow(s, s.get("stat_energy_to")) for s in sources if s["type"] == "home"]
        home = whole[0] if whole and whole[0] is not None else None
        if home is None and flows and None not in flows.values():
            home = max(0, sum(flows.values()))
        return {**flows, "home": home}

    @callback
    def price(self, sources: list[dict[str, Any]]) -> dict[str, Any] | None:
        """The price of electricity now, and per hour when the sensor knows that."""
        grid = next((s for s in sources if s["type"] == "grid" and (s.get("entity_energy_price") or s.get("number_energy_price") is not None)), None)
        if not grid:
            return None
        if not grid.get("entity_energy_price"):
            return {"now": grid["number_energy_price"], "slots": []}
        state = self.hass.states.get(grid["entity_energy_price"])
        if not state:
            return None
        per = 1000 if str(state.attributes.get(ATTR_UNIT_OF_MEASUREMENT, "")).lower().endswith("/mwh") else 1
        try:
            now = float(state.state) / per
        except ValueError:
            now = None
        slots = read_prices(state.attributes, dt_util.start_of_local_day())
        return {"now": now, "slots": [{**slot, "price": slot["price"] / per} for slot in slots]}

    @staticmethod
    def _rows(sources: list[dict[str, Any]], costs: dict[str, str]) -> list[dict[str, Any]]:
        """What to count: electricity, what went back, solar, battery, gas and water."""
        rows: dict[str, dict[str, Any]] = {}

        def add(kind: str, meter: str | None, cost: str | None, unit: str) -> None:
            if meter:
                row = rows.setdefault(kind, {"kind": kind, "unit": unit, "meters": [], "costs": []})
                row["meters"].append(meter)
                if cost := cost or costs.get(meter):
                    row["costs"].append(cost)

        for s in sources:
            if s["type"] == "grid":
                add("grid", s.get("stat_energy_from"), s.get("stat_cost"), "kWh")
                add("back", s.get("stat_energy_to"), s.get("stat_compensation"), "kWh")
            elif s["type"] == "battery":
                add("battery", s.get("stat_energy_from"), None, "kWh")
            elif s["type"] in ("solar", "gas", "water"):
                add(s["type"], s.get("stat_energy_from"), s.get("stat_cost"), "kWh" if s["type"] == "solar" else "m³")
        order = ("grid", "back", "solar", "battery", "gas", "water")
        return [rows[kind] for kind in order if kind in rows]

    @callback
    def devices(self, settings: dict[str, Any], areas: dict[str, str], open_rooms: set[str] | None) -> list[dict[str, Any]]:
        """The devices of the energy settings. Two meters of one device are one line."""
        found: dict[str, dict[str, Any]] = {}
        for item in settings.get("device_consumption", []):
            meter = item["stat_consumption"]
            power, _ = self.power_of(item, meter)
            room = self.room_of(meter, areas) or (self.room_of(power, areas) if power else None)
            if open_rooms is not None and room not in open_rooms:
                continue
            device = found.setdefault(power or meter, {"name": None, "room": room, "power": self.watts(power), "meters": []})
            device["name"] = device["name"] or item.get("name")
            if valid_entity_id(meter) or ":" in meter:
                device["meters"].append(meter)
        for key, device in found.items():
            device["name"] = device["name"] or self._name(device["meters"][0] if device["meters"] else key)
        return list(found.values())

    @callback
    def rooms(self, settings: dict[str, Any] | None, areas: dict[str, str], open_rooms: set[str] | None) -> dict[str, float]:
        """The measured power per room, without the meters of the whole house."""
        registry, skip = er.async_get(self.hass), set()
        for source in (settings or {}).get("energy_sources", []):
            for key, value in source.items():
                if key.startswith("stat_") and isinstance(value, str) and (entry := registry.async_get(value)):
                    skip.add(entry.device_id or entry.entity_id)
        groups: dict[str, list[str]] = {}
        for entry in registry.entities.values():
            owner = entry.device_id or entry.entity_id
            if _is_power(entry) and owner not in skip and entry.platform != "mobile_app":
                groups.setdefault(owner, []).append(entry.entity_id)
        result: dict[str, float] = {}
        for sensors in groups.values():
            for sensor in device_total(sensors):
                room, value = self.room_of(sensor, areas), self.watts(sensor)
                if room and value is not None and (open_rooms is None or room in open_rooms):
                    result[room] = result.get(room, 0) + max(0, value)
        return result

    @callback
    def charger(self, chosen: list[str] | None) -> list[dict[str, Any]]:
        """The lines about the charger: chosen by the admin, or found."""
        lines = []
        for entity_id in self._find_charger() if chosen is None else chosen:
            state, entry = self.hass.states.get(entity_id), er.async_get(self.hass).async_get(entity_id)
            if not state:
                continue
            text = async_translate_state(
                self.hass, state.state, entity_id.partition(".")[0], entry and entry.platform,
                entry and entry.translation_key, state.attributes.get("device_class"),
            )
            lines.append({"id": entity_id, "name": state.name, "state": text, "unit": state.attributes.get(ATTR_UNIT_OF_MEASUREMENT)})
        return lines

    @callback
    def _find_charger(self) -> list[str]:
        """The state, the power and this session of every charger that answers.

        These integrations can also have a meter for the whole house. That has
        no status, or it measures what comes in from the grid.
        """
        devices: dict[str, list[str]] = {}
        for entry in er.async_get(self.hass).entities.values():
            state = self.hass.states.get(entry.entity_id)
            if entry.platform in CHARGERS and entry.domain == "sensor" and state and state.state not in ("unavailable", "unknown"):
                devices.setdefault(entry.device_id or "", []).append(entry.entity_id)
        found: list[str] = []
        for sensors in devices.values():
            if any(s.endswith("_status") for s in sensors) and not any("import" in s for s in sensors):
                found += [s for part in CHARGER_PARTS for s in sensors if s.endswith(part)]
        return found[:MAX_CHARGER]


def _is_power(entry: er.RegistryEntry) -> bool:
    return (
        entry.domain == "sensor"
        and not entry.disabled_by
        and (entry.device_class or entry.original_device_class) == SensorDeviceClass.POWER
    )


def _total(values: list[float | None]) -> float | None:
    known = [value for value in values if value is not None]
    return sum(known) if known else None


def _energy(hass: HomeAssistant) -> Energy:
    return hass.data.setdefault(KEY, Energy(hass))


# --- commands


@websocket_api.websocket_command({"type": f"{DOMAIN}/energy", "as_user": object})
@websocket_api.async_response
async def ws_energy(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """The Energy page. For an admin, and for who got this page from an admin."""
    staff, user = get_staff(hass), connection.user
    if not user.is_admin and not permissions.is_restricted(user):
        connection.send_error(msg["id"], "unauthorized", "You have no access to this.")
        return
    if staff is None or not hass.config_entries.async_loaded_entries(DOMAIN):
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    person = None if user.is_admin else user.id
    if user.is_admin and msg.get("as_user") is not None:
        person = msg["as_user"]
    open_rooms = None
    if person is not None:
        access = staff.people.get(person, {}).get("access") if isinstance(person, str) else None
        if not staff.running or not access or "energy" not in access["pages"]:
            connection.send_error(msg["id"], "unauthorized", "You have no access to this.")
            return
        open_rooms = {room for room, level in access["rooms"].items() if level}
    try:
        _, house, _, _ = await staff.rooms()
    except HouseError:
        connection.send_error(msg["id"], "invalid_house", "The house file has a mistake.")
        return
    connection.send_result(msg["id"], await _energy(hass).page(house, open_rooms))


@websocket_api.websocket_command({"type": f"{DOMAIN}/set_charger", "entities": object})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_charger(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Choose what to show for the charger. `entities` null: find it. Admins only."""
    chosen = msg.get("entities")
    if "entities" not in msg or (
        chosen is not None
        and (
            not is_device_list(chosen)
            or len(chosen) > MAX_CHARGER
            or any(not entity.startswith(("sensor.", "binary_sensor.")) for entity in chosen)
        )
    ):
        connection.send_error(msg["id"], "invalid_format", "These are not sensors.")
        return
    try:
        await hass.async_add_executor_job(save_charger, Path(hass.config.path(HOUSE_FOLDER)), chosen)
    except OSError:
        connection.send_error(msg["id"], "not_saved", "The choice cannot be saved.")
        return
    connection.send_result(msg["id"])
