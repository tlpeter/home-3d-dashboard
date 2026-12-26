"""One gate for everything that a restricted person asks. What is not listed is refused.

The policy of Home Assistant closes control, but many ways to look around do not
check it. So every request of a restricted person passes here first. Other
people, and the admin, are not touched.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import json
import logging
import re
from types import SimpleNamespace
from typing import Any

from aiohttp import web, web_app

from homeassistant.auth.models import User
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components.frontend import DATA_PANELS
from homeassistant.components.http import KEY_HASS_USER
from homeassistant.const import EVENT_COMPONENT_LOADED
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.json import json_bytes

from .const import DOMAIN, GROUND_URL, PANEL_URL
from .permissions import PREFIX, is_restricted

_LOGGER = logging.getLogger(__name__)
KEY = f"{DOMAIN}_gate"

# Home Assistant filters the answers of these itself, or they say nothing about the house.
OPEN = {
    "ping", "supported_features", "unsubscribe_events", "get_states", "subscribe_entities", "get_services",
    "entity/source", "history/history_during_period", "history/stream",
    "auth/current_user", "auth/sign_path", "auth/refresh_tokens", "auth/delete_refresh_token",
    "auth/delete_all_refresh_tokens", "auth/refresh_token_set_expiry", "config/auth_provider/homeassistant/change_password",
    "frontend/get_themes", "frontend/subscribe_themes", "frontend/get_translations", "frontend/get_icons",
    "frontend/get_version", "frontend/subscribe_extra_js", "frontend/set_user_data",
    "frontend/get_system_data", "frontend/subscribe_system_data",
    "manifest/get", "integration/setup_info", "subscribe_bootstrap_integrations", "sensor/numeric_device_classes",
    "brands/access_token", "recorder/info", "lovelace/resources",
    "mobile_app/push_notification_channel", "mobile_app/push_notification_confirm",
    f"{DOMAIN}/house", f"{DOMAIN}/energy",  # these check the person themselves
}
# These are about one device: only when the person may see it.
PER_ENTITY = {
    "camera/capabilities", "camera/stream", "camera/get_prefs", "camera/webrtc/offer",
    "camera/webrtc/get_client_config", "camera/webrtc/candidate",
}
# Home Assistant answers these, and then we take out what this person may not know.
FILTERED = {
    "config/entity_registry/list_for_display", "config/entity_registry/list", "config/device_registry/list",
    "config/area_registry/list", "config/floor_registry/list", "config/label_registry/list",
    "repairs/list_issues", "persistent_notification/get", "get_config", "get_panels",
    "frontend/get_user_data", "frontend/subscribe_user_data",
}
# Answered, but nothing ever comes.
SILENT = {"persistent_notification/subscribe", "labs/subscribe"}
EVENTS = {
    "state_changed", "themes_updated", "panels_updated", "core_config_updated", "service_registered",
    "service_removed", "component_loaded", "lovelace_updated", "repairs_issue_registry_updated",
    "area_registry_updated", "device_registry_updated", "entity_registry_updated", "floor_registry_updated",
    "label_registry_updated",
}
ON_OFF = {"turn_on", "turn_off", "toggle"}
# What the dashboard can do. Home Assistant checks the device itself.
SERVICES = {
    "light": ON_OFF,
    "switch": ON_OFF,
    "climate": {"set_temperature", "set_hvac_mode", "turn_on", "turn_off"},
    "cover": {"open_cover", "close_cover", "stop_cover", "set_cover_position"},
    "fan": ON_OFF | {"set_percentage"},
    "media_player": {"media_play", "media_pause", "media_stop", "media_play_pause", "volume_set", "volume_mute"},
    "valve": {"open_valve", "close_valve", "stop_valve", "set_valve_position"},
}
PATHS = [
    (re.compile(r"/api/websocket|/api/states|/api/history/period.*|/api/brands/.*|/auth/.*"), None),
    (re.compile(re.escape(GROUND_URL)), None),
    (re.compile(r"/api/mobile_app/registrations"), None),
    (re.compile(r"/api/states/([^/]+)"), "entity"),
    (re.compile(r"/api/(?:camera_proxy|camera_proxy_stream|media_player_proxy)/([^/]+)"), "entity"),
    (re.compile(r"/api/hls/.*"), None),  # the address is a secret that camera/stream gives
    (re.compile(r"/api/services/([^/]+)/([^/]+)"), "service"),
    # The screens themselves. Without a login these are open for anyone too.
    (re.compile(r"/|/(?:static|frontend_latest|frontend_es5|home_3d_dashboard_static)/.*|/[a-z0-9-]+(?:\.[a-z]+)?|/profile/.*"), "screen"),
]
# What the phone app may send: about the phone itself.
PHONE = {
    "update_location", "update_registration", "enable_encryption", "register_sensor", "update_sensor_states",
    "get_config",
}


def _may_see(user: User, entity_id: Any) -> bool:
    return isinstance(entity_id, str) and user.permissions.check_entity(entity_id, POLICY_READ)


def _may_call(domain: Any, service: Any) -> bool:
    return isinstance(domain, str) and isinstance(service, str) and service in SERVICES.get(domain, ())


def _ids(hass: HomeAssistant, user: User) -> tuple[set[str], set[str]]:
    """The devices and areas that belong to what this person may see."""
    entities = [e for e in er.async_get(hass).entities.values() if _may_see(user, e.entity_id)]
    devices = {e.device_id for e in entities if e.device_id}
    registry = dr.async_get(hass)
    found = [device for device in map(registry.async_get, devices) if device]
    return devices, {e.area_id for e in entities if e.area_id} | {d.area_id for d in found if d.area_id}


SECRET_CONFIG = {
    "latitude": 0, "longitude": 0, "elevation": 0, "external_url": None, "internal_url": None, "config_dir": "",
    "allowlist_external_dirs": [], "allowlist_external_urls": [], "whitelist_external_dirs": [],
}


def _only_allowed(hass: HomeAssistant, user: User, msg: dict[str, Any], result: Any) -> Any:
    kind = msg["type"]
    if kind == "config/entity_registry/list_for_display":
        return {**result, "entities": [e for e in result["entities"] if _may_see(user, e["ei"])]}
    if kind == "config/entity_registry/list":
        return [e for e in result if _may_see(user, e["entity_id"])]
    if kind == "config/device_registry/list":
        devices = _ids(hass, user)[0]
        return [d for d in result if d["id"] in devices]
    if kind == "config/area_registry/list":
        areas = _ids(hass, user)[1]
        return [a for a in result if a["area_id"] in areas]
    if kind == "get_config":
        return {key: SECRET_CONFIG.get(key, value) for key, value in result.items()}
    if kind == "get_panels":
        # Our panel is for admins. A restricted person gets it only here.
        panels = {key: value for key, value in result.items() if key == "profile"}
        if panel := hass.data.get(DATA_PANELS, {}).get(PANEL_URL):
            panels[PANEL_URL] = json.loads(json_bytes(panel.to_response())) | {"require_admin": False}
        return panels
    if kind == "frontend/get_user_data":
        return {**(result or {}), "value": _start_page(msg, (result or {}).get("value"))}
    if kind == "repairs/list_issues":
        return {"issues": []}
    return [] if isinstance(result, list) else {}


def _start_page(msg: dict[str, Any], value: Any) -> Any:
    if msg.get("key") == "core":
        return {**(value if isinstance(value, dict) else {}), "default_panel": PANEL_URL}
    return value


class _Filter:
    """Looks like the connection, but takes things out of the answer first."""

    def __init__(self, hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
        self._hass, self._connection, self._msg = hass, connection, msg

    def __getattr__(self, name: str) -> Any:
        return getattr(self._connection, name)

    def send_result(self, msg_id: int, result: Any = None) -> None:
        if self._msg["type"] == "frontend/subscribe_user_data":
            self._connection.send_result(msg_id)
            return
        # An answer can have ready-made pieces of text in it, so make it plain first.
        plain = json.loads(json_bytes(result))
        self._connection.send_result(msg_id, _only_allowed(self._hass, self._connection.user, self._msg, plain))

    def send_event(self, msg_id: int, event: Any = None) -> None:
        if self._msg["type"] == "frontend/subscribe_user_data":
            plain = json.loads(json_bytes(event))
            self._connection.send_event(msg_id, {**plain, "value": _start_page(self._msg, plain.get("value"))})

    def send_message(self, msg: Any) -> None:
        plain = json.loads(msg) if isinstance(msg, bytes | str) else msg
        if plain.get("type") == "event":
            self.send_event(plain["id"], plain.get("event"))
        elif plain.get("success"):
            self.send_result(plain["id"], plain.get("result"))
        else:
            self._connection.send_message(plain)


def _allowed(user: User, msg: dict[str, Any]) -> bool:
    kind = msg["type"]
    return (
        kind in OPEN
        or (kind in PER_ENTITY and _may_see(user, msg.get("entity_id")))
        or (kind == "subscribe_events" and msg.get("event_type") in EVENTS)
        or (kind == "call_service" and _may_call(msg.get("domain"), msg.get("service")))
    )


def _behind_gate(handler: Callable[..., Any]) -> Callable[..., Any]:
    @callback
    def check(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> Any:
        user = connection.user
        if not is_restricted(user):
            return handler(hass, connection, msg)
        if user.is_active:
            if msg["type"] in FILTERED:
                return handler(hass, _Filter(hass, connection, msg), msg)
            if msg["type"] in SILENT:
                connection.subscriptions[msg["id"]] = lambda: None
                return connection.send_result(msg["id"])
            if _allowed(user, msg):
                return handler(hass, connection, msg)
        return connection.send_error(msg["id"], "unauthorized", "You have no access to this.")

    return check


class Gate(dict):
    """The commands of Home Assistant. One that is added later is behind the gate too."""

    def get(self, kind: str, default: Any = None) -> Any:
        """Give the command, with the gate in front of it."""
        if not (found := super().get(kind, default)):
            return found
        handler, schema = found
        return _behind_gate(handler), schema


class GateKeeper:
    """Puts the gate in place once, and knows the open streams."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Remember Home Assistant."""
        self.hass = hass
        self.streams: dict[str, set[asyncio.Task[Any]]] = {}
        self.phones = False

    @callback
    def install(self) -> None:
        """Put the gate in front of commands, web addresses and phones."""
        old = self.hass.data["websocket_api"]
        self.hass.data["websocket_api"] = Gate(old)
        # Connections that are open already keep the old list, so close that too.
        for kind, (handler, schema) in list(old.items()):
            old[kind] = (_behind_gate(handler), schema)
        app = self.hass.http.app
        self.middleware = self._make_middleware()
        # The web server runs already, so its own list is closed.
        app._middlewares_handlers = ((self.middleware, True), *app._middlewares_handlers)  # noqa: SLF001
        app._run_middlewares = True  # noqa: SLF001
        web_app._cached_build_middleware.cache_clear()  # noqa: SLF001
        self._phones()
        self.hass.bus.async_listen(EVENT_COMPONENT_LOADED, self._phones)

    @callback
    def _phones(self, event: Event | None = None) -> None:
        """The phone app sends its commands without a login, also through the cloud."""
        if self.phones or "mobile_app" not in self.hass.config.components:
            return
        from homeassistant.components.mobile_app import webhook  # noqa: PLC0415

        for kind, handler in list(webhook.WEBHOOK_COMMANDS.items()):
            webhook.WEBHOOK_COMMANDS[kind] = self._phone_gate(kind, handler)
        self.phones = True

    def _phone_gate(self, kind: str, handler: Callable[..., Any]) -> Callable[..., Any]:
        async def check(hass: HomeAssistant, entry: Any, data: Any) -> Any:
            user = await hass.auth.async_get_user(entry.data["user_id"])
            if user is None or is_restricted(user):
                allowed = user is not None and user.is_active and (
                    kind in PHONE
                    or (kind == "call_service" and isinstance(data, dict) and _may_call(data.get("domain"), data.get("service")))
                    or (kind == "stream_camera" and isinstance(data, dict) and _may_see(user, data.get("camera_entity_id")))
                )
                if not allowed:
                    return web.json_response({"success": False}, status=403)
            return await handler(hass, entry, data)

        return check

    def _phone_user(self, path: str) -> str | None:
        entries = self.hass.data.get("mobile_app", {}).get("config_entries", {})
        entry = entries.get(path.removeprefix("/api/webhook/"))
        return entry.data.get("user_id") if entry else None

    def _make_middleware(self) -> Callable[..., Any]:
        @web.middleware
        async def gate(request: web.Request, handler: Callable[..., Any]) -> web.StreamResponse:
            path = request.path
            if path.startswith("/api/webhook/") and not self.phones and (user_id := self._phone_user(path)):
                if is_restricted(await self.hass.auth.async_get_user(user_id)):
                    return web.Response(status=403)
            user = request.get(KEY_HASS_USER)
            if not is_restricted(user):
                return await handler(request)
            if not user.is_active or not self._open(user, request):
                return web.Response(status=403)
            task = asyncio.current_task()
            tasks = self.streams.setdefault(user.id, set())
            tasks.add(task)
            try:
                return await handler(request)
            finally:
                tasks.discard(task)

        return gate

    @staticmethod
    def _open(user: User, request: web.Request) -> bool:
        for pattern, kind in PATHS:
            if not (match := pattern.fullmatch(request.path)):
                continue
            if (
                kind is None
                or (kind == "screen" and request.method in ("GET", "HEAD"))
                or (kind == "entity" and request.method in ("GET", "HEAD") and _may_see(user, match[1]))
                or (kind == "service" and _may_call(match[1], match[2]))
            ):
                return True
        return False

    @callback
    def end_streams(self, user_id: str) -> None:
        """Stop pictures that are still being sent, such as a camera."""
        for task in list(self.streams.get(user_id, ())):
            if task is not asyncio.current_task():
                task.cancel()

    @callback
    def find_problem(self, user: User) -> str | None:
        """Try the gate with somebody who does not exist."""
        nobody = SimpleNamespace(
            is_active=True, groups=[SimpleNamespace(id=PREFIX + "nobody")], permissions=SimpleNamespace(check_entity=lambda *_: False)
        )
        answers: list[str] = []
        connection = SimpleNamespace(user=nobody, send_error=lambda _id, code, _text: answers.append(code))
        commands = self.hass.data["websocket_api"]
        for kind in ("render_template", "call_service"):
            if not (found := commands.get(kind)):
                return "commands"
            found[0](self.hass, connection, {"id": 1, "type": kind, "domain": "shell_command", "service": "x"})
        if answers != ["unauthorized"] * 2:
            return "commands"
        app = self.hass.http.app
        if not getattr(app, "_run_middlewares", False) or app._middlewares_handlers[0][0] is not self.middleware:  # noqa: SLF001
            return "web addresses"
        if "mobile_app" in self.hass.config.components and not self.phones:
            return "phones"
        return None


@callback
def get_gate(hass: HomeAssistant) -> GateKeeper:
    """The gate. It is put in place the first time, and then stays."""
    if KEY not in hass.data:
        keeper = GateKeeper(hass)
        keeper.install()
        hass.data[KEY] = keeper
    return hass.data[KEY]
