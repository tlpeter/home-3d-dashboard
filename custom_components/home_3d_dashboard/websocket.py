"""The data the panel asks for."""

from __future__ import annotations

from fnmatch import fnmatchcase
import logging
from pathlib import Path
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)

from .const import DOMAIN, HOUSE_FILE, HOUSE_FOLDER
from .house import HouseError, load_house

_LOGGER = logging.getLogger(__name__)
EXAMPLE = Path(__file__).parent / "example_house.json"


@websocket_api.websocket_command({"type": f"{DOMAIN}/house"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_get_house(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Send the house and the entities of every room. Admins only."""
    if not hass.config_entries.async_loaded_entries(DOMAIN):
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    try:
        source, house = await hass.async_add_executor_job(read_house, hass)
    except HouseError as err:
        # Never fall back to the example: that would hide the mistake.
        connection.send_error(msg["id"], "invalid_house", str(err))
        return
    connection.send_result(
        msg["id"],
        {"source": source, "house": house, "entities": room_entities(hass, house)},
    )


def read_house(hass: HomeAssistant) -> tuple[str, dict[str, Any]]:
    """Read the own house, or the example when there is none."""
    own = Path(hass.config.path(HOUSE_FOLDER, HOUSE_FILE))
    if own.exists():
        return "own", load_house(own)
    return "example", load_house(EXAMPLE)


@callback
def room_entities(hass: HomeAssistant, house: dict[str, Any]) -> dict[str, list[str]]:
    """Find the entities of every room: from its area, plus the listed ones."""
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    types = house["types"]
    result: dict[str, list[str]] = {}
    for room in house["rooms"]:
        listed, found = room["entities"], []
        name = room["area"]
        area = name and (areas.async_get_area(name) or areas.async_get_area_by_name(name))
        if area:
            entries = list(er.async_entries_for_area(entities, area.id))
            for device in dr.async_entries_for_area(devices, area.id):
                # An entity with its own area belongs there, not with its device.
                entries += [
                    entry
                    for entry in er.async_entries_for_device(entities, device.id)
                    if entry.area_id is None
                ]
            found += [
                entry.entity_id
                for entry in entries
                if not entry.disabled_by
                and not entry.hidden_by
                and entry.entity_category is None
                and (types is None or entry.domain in types)
            ]
        elif name:
            _LOGGER.warning("House file: there is no area called %s", name)
        left_out = house["exclude"] + room["exclude"]
        # What is listed for this room always stays.
        result[room["id"]] = listed + [
            entity_id
            for entity_id in dict.fromkeys(found)
            if entity_id not in listed
            and not any(fnmatchcase(entity_id, pattern) for pattern in left_out)
        ]
    return result
