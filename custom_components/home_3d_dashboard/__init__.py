"""Home 3D Dashboard.

The panel and the data are for admins, and for people that an admin gave
access. The files in `frontend/` can be read without logging in, so they never
contain anything about a real house.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Event, HomeAssistant
from homeassistant.helpers import entity_registry as er

from .const import DOMAIN, PANEL_ELEMENT, PANEL_URL, STATIC_URL
from .energy import ws_energy, ws_set_charger
from .staff import KEY as KEY_STAFF, Staff, ws_house, ws_staff, ws_staff_save, ws_staff_undo
from .view import GroundView, HouseView
from .websocket import rename_place, ws_set_devices, ws_set_light

KEY_READY = f"{DOMAIN}_ready"
FRONTEND = Path(__file__).parent / "frontend"


def _files_address() -> str:
    """The address of the files. Every version has its own.

    Browsers keep files. With one address for all versions they mixed old files
    with new ones after an update, and then the panel broke.
    """
    content = hashlib.sha256()
    for file in sorted(FRONTEND.glob("*.js")):
        content.update(file.name.encode() + file.read_bytes())
    return f"{STATIC_URL}/{content.hexdigest()[:12]}"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Add the panel to the sidebar."""
    # These two cannot be removed again, so they are added once per start.
    if KEY_READY not in hass.data:
        address = await hass.async_add_executor_job(_files_address)
        await hass.http.async_register_static_paths([StaticPathConfig(address, str(FRONTEND), True)])
        for command in (ws_house, ws_set_devices, ws_set_light, ws_energy, ws_set_charger, ws_staff, ws_staff_save, ws_staff_undo):
            websocket_api.async_register_command(hass, command)
        hass.http.register_view(GroundView())
        hass.http.register_view(HouseView())
        hass.data[KEY_READY] = address

    staff = hass.data[KEY_STAFF] = Staff(hass)
    await staff.start()

    async def renamed(event: Event) -> None:
        old, new = event.data.get("old_entity_id"), event.data["entity_id"]
        if old and old.startswith("light."):
            await rename_place(hass, old, new)

    entry.async_on_unload(hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, renamed))

    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title="3D Dashboard",
        sidebar_icon="mdi:home-floor-3",
        module_url=f"{hass.data[KEY_READY]}/panel.js",
        require_admin=True,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Lock restricted people, because nothing guards them now, and remove the panel."""
    await hass.data.pop(KEY_STAFF).stop()
    frontend.async_remove_panel(hass, PANEL_URL)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Give restricted people their old groups back. Their accounts stay locked."""
    staff = Staff(hass)
    staff.people = (await staff.store.async_load() or {}).get("people", {})
    await staff.remove()
