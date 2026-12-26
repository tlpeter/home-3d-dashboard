"""One gate for everything a restricted person asks. What is not listed is refused."""

import json
import re

from aiohttp import web, web_app

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.http import KEY_HASS_USER
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.json import json_bytes

PREFIX = "proof-"
# Home Assistant already filters the answers of these, or they say nothing about the house.
OPEN = {
    "ping", "supported_features", "unsubscribe_events", "auth/current_user", "auth/sign_path", "auth/refresh_tokens", "auth/delete_refresh_token",
    "get_states", "subscribe_entities", "get_services", "entity/source", "history/history_during_period", "history/stream",
    "frontend/get_themes", "frontend/subscribe_themes", "frontend/get_translations", "frontend/get_icons", "frontend/get_version", "frontend/subscribe_extra_js",
    "frontend/get_user_data", "frontend/set_user_data", "frontend/subscribe_user_data", "frontend/get_system_data", "frontend/subscribe_system_data",
    "manifest/get", "integration/setup_info", "subscribe_bootstrap_integrations", "sensor/numeric_device_classes", "home_3d_dashboard/house", "brands/access_token", "recorder/info", "lovelace/resources",
}
# These are about one entity: only when it may be seen.
PER_ENTITY = {"camera/capabilities", "camera/stream", "camera/get_prefs", "camera/webrtc/offer", "camera/webrtc/get_client_config", "camera/webrtc/candidate", "weather/subscribe_forecast", "timer_list/subscribe", "timer_list/list"}
EVENTS = {"state_changed", "themes_updated", "panels_updated", "core_config_updated", "service_registered", "service_removed", "component_loaded", "lovelace_updated", "repairs_issue_registry_updated", "area_registry_updated", "device_registry_updated", "entity_registry_updated", "floor_registry_updated", "label_registry_updated"}
SERVICES = {"light", "switch", "climate", "cover", "fan", "media_player", "valve"}
PANELS = {"home-3d-dashboard", "profile"}
PATHS = [
    (re.compile(r"/api/(websocket|states|history/period.*|brands/.*)"), None),
    (re.compile(r"/api/states/([^/]+)"), "entity"),
    (re.compile(r"/api/(?:camera_proxy|camera_proxy_stream|media_player_proxy|image_proxy)/([^/]+)"), "entity"),
    (re.compile(r"/api/services/([^/]+)/[^/]+"), "service"),
]


def restricted(user):
    return user is not None and any(g.id.startswith(PREFIX) for g in user.groups)


def may_see(user, entity_id):
    return isinstance(entity_id, str) and user.permissions.check_entity(entity_id, POLICY_READ)


def seen_entities(hass, user):
    return [e for e in er.async_get(hass).entities.values() if may_see(user, e.entity_id)]


def names(hass, user):
    """The ids of the devices and areas that belong to the allowed entities."""
    entities = seen_entities(hass, user)
    devices = {e.device_id for e in entities if e.device_id}
    found = [d for d in (dr.async_get(hass).async_get(i) for i in devices) if d]
    return devices, {e.area_id for e in entities if e.area_id} | {d.area_id for d in found if d.area_id}


def only_allowed(hass, user, kind, result):
    """Take out of an answer of Home Assistant what this person may not know."""
    if kind == "config/entity_registry/list_for_display":
        return {**result, "entities": [e for e in result["entities"] if may_see(user, e["ei"])]}
    if kind == "config/entity_registry/list":
        return [e for e in result if may_see(user, e["entity_id"])]
    if kind == "config/device_registry/list":
        return [d for d in result if d["id"] in names(hass, user)[0]]
    if kind == "config/area_registry/list":
        return [a for a in result if a["area_id"] in names(hass, user)[1]]
    if kind == "get_config":
        secret = {"latitude": 0, "longitude": 0, "elevation": 0, "external_url": None, "internal_url": None, "config_dir": "", "allowlist_external_dirs": [], "allowlist_external_urls": [], "whitelist_external_dirs": []}
        return {k: secret.get(k, v) for k, v in result.items()}
    if kind == "get_panels":
        return {k: v for k, v in result.items() if k in PANELS}
    if kind == "repairs/list_issues":
        return {"issues": []}
    return [] if isinstance(result, list) else {}


FILTERED = {"config/entity_registry/list_for_display", "config/entity_registry/list", "config/device_registry/list", "config/area_registry/list", "config/floor_registry/list", "config/label_registry/list", "repairs/list_issues", "persistent_notification/get", "get_config", "get_panels"}
SILENT = {"persistent_notification/subscribe", "labs/subscribe"}  # answered, but nothing ever comes
refused = []


class Filter:
    """Looks like the connection, but takes things out of the answer first."""

    def __init__(self, hass, connection, kind):
        self._hass, self._connection, self._kind = hass, connection, kind

    def __getattr__(self, name):
        return getattr(self._connection, name)

    def send_result(self, msg_id, result=None):
        # Home Assistant puts ready-made pieces of text in an answer, so make it plain first.
        plain = json.loads(json_bytes(result))
        self._connection.send_result(msg_id, only_allowed(self._hass, self._connection.user, self._kind, plain))

    def send_message(self, msg):
        if isinstance(msg, (bytes, str)):
            msg = json.loads(msg)
        if msg.get("success"):
            self.send_result(msg["id"], msg["result"])
        elif msg.get("success") is False:
            self._connection.send_message(msg)
        # Anything else, such as an event, stays here.


class Gate(dict):
    """The list of commands of Home Assistant. A command that comes in later is behind it too."""

    def get(self, kind, default=None):
        found = super().get(kind, default)
        if not found:
            return found
        handler, schema = found

        def check(hass, connection, msg):
            user = connection.user
            if not restricted(user):
                return handler(hass, connection, msg)
            if kind == "get_panels" and (panel := hass.data["frontend_panels"].get("home-3d-dashboard")):
                panel.require_admin = False  # only in this proof: the real panel stays for admins
            if kind in FILTERED:
                return handler(hass, Filter(hass, connection, kind), msg)
            if kind in SILENT:
                connection.subscriptions[msg["id"]] = lambda: None
                return connection.send_result(msg["id"])
            allowed = (
                kind in OPEN
                or (kind in PER_ENTITY and may_see(user, msg.get("entity_id")))
                or (kind == "subscribe_events" and msg.get("event_type") in EVENTS)
                or (kind == "call_service" and msg.get("domain") in SERVICES)
            )
            if allowed:
                return handler(hass, connection, msg)
            refused.append(f"{kind} {msg.get('event_type') or msg.get('domain') or ''}")
            return connection.send_error(msg["id"], "unauthorized", "Not allowed.")

        return check, schema


def phone_user(hass, path):
    """A phone app has no login in its requests, but its registration has a person."""
    entry = hass.data.get("mobile_app", {}).get("config_entries", {}).get(path.removeprefix("/api/webhook/"))
    return entry and entry.data.get("user_id")


def add(hass):
    hass.data["websocket_api"] = Gate(hass.data["websocket_api"])

    @web.middleware
    async def gate(request, handler):
        path, user = request.path, request.get(KEY_HASS_USER)
        if path.startswith("/api/webhook/") and (user_id := phone_user(hass, path)):
            user = await hass.auth.async_get_user(user_id)
            if restricted(user):
                return web.Response(status=403)
        if restricted(user) and path.startswith("/api/"):
            for pattern, kind in PATHS:
                if match := pattern.fullmatch(path):
                    if kind is None or (kind == "entity" and may_see(user, match[1])) or (kind == "service" and match[1] in SERVICES):
                        return await handler(request)
            refused.append(path)
            return web.Response(status=403)
        return await handler(request)

    # The web server runs already, so its list is closed. Put the gate right after the login check.
    app = hass.http.app
    app._middlewares_handlers = ((gate, True), *app._middlewares_handlers)
    web_app._cached_build_middleware.cache_clear()
