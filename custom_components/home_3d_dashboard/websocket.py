"""Choosing the devices of a room."""

from __future__ import annotations

import asyncio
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
from .rooms import read_house, room_entities
from .staff import get_staff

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


def _read_all(
    hass: HomeAssistant,
) -> tuple[str, dict[str, Any], dict[str, dict[str, list[str]]]]:
    return *read_house(hass), load_choices(Path(hass.config.path(HOUSE_FOLDER)))
