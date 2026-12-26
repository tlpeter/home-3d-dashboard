"""Who has which access. Only admins can read or change it."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

from homeassistant.auth import EVENT_USER_REMOVED
from homeassistant.auth.models import User
from homeassistant.components import websocket_api
from homeassistant.const import (
    ATTR_DEVICE_CLASS,
    ATTR_ENTITY_ID,
    EVENT_HOMEASSISTANT_STARTED,
    EVENT_HOMEASSISTANT_STOP,
    __version__,
)
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.debounce import Debouncer
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import permissions
from .access import (
    CONTROL,
    ONLY_VIEW,
    VIEW,
    AccessError,
    check_access,
    device_levels,
    filter_house,
    make_policy,
)
from .choices import apply_choice, load_choices
from .const import DOMAIN, HOUSE_FOLDER
from .gate import get_gate
from .house import HouseError
from .lights import load_places
from .rooms import read_house, room_entities

_LOGGER = logging.getLogger(__name__)
KEY = f"{DOMAIN}_staff"
LOG_LENGTH = 50


class Staff:
    """Keeps the access of every restricted person, and puts it in Home Assistant."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Prepare; `start` does the work."""
        self.hass = hass
        self.store: Store[dict[str, Any]] = Store(hass, 1, f"{DOMAIN}.access", private=True, atomic_writes=True)
        self.people: dict[str, dict[str, Any]] = {}
        self.log: list[dict[str, Any]] = []
        self.problem: str | None = None
        self.running = False
        self.policies: dict[str, dict[str, Any]] = {}
        self.busy = asyncio.Lock()
        self._ends: list[CALLBACK_TYPE] = []

    # --- start and stop

    async def start(self) -> None:
        """Put the gate in place, and only then open the accounts."""
        data = await self.store.async_load() or {}
        self.people, self.log = data.get("people", {}), data.get("log", [])
        users = await self.hass.auth.async_get_users()
        someone = next((user for user in users if permissions.can_restrict(user)), None)
        gate = get_gate(self.hass)
        if someone:
            self.problem = permissions.find_problem(self.hass, someone) or gate.find_problem(someone)
        if self.problem:
            _LOGGER.error(
                "Restricted people stay locked: %s of Home Assistant %s do not work as expected",
                self.problem, __version__,
            )
            for user in users:
                if permissions.is_restricted(user) and user.is_active:
                    await self._lock(user)
            await self._save()
            return
        self.running = True
        await self.refresh()
        for user in users:
            if not permissions.is_restricted(user):
                continue
            permissions.close_connections(self.hass, user)
            person = self.people.get(user.id)
            if person and person.pop("locked", False):
                await permissions.unlock(self.hass, user)
        await self._save()
        self._listen()

    @callback
    def _listen(self) -> None:
        # A new device in a room, or another area, changes what people may see.
        later = Debouncer(self.hass, _LOGGER, cooldown=2, immediate=False, function=self.refresh)

        @callback
        def changed(_event: Event) -> None:
            later.async_schedule_call()

        listen = self.hass.bus.async_listen
        self._ends = [
            listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._renamed),
            listen(er.EVENT_ENTITY_REGISTRY_UPDATED, changed),
            listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, changed),
            listen(ar.EVENT_AREA_REGISTRY_UPDATED, changed),
            listen(EVENT_HOMEASSISTANT_STARTED, changed),
            listen(EVENT_USER_REMOVED, self._removed),
            listen(EVENT_HOMEASSISTANT_STOP, self._stopping),
            later.async_shutdown,
        ]

    @callback
    def _renamed(self, event: Event) -> None:
        """A closed device stays closed when it gets another name."""
        if (old := event.data.get("old_entity_id")) and old != event.data["entity_id"]:
            for person in self.people.values():
                devices = person["access"]["devices"]
                if old in devices:
                    devices[event.data["entity_id"]] = devices.pop(old)
            self.store.async_delay_save(self._data, 1)

    async def _removed(self, event: Event) -> None:
        if self.people.pop(event.data["user_id"], None):
            await self._save()

    async def _stopping(self, _event: Event) -> None:
        await self.stop()

    async def stop(self) -> None:
        """Lock everyone who is restricted, until the gate is there again."""
        for end in self._ends:
            end()
        self._ends = []
        self.running = False
        for user in await self.hass.auth.async_get_users():
            if permissions.is_restricted(user) and user.is_active:
                await self._lock(user)
        await self._save()

    async def _lock(self, user: User) -> None:
        self.people.setdefault(user.id, {"access": nothing(), "groups": []})["locked"] = True
        await permissions.lock(self.hass, user)
        permissions.close_connections(self.hass, user)
        get_gate(self.hass).end_streams(user.id)

    async def remove(self) -> None:
        """The integration is removed. Give the old groups back, but leave the accounts locked.

        So nobody gets full access without the admin knowing it. The admin can
        open the account again in Settings, People.
        """
        for user in await self.hass.auth.async_get_users():
            if permissions.is_restricted(user):
                await permissions.lock(self.hass, user)
                await permissions.restore_groups(self.hass, user, self.people.get(user.id, {}).get("groups", []))
        await self.store.async_remove()

    def _data(self) -> dict[str, Any]:
        return {"people": self.people, "log": self.log}

    async def _save(self) -> None:
        await self.store.async_save(self._data())

    # --- devices

    async def rooms(self) -> tuple[str, dict[str, Any], dict[str, list[str]], list[str]]:
        """The house, and the devices of every room with the choices of the admin."""
        folder = Path(self.hass.config.path(HOUSE_FOLDER))
        source, house = await self.hass.async_add_executor_job(read_house, self.hass)
        choices = await self.hass.async_add_executor_job(load_choices, folder)
        standard = room_entities(self.hass, house)
        entities = {room: apply_choice(found, choices.get(room)) for room, found in standard.items()}
        return source, house, entities, [room for room in standard if room in choices]

    async def lights(self) -> dict[str, dict[str, list[float] | None]]:
        """The lights that the admin chose for the 3D house, with their places."""
        return await self.hass.async_add_executor_job(load_places, Path(self.hass.config.path(HOUSE_FOLDER)))

    @callback
    def highest(self, entity_id: str) -> int:
        """Doors, gates, locks, and water and gas valves can only be viewed."""
        domain = entity_id.partition(".")[0]
        if domain in ONLY_VIEW:
            return VIEW
        if domain not in ("cover", "valve"):
            return CONTROL
        entry, state = er.async_get(self.hass).async_get(entity_id), self.hass.states.get(entity_id)
        if entry is None and state is None:
            return VIEW  # not known yet
        kinds = {
            entry and entry.device_class,
            entry and entry.original_device_class,
            state and state.attributes.get(ATTR_DEVICE_CLASS),
        }
        return VIEW if kinds & {"garage", "gate", "door", "water", "gas"} else CONTROL

    @callback
    def _members(self, entity_id: str) -> list[str]:
        state = self.hass.states.get(entity_id)
        members = state.attributes.get(ATTR_ENTITY_ID) if state else None
        return [m for m in members if isinstance(m, str)] if isinstance(members, list | tuple | set) else []

    async def refresh(self) -> None:
        """Work out again what everybody may do."""
        if not self.running:
            return
        async with self.busy:
            await self._apply()

    async def _apply(self) -> None:
        try:
            _, _, rooms, _ = await self.rooms()
        except HouseError:
            rooms = {}  # nobody can say what belongs where: no access
        for user in await self.hass.auth.async_get_users():
            if not permissions.is_restricted(user):
                continue
            access = self.people.get(user.id, {}).get("access") or nothing()
            policy = make_policy(device_levels(access, rooms, self.highest), self._members, self.highest)
            if self.policies.get(user.id) != policy:
                self.policies[user.id] = policy
                await permissions.set_policy(self.hass, user, policy)
                permissions.close_connections(self.hass, user)
                get_gate(self.hass).end_streams(user.id)

    # --- changes by the admin

    async def change(self, user: User, access: dict[str, Any] | None, by: User, what: str | None = None) -> None:
        """Give a person this access. None: no longer restricted."""
        async with self.busy:
            restricted = permissions.is_restricted(user)
            before = self.people.get(user.id, {}).get("access") if restricted else None
            if access is None:
                if restricted:
                    groups = self.people.get(user.id, {}).get("groups", [])
                    await permissions.restore_groups(self.hass, user, groups)
                self.people.pop(user.id, None)
                self.policies.pop(user.id, None)
            else:
                if not restricted:
                    self.people[user.id] = {"groups": [group.id for group in user.groups]}
                self.people[user.id]["access"] = access
                if not restricted:
                    # First closed, then logged out, so nothing that is open stays open.
                    await permissions.set_policy(self.hass, user, {"entities": {"entity_ids": {}}})
                    self.policies.pop(user.id, None)
                    permissions.log_out(self.hass, user)
                    get_gate(self.hass).end_streams(user.id)
                await self._apply()
            what = what or ("opened" if access is None else "changed" if restricted else "restricted")
            self.log.insert(0, {"time": dt_util.utcnow().isoformat(), "by": by.name, "user": user.id, "name": user.name, "what": what, "before": before})
            del self.log[LOG_LENGTH:]
            await self._save()

    # --- what a person gets to see

    async def house_for(self, access: dict[str, Any], name: str) -> dict[str, Any]:
        """The house with only what this access allows."""
        source, house, rooms, _ = await self.rooms()
        levels = device_levels(access, rooms, self.highest)
        return {
            "source": source,
            "house": filter_house(house, access, levels),
            "entities": {
                room: [e for e in entities if e in levels]
                for room, entities in rooms.items()
                if access["rooms"].get(room)
            },
            "changed": [],
            "lights": {
                room: {light: place for light, place in lights.items() if light in levels}
                for room, lights in (await self.lights()).items()
                if access["rooms"].get(room)
            },
            "me": {"admin": False, "name": name, "pages": access["pages"], "levels": levels},
        }


def nothing() -> dict[str, Any]:
    """No access at all."""
    return {"role": "own", "pages": [], "rooms": {}, "types": {}, "devices": {}}


def get_staff(hass: HomeAssistant) -> Staff | None:
    """The people, when the integration is on."""
    return hass.data.get(KEY)


# --- commands


@websocket_api.websocket_command({"type": f"{DOMAIN}/house", "as_user": object})
@websocket_api.async_response
async def ws_house(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """The house: all of it for an admin, a part for a restricted person, nothing for others."""
    staff, user = get_staff(hass), connection.user
    if not user.is_admin and not permissions.is_restricted(user):
        connection.send_error(msg["id"], "unauthorized", "You have no access to this.")
        return
    if staff is None or not hass.config_entries.async_loaded_entries(DOMAIN):
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    try:
        if user.is_admin and msg.get("as_user") is None:
            source, house, entities, changed = await staff.rooms()
            result = {"source": source, "house": house, "entities": entities, "changed": changed, "lights": await staff.lights(), "me": {"admin": True, "name": user.name}}
        elif user.is_admin:
            person = await _person(hass, msg["as_user"])
            if person is None or not permissions.is_restricted(person):
                connection.send_error(msg["id"], "not_found", "This person is not restricted.")
                return
            result = await staff.house_for(staff.people[person.id]["access"], person.name)
            result["me"]["preview"] = True
        elif not staff.running or user.id not in staff.people:
            connection.send_error(msg["id"], "unauthorized", "You have no access to this.")
            return
        else:
            result = await staff.house_for(staff.people[user.id]["access"], user.name)
    except HouseError as err:
        # Never fall back to the example: that would hide the mistake.
        connection.send_error(msg["id"], "invalid_house", str(err) if user.is_admin else "")
        return
    connection.send_result(msg["id"], result)


async def _person(hass: HomeAssistant, user_id: Any) -> User | None:
    return await hass.auth.async_get_user(user_id) if isinstance(user_id, str) else None


async def _overview(hass: HomeAssistant, staff: Staff) -> dict[str, Any]:
    people = []
    for user in await hass.auth.async_get_users():
        if user.system_generated:
            continue
        restricted = permissions.is_restricted(user)
        people.append(
            {
                "id": user.id,
                "name": user.name or "?",
                "kind": "restricted" if restricted else "open" if permissions.can_restrict(user) else "admin",
                "owner": user.is_owner,
                "active": user.is_active,
                "access": staff.people.get(user.id, {}).get("access") if restricted else None,
            }
        )
    highest = {}
    try:
        _, house, rooms, _ = await staff.rooms()
        rooms_out = [{"id": r["id"], "name": r["name"], "floor": r["floor"], "entities": rooms[r["id"]]} for r in house["rooms"]]
        highest = {entity: staff.highest(entity) for found in rooms.values() for entity in found}
    except HouseError:
        rooms_out = []
    return {
        "people": sorted(people, key=lambda p: (p["kind"] != "admin", p["name"].lower())),
        "rooms": rooms_out,
        "highest": highest,
        "log": [{k: entry[k] for k in ("time", "by", "name", "what")} for entry in staff.log[:10]],
        "can_undo": bool(staff.log),
        "problem": staff.problem,
        "version": __version__,
        "tested": __version__.startswith(permissions.TESTED),
    }


@websocket_api.websocket_command({"type": f"{DOMAIN}/staff"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_staff(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Everybody, and their access. Admins only."""
    if (staff := get_staff(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "The integration is off.")
        return
    connection.send_result(msg["id"], await _overview(hass, staff))


@websocket_api.websocket_command({"type": f"{DOMAIN}/staff_save", "user": object, "access": object})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_staff_save(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Change the access of a person. `access` null: no longer restricted. Admins only."""
    staff = get_staff(hass)
    if staff is None or not staff.running:
        connection.send_error(msg["id"], "not_loaded", "Access cannot be changed now.")
        return
    user = await _person(hass, msg.get("user"))
    if user is None:
        connection.send_error(msg["id"], "not_found", "There is no such person.")
        return
    if not permissions.can_restrict(user):
        connection.send_error(msg["id"], "not_allowed", "An admin cannot be restricted.")
        return
    if "access" not in msg:
        connection.send_error(msg["id"], "invalid_format", "The access is missing.")
        return
    try:
        access = None if msg["access"] is None else check_access(msg["access"])
    except AccessError as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    await staff.change(user, access, connection.user)
    connection.send_result(msg["id"], await _overview(hass, staff))


@websocket_api.websocket_command({"type": f"{DOMAIN}/staff_undo"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_staff_undo(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Undo the last change. Admins only."""
    staff = get_staff(hass)
    if staff is None or not staff.running or not staff.log:
        connection.send_error(msg["id"], "not_found", "There is nothing to undo.")
        return
    last = staff.log[0]
    user = await _person(hass, last["user"])
    if user is None or not permissions.can_restrict(user):
        connection.send_error(msg["id"], "not_found", "This person is no longer there.")
        return
    await staff.change(user, last["before"], connection.user, "undone")
    connection.send_result(msg["id"], await _overview(hass, staff))


__all__ = ["KEY", "Staff", "get_staff", "ws_house", "ws_staff", "ws_staff_save", "ws_staff_undo"]
