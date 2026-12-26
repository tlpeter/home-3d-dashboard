"""What a person may see and do. This file does not use Home Assistant.

A level is 0 (no access), 1 (view) or 2 (control). What is not named is 0.
"""

from __future__ import annotations

from collections.abc import Callable
import re
from typing import Any

from .house import ENTITY

NONE, VIEW, CONTROL = 0, 1, 2
PAGES = ("house", "rooms", "climate", "cameras", "music", "outside", "energy")
KINDS = (
    "light", "climate", "cover", "camera", "media_player", "fan", "valve", "switch", "lock", "sensor",
)
ONLY_VIEW = ("camera", "lock", "sensor")
ROLES = ("family", "child", "guest", "tablet", "own")
MAX_ITEMS = 5000


class AccessError(Exception):
    """The access that somebody sent is not right."""


def check_access(data: Any) -> dict[str, Any]:
    """Return clean access, or refuse it."""
    if not isinstance(data, dict):
        raise AccessError("The access must be an object.")
    if data.get("role") not in ROLES:
        raise AccessError("This role does not exist.")
    pages = data.get("pages")
    if not isinstance(pages, list) or any(page not in PAGES for page in pages):
        raise AccessError("This page does not exist.")
    types = _levels(data, "types", re.compile("|".join(KINDS)))
    return {
        "role": data["role"],
        "pages": [page for page in PAGES if page in pages],
        "rooms": _levels(data, "rooms", re.compile(r"[a-z0-9_]+")),
        "types": types,
        "devices": _levels(data, "devices", ENTITY),
    }


def _levels(data: dict[str, Any], key: str, pattern: re.Pattern[str]) -> dict[str, int]:
    value = data.get(key)
    if not isinstance(value, dict) or len(value) > MAX_ITEMS:
        raise AccessError(f'"{key}" must be an object.')
    for name, level in value.items():
        if not isinstance(name, str) or not pattern.fullmatch(name):
            raise AccessError(f'"{key}" has a name that is not right.')
        if type(level) is not int or level not in (NONE, VIEW, CONTROL):
            raise AccessError(f'"{key}" has a level that does not exist.')
    return dict(value)


def device_levels(
    access: dict[str, Any], rooms: dict[str, list[str]], highest: Callable[[str], int]
) -> dict[str, int]:
    """The level of every device. A device never gets more than its room."""
    result: dict[str, int] = {}
    for room, entities in rooms.items():
        room_level = access["rooms"].get(room, NONE)
        for entity in entities:
            wanted = access["devices"].get(
                entity, access["types"].get(entity.partition(".")[0], NONE)
            )
            level = min(room_level, wanted, highest(entity))
            if level > result.get(entity, NONE):
                result[entity] = level
    return result


def make_policy(
    levels: dict[str, int], members: Callable[[str], list[str]], highest: Callable[[str], int]
) -> dict[str, Any]:
    """The policy for Home Assistant.

    Who controls a group of lamps also controls the lamps in it. Home Assistant
    checks those one by one. They do not become visible by this.
    """
    entities: dict[str, dict[str, bool]] = {}
    for entity, level in levels.items():
        rule = entities.setdefault(entity, {})
        rule["read"] = True
        if level < CONTROL:
            continue
        rule["control"] = True
        todo, seen = [entity], {entity}
        while todo:
            for member in members(todo.pop()):
                if member not in seen and highest(member) == CONTROL:
                    seen.add(member)
                    todo.append(member)
                    entities.setdefault(member, {})["control"] = True
    return {"entities": {"entity_ids": entities}}


def filter_house(
    house: dict[str, Any], access: dict[str, Any], levels: dict[str, int]
) -> dict[str, Any]:
    """The house for one person. A closed room keeps its shape, but has no name."""
    open_rooms = {room["id"] for room in house["rooms"] if access["rooms"].get(room["id"])}
    rooms, closed = [], []
    for number, room in enumerate(house["rooms"]):
        if room["id"] in open_rooms:
            rooms.append({**room, "area": None, "entities": [], "exclude": []})
        elif room["floor"] != "outside":
            closed.append(room)
            rooms.append(
                {
                    "id": f"closed_{number}", "name": "", "floor": room["floor"], "points": room["points"],
                    "flooring": "stone", "area": None, "entities": [], "exclude": [], "locked": True,
                }
            )

    def hidden(item: dict[str, Any]) -> bool:
        return any(
            room["floor"] == item["floor"] and _inside(room["points"], item["x"], item["y"]) for room in closed
        )

    return {
        **house,
        "rooms": rooms,
        "types": None,
        "exclude": [],
        "furniture": [item for item in house["furniture"] if not hidden(item)],
        "lamps": [lamp for lamp in house["lamps"] if lamp["room"] in open_rooms],
        "light_strings": [item for item in house["light_strings"] if item["room"] in open_rooms],
        "blocks": [
            {**block, "window_room": block["window_room"] if block["window_room"] in open_rooms else None}
            for block in house["blocks"]
        ],
        "cameras": [
            {**camera, "lamp_room": camera["lamp_room"] if camera["lamp_room"] in open_rooms else None}
            for camera in house["cameras"]
            if camera["entity"] in levels
        ],
    }


def _inside(points: list[list[float]], x: float, y: float) -> bool:
    hit = False
    for (ax, ay), (bx, by) in zip(points, points[-1:] + points[:-1], strict=True):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit
