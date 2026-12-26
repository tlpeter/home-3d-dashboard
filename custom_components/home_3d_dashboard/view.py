"""The photo of the ground, and importing a house. Importing is for admins only."""

from __future__ import annotations

import asyncio
from http import HTTPStatus
from pathlib import Path

from aiohttp import web

from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import DOMAIN, GROUND_URL, HOUSE_FOLDER, HOUSE_URL
from .house import HouseError
from .permissions import is_restricted
from .rooms import read_house
from .staff import get_staff
from .upload import MAX_PHOTO, MAX_UPLOAD, save_house


class GroundView(HomeAssistantView):
    """Send the photo that the house file names."""

    url = GROUND_URL
    name = "api:home_3d_dashboard:ground"
    requires_auth = True

    async def get(self, request: web.Request) -> web.Response:
        """Check who asks, then send the photo."""
        user = request["hass_user"]
        if not user.is_admin and not (is_restricted(user) and user.is_active):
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
        if file.parent != folder or file.stat().st_size > MAX_PHOTO:
            return None
        kind = file.suffix[1:].lower().replace("jpg", "jpeg")
        return f"image/{kind}", file.read_bytes()
    except (HouseError, OSError):
        return None


class HouseView(HomeAssistantView):
    """Import a house from the panel."""

    url = HOUSE_URL
    name = "api:home_3d_dashboard:house"
    requires_auth = True

    def __init__(self) -> None:
        """Only one import at a time."""
        self._busy = asyncio.Lock()

    async def post(self, request: web.Request) -> web.Response:
        """Check who asks, then check and save the house."""
        if not request["hass_user"].is_admin:
            return web.Response(status=HTTPStatus.FORBIDDEN)
        hass = request.app[KEY_HASS]
        if not hass.config_entries.async_loaded_entries(DOMAIN):
            return web.Response(status=HTTPStatus.NOT_FOUND)
        too_big = self.json_message(
            "The file is too big (12 MB at most).", HTTPStatus.REQUEST_ENTITY_TOO_LARGE
        )
        if (request.content_length or 0) > MAX_UPLOAD:
            return too_big
        data = bytearray()
        async for part in request.content.iter_chunked(65536):
            data += part
            if len(data) > MAX_UPLOAD:
                return too_big
        folder = Path(hass.config.path(HOUSE_FOLDER))
        async with self._busy:
            try:
                await hass.async_add_executor_job(save_house, folder, bytes(data))
            except HouseError as err:
                return self.json_message(str(err), HTTPStatus.BAD_REQUEST)
        if staff := get_staff(hass):
            await staff.refresh()
        return self.json_message("The house is imported.")
