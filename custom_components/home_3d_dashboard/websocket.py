"""Choosing the devices of a room, and the places of its lights."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .choices import (
    apply_choice,
    is_device_list,
    load_choices,
    make_choice,
    save_choices,
)
from .const import DOMAIN, HOUSE_FOLDER
from .house import HouseError
from .lights import is_place, load_places, rename_light, save_places
from .rooms import read_house, room_entities
from .staff import get_staff

_LOGGER = logging.getLogger(__name__)
SAVING = asyncio.Lock()  # one change at a time


@websocket_api.websocket_command(
    {"type": f"{DOMAIN}/set_devices", "room": object, "entities": object}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_devices(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Choose the devices of a room. Without `entities`: back to the standard list."""
    if not hass.config_entries.async_loaded_entries(DOMAIN):
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    room, wanted = msg.get("room"), msg.get("entities")
    if wanted is not None and not is_device_list(wanted):
        connection.send_error(msg["id"], "invalid_format", "This is not a list of devices.")
        return
    folder = Path(hass.config.path(HOUSE_FOLDER))
    async with SAVING:
        try:
            _, house, choices = await hass.async_add_executor_job(_read_all, hass)
            standard = room_entities(hass, house)
            if not isinstance(room, str) or room not in standard:
                connection.send_error(msg["id"], "not_found", "There is no such room.")
                return
            choice = None if wanted is None else make_choice(standard[room], wanted)
            choices.pop(room, None)
            if choice:
                choices[room] = choice
            await hass.async_add_executor_job(save_choices, folder, choices)
        except HouseError as err:
            connection.send_error(msg["id"], "invalid_house", str(err))
            return
        except OSError:
            connection.send_error(msg["id"], "not_saved", "The devices cannot be saved.")
            return
    if staff := get_staff(hass):
        await staff.refresh()
    connection.send_result(
        msg["id"],
        {"entities": apply_choice(standard[room], choice), "changed": bool(choice)},
    )


@websocket_api.websocket_command(
    {"type": f"{DOMAIN}/set_light", "room": object, "entity": object, "place": object, "shown": object}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set_light(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Show a light in the 3D house. `place` null: the dashboard chooses. `shown` false: hide it."""
    if not hass.config_entries.async_loaded_entries(DOMAIN):
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    room, entity, place = msg.get("room"), msg.get("entity"), msg.get("place")
    shown = msg.get("shown", True)
    if not isinstance(shown, bool) or (shown and "place" not in msg) or (place is not None and not is_place(place)):
        connection.send_error(msg["id"], "invalid_format", "This is not a place.")
        return
    folder = Path(hass.config.path(HOUSE_FOLDER))
    async with SAVING:
        try:
            _, house, choices = await hass.async_add_executor_job(_read_all, hass)
            standard = room_entities(hass, house)
            if (
                not isinstance(room, str)
                or not isinstance(entity, str)
                or not entity.startswith("light.")
                or entity not in apply_choice(standard.get(room, []), choices.get(room))
            ):
                connection.send_error(msg["id"], "not_found", "There is no such light in this room.")
                return
            places = await hass.async_add_executor_job(load_places, folder)
            lights = places.setdefault(room, {})
            lights.pop(entity, None)
            if shown:
                lights[entity] = place
            await hass.async_add_executor_job(save_places, folder, places)
        except HouseError as err:
            connection.send_error(msg["id"], "invalid_house", str(err))
            return
        except OSError:
            connection.send_error(msg["id"], "not_saved", "The place cannot be saved.")
            return
    connection.send_result(msg["id"], {"lights": lights})


async def rename_place(hass: HomeAssistant, old: str, new: str) -> None:
    """A light keeps its place when it gets another name."""
    async with SAVING:
        try:
            await hass.async_add_executor_job(rename_light, Path(hass.config.path(HOUSE_FOLDER)), old, new)
        except OSError:
            _LOGGER.warning("The place of a light could not be saved under its new name")


def _read_all(
    hass: HomeAssistant,
) -> tuple[str, dict[str, Any], dict[str, dict[str, list[str]]]]:
    return *read_house(hass), load_choices(Path(hass.config.path(HOUSE_FOLDER)))
