"""Home 3D Dashboard.

Until the permissions are proven, everything here is for admins only: the panel
and the data. The files in `frontend/` can be read without logging in, so they
never contain anything about a real house.
"""

from __future__ import annotations

from pathlib import Path

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration

from .const import DOMAIN, PANEL_ELEMENT, PANEL_URL, STATIC_URL
from .view import GroundView, HouseView
from .websocket import ws_get_house, ws_set_devices

KEY_READY = f"{DOMAIN}_ready"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Add the panel to the sidebar."""
    # These two cannot be removed again, so they are added once per start.
    if KEY_READY not in hass.data:
        await hass.http.async_register_static_paths(
            [
                StaticPathConfig(
                    STATIC_URL, str(Path(__file__).parent / "frontend"), False
                )
            ]
        )
        websocket_api.async_register_command(hass, ws_get_house)
        websocket_api.async_register_command(hass, ws_set_devices)
        hass.http.register_view(GroundView())
        hass.http.register_view(HouseView())
        hass.data[KEY_READY] = True

    integration = await async_get_integration(hass, DOMAIN)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title="3D Dashboard",
        sidebar_icon="mdi:home-floor-3",
        module_url=f"{STATIC_URL}/panel.js?v={integration.version}",
        require_admin=True,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the panel from the sidebar."""
    frontend.async_remove_panel(hass, PANEL_URL)
    return True
