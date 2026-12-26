"""The photo of the ground. Admins only, like everything about the house."""

from __future__ import annotations

from http import HTTPStatus
from pathlib import Path

from aiohttp import web

from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import DOMAIN, GROUND_URL, HOUSE_FOLDER
from .house import HouseError
from .websocket import read_house

MAX_BYTES = 10_000_000


class GroundView(HomeAssistantView):
    """Send the photo that the house file names."""

    url = GROUND_URL
    name = "api:home_3d_dashboard:ground"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        """Check who asks, then send the photo."""
        if not request["hass_user"].is_admin:
            return web.Response(status=HTTPStatus.FORBIDDEN)
        hass = request.app[KEY_HASS]
        if not hass.config_entries.async_loaded_entries(DOMAIN):
            return web.Response(status=HTTPStatus.NOT_FOUND)
        found = await hass.async_add_executor_job(_photo, hass)
        if found is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        kind, body = found
        return web.Response(
            body=body, content_type=kind, headers={"Cache-Control": "no-store"}
        )


def _photo(hass: HomeAssistant) -> tuple[str, bytes] | None:
    try:
        source, house = read_house(hass)
        if source != "own" or not house["ground"]:
            return None
        folder = Path(hass.config.path(HOUSE_FOLDER)).resolve()
        file = (folder / house["ground"]["image"]).resolve()
        # A link to a file somewhere else is not followed.
        if file.parent != folder or file.stat().st_size > MAX_BYTES:
            return None
        kind = file.suffix[1:].lower().replace("jpg", "jpeg")
        return f"image/{kind}", file.read_bytes()
    except (HouseError, OSError):
        return None
