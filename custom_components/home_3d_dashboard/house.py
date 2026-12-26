"""Reading and checking a house file. This file does not use Home Assistant."""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

MAX_BYTES = 2_000_000
MAX_ITEMS = 2000
LIMIT = 1000.0  # metres
ENTITY = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")
PATTERN = re.compile(r"^[a-z0-9_*]+\.[a-z0-9_*]+$")
IMAGE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*\.(jpg|jpeg|png|webp)$")
FLOORINGS = ("wood", "tile", "white_tile", "stone", "carpet")
OUTSIDE = "outside"


class HouseError(Exception):
    """Something in the house file is wrong. The text says what and where."""


def load_house(path: Path) -> dict[str, Any]:
    """Read a house file and check it."""
    try:
        if path.stat().st_size > MAX_BYTES:
            raise HouseError("The house file is too big (2 MB at most).")
        data = path.read_bytes()
    except OSError as err:
        raise HouseError("The house file cannot be read.") from err
    return parse_house(data)


def parse_house(text: bytes) -> dict[str, Any]:
    """Check the text of a house file."""
    if len(text) > MAX_BYTES:
        raise HouseError("The house file is too big (2 MB at most).")
    try:
        data = json.loads(text.decode("utf-8-sig"))
    except json.JSONDecodeError as err:
        raise HouseError(
            f"The house file is not valid JSON: {err.msg} (line {err.lineno})."
        ) from err
    except (UnicodeDecodeError, RecursionError) as err:
        raise HouseError("The house file cannot be read.") from err
    return check_house(data)


def check_house(data: Any) -> dict[str, Any]:
    """Return the house with every optional part filled in, or say what is wrong."""
    _object(data, "The house file")
    if data.get("version") != 1:
        raise HouseError('"version" must be 1.')

    floors = []
    for item, where in _items(data, "floors"):
        floors.append(
            {
                "id": _id(item, where),
                "name": _text(item, "name", where),
                "elevation": _number(item, "elevation", where),
                "height": _number(item, "height", where, 2.6, low=0.3),
            }
        )
    if not floors:
        raise HouseError('"floors" needs at least one floor.')
    _unique(floors, "floors")
    floors.sort(key=lambda floor: floor["elevation"])
    floor_ids = {floor["id"] for floor in floors}
    if OUTSIDE in floor_ids:
        raise HouseError('A floor cannot be called "outside".')

    rooms = []
    for item, where in _items(data, "rooms"):
        floor = _choice(item, "floor", where, floor_ids | {OUTSIDE})
        room = {
            "id": _id(item, where),
            "name": _text(item, "name", where),
            "floor": floor,
            "area": _text(item, "area", where, None),
            "entities": _entities(item, "entities", where),
            "exclude": _entities(item, "exclude", where, PATTERN),
        }
        if floor == OUTSIDE:
            if "points" in item:
                room["points"] = _polygon(item["points"], f"{where}, points")
            else:
                room["position"] = _point(item.get("position"), f"{where}, position")
        else:
            room["points"] = _polygon(item.get("points"), f"{where}, points")
            room["flooring"] = _choice(item, "flooring", where, FLOORINGS, "wood")
        rooms.append(room)
    if not rooms:
        raise HouseError('"rooms" needs at least one room.')
    _unique(rooms, "rooms")
    room_ids = {room["id"] for room in rooms}
    places = floor_ids | {OUTSIDE}

    return {
        "version": 1,
        "name": _text(data, "name", "The house file", "Home"),
        "floors": floors,
        "rooms": rooms,
        "types": _types(data),
        "exclude": _entities(data, "exclude", "The house file", PATTERN),
        "ground": _ground(data.get("ground")),
        "blocks": [
            {
                "rect": _rect(item.get("rect"), f"{where}, rect"),
                "eave": _number(item, "eave", where, low=1),
                "ridge": _number(item, "ridge", where, low=1),
                "direction": _choice(item, "direction", where, ("x", "y"), "x"),
                "shape": _choice(item, "shape", where, ("gable", "lean", "flat"), "gable"),
                "high_side": _choice(
                    item, "high_side", where, ("front", "back", "left", "right"), "back"
                ),
                "rotation": _number(item, "rotation", where, 0),
                "extend": _point(item.get("extend", [0, 0]), f"{where}, extend"),
                "open": _yes_no(item, "open", where, False),
                "background": _yes_no(item, "background", where, False),
                "walls": _colour(item, "walls", where, "#8a5341"),
                "roof": (
                    "photo"
                    if item.get("roof") == "photo"
                    else _colour(item, "roof", where, "#34373c")
                ),
                "material": _choice(
                    item, "material", where, ("brick", "wood", "plaster"), "brick"
                ),
                "window_room": _room(item, "window_room", where, room_ids),
            }
            for item, where in _items(data, "blocks")
        ],
        "openings": [
            {
                "type": _choice(item, "type", where, ("window", "door", "garage")),
                "floor": _choice(item, "floor", where, floor_ids),
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "width": _number(item, "width", where, 0.9, low=0.2),
                "height": _number(item, "height", where, 1.2, low=0.2),
                "sill": _number(item, "sill", where, 0.9, low=0),
                "blind": _yes_no(item, "blind", where, True),
            }
            for item, where in _items(data, "openings")
        ],
        "skylights": [
            {
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "width": _number(item, "width", where, 0.8, low=0.2),
                "length": _number(item, "length", where, 1.2, low=0.2),
            }
            for item, where in _items(data, "skylights")
        ],
        "fences": [
            {
                "points": _line(item.get("points"), f"{where}, points"),
                "height": _number(item, "height", where, 1.1, low=0.1),
                "style": _choice(item, "style", where, ("rail", "solid", "hedge"), "rail"),
                "color": _colour(item, "color", where, "#8a7a68"),
            }
            for item, where in _items(data, "fences")
        ],
        "partitions": [
            {
                "floor": _choice(item, "floor", where, floor_ids),
                "points": _line(item.get("points"), f"{where}, points"),
            }
            for item, where in _items(data, "partitions")
        ],
        "chimneys": [
            {
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "top": _number(item, "top", where, low=1),
                "width": _number(item, "width", where, 0.6, low=0.1),
                "color": _colour(item, "color", where, "#8a5341"),
            }
            for item, where in _items(data, "chimneys")
        ],
        "lamps": [
            {
                "room": _room(item, "room", where, room_ids, needed=True),
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "height": _number(item, "height", where, 2.2, low=0.1),
                "radius": _number(item, "radius", where, 2.5, low=0.5),
            }
            for item, where in _items(data, "lamps")
        ],
        "light_strings": [
            {
                "room": _room(item, "room", where, room_ids, needed=True),
                "points": _line(item.get("points"), f"{where}, points"),
                "height": _number(item, "height", where, 3, low=0.1),
            }
            for item, where in _items(data, "light_strings")
        ],
        "cameras": _cameras(data, room_ids),
        "furniture": [
            {
                "type": _text(item, "type", where),
                "floor": _choice(item, "floor", where, places),
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "width": _number(item, "width", where, low=0.05),
                "depth": _number(item, "depth", where, low=0.05),
                "height": _number(item, "height", where, 0.8, low=0.05),
                "color": _colour(item, "color", where, "#8a6442"),
                "rotation": _number(item, "rotation", where, 0),
            }
            for item, where in _items(data, "furniture")
        ],
        "trees": [
            {
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "height": _number(item, "height", where, 6, low=0.5),
                "kind": _choice(item, "kind", where, ("round", "tall"), "round"),
            }
            for item, where in _items(data, "trees")
        ],
        "credit": _text(data, "credit", "The house file", ""),
    }


_NEEDED = object()


def _room(
    item: dict[str, Any], key: str, where: str, room_ids: set[str], needed: bool = False
) -> str | None:
    value = _text(item, key, where, _NEEDED if needed else None)
    if value is not None and value not in room_ids:
        raise HouseError(f'{where}: "{key}" must be the id of a room.')
    return value


def _cameras(data: dict[str, Any], room_ids: set[str]) -> list[dict[str, Any]]:
    result = []
    for item, where in _items(data, "cameras"):
        entity = _text(item, "entity", where, None)
        if entity is not None and not re.fullmatch(r"camera\.[a-z0-9_]+", entity):
            raise HouseError(f'{where}: "entity" must be a camera, such as camera.garden.')
        result.append(
            {
                "id": _id(item, where),
                "name": _text(item, "name", where),
                "entity": entity,
                "x": _number(item, "x", where),
                "y": _number(item, "y", where),
                "height": _number(item, "height", where, 2.5, low=0),
                "direction": _number(item, "direction", where, 0),
                "range": _number(item, "range", where, 10, low=1),
                "lamp_room": _room(item, "lamp_room", where, room_ids),
            }
        )
    _unique(result, "cameras")
    return result


def _ground(item: Any) -> dict[str, Any] | None:
    if item is None:
        return None
    where = '"ground"'
    _object(item, where)
    image = _text(item, "image", where)
    if not IMAGE.match(image):
        raise HouseError(
            f'{where}: "image" must be the name of a jpg, png or webp file'
            " next to the house file."
        )
    size = _point(item.get("size"), f"{where}, size")
    if min(size) < 1:
        raise HouseError(f"{where}, size must be at least 1 metre.")
    return {
        "image": image,
        "center": _point(item.get("center"), f"{where}, center"),
        "size": size,
    }


def _types(data: dict[str, Any]) -> list[str] | None:
    value = data.get("types")
    if value is None:
        return None
    if not isinstance(value, list) or not all(
        isinstance(entry, str) and re.fullmatch(r"[a-z_]+", entry) for entry in value
    ):
        raise HouseError('"types" must be a list such as ["light", "climate"].')
    return value


def _yes_no(item: dict[str, Any], key: str, where: str, default: bool) -> bool:
    value = item.get(key, default)
    if not isinstance(value, bool):
        raise HouseError(f'{where}: "{key}" must be true or false.')
    return value


def _line(value: Any, where: str) -> list[list[float]]:
    if not isinstance(value, list) or not 2 <= len(value) <= 100:
        raise HouseError(f"{where} needs 2 to 100 points.")
    return [_point(point, f"{where}, point {i}") for i, point in enumerate(value, 1)]


def _object(value: Any, where: str) -> None:
    if not isinstance(value, dict):
        raise HouseError(f"{where} must be an object, written as {{ … }}.")


def _items(data: dict[str, Any], key: str) -> list[tuple[dict[str, Any], str]]:
    value = data.get(key, [])
    if not isinstance(value, list):
        raise HouseError(f'"{key}" must be a list.')
    if len(value) > MAX_ITEMS:
        raise HouseError(f'"{key}" has too many items ({MAX_ITEMS} at most).')
    result = []
    for number, item in enumerate(value, 1):
        where = f'"{key}", item {number}'
        _object(item, where)
        if isinstance(item.get("id"), str):
            where += f' ("{item["id"][:40]}")'
        result.append((item, where))
    return result


def _text(item: dict[str, Any], key: str, where: str, default: Any = _NEEDED) -> Any:
    value = item.get(key, default)
    if value is _NEEDED:
        raise HouseError(f'{where}: "{key}" is missing.')
    if value is default:
        return value
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        raise HouseError(f'{where}: "{key}" must be a short text.')
    return value


def _id(item: dict[str, Any], where: str) -> str:
    value = _text(item, "id", where)
    if not re.fullmatch(r"[a-z0-9_]+", value):
        raise HouseError(f'{where}: "id" may only have a-z, 0-9 and _.')
    return value


def _finite(value: Any) -> bool:
    return (
        isinstance(value, int | float)
        and not isinstance(value, bool)
        and math.isfinite(value)
        and abs(value) <= LIMIT
    )


def _number(
    item: dict[str, Any],
    key: str,
    where: str,
    default: Any = _NEEDED,
    low: float | None = None,
) -> float:
    value = item.get(key, default)
    if value is _NEEDED:
        raise HouseError(f'{where}: "{key}" is missing.')
    if not _finite(value):
        raise HouseError(f'{where}: "{key}" must be a number in metres.')
    if low is not None and value < low:
        raise HouseError(f'{where}: "{key}" must be at least {low}.')
    return value


def _choice(
    item: dict[str, Any], key: str, where: str, options: Any, default: Any = _NEEDED
) -> str:
    value = _text(item, key, where, default)
    if value not in options:
        names = ", ".join(sorted(options))
        raise HouseError(f'{where}: "{key}" must be one of: {names}.')
    return value


def _colour(item: dict[str, Any], key: str, where: str, default: str) -> str:
    value = _text(item, key, where, default)
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        raise HouseError(f'{where}: "{key}" must be a colour such as #8a5341.')
    return value


def _entities(
    item: dict[str, Any], key: str, where: str, pattern: re.Pattern[str] = ENTITY
) -> list[str]:
    value = item.get(key, [])
    if not isinstance(value, list) or not all(
        isinstance(entry, str) and pattern.match(entry) for entry in value
    ):
        raise HouseError(f'{where}: "{key}" must be a list of entity ids.')
    return value


def _point(value: Any, where: str) -> list[float]:
    if not isinstance(value, list) or len(value) != 2 or not all(map(_finite, value)):
        raise HouseError(f"{where} must be [x, y] in metres.")
    return value


def _polygon(value: Any, where: str) -> list[list[float]]:
    if not isinstance(value, list) or not 3 <= len(value) <= 100:
        raise HouseError(f"{where}: a room needs 3 to 100 corners.")
    points = [_point(point, f"{where}, corner {i}") for i, point in enumerate(value, 1)]
    area = sum(
        a[0] * b[1] - b[0] * a[1]
        for a, b in zip(points, points[1:] + points[:1], strict=True)
    )
    if abs(area) < 0.2:
        raise HouseError(f"{where}: these corners do not make a room.")
    # Always the same direction round, so the 3D view knows what is inside.
    return points if area > 0 else points[::-1]


def _rect(value: Any, where: str) -> list[float]:
    if not isinstance(value, list) or len(value) != 4 or not all(map(_finite, value)):
        raise HouseError(f"{where} must be [x1, y1, x2, y2] in metres.")
    x1, y1, x2, y2 = value
    if abs(x2 - x1) < 0.5 or abs(y2 - y1) < 0.5:
        raise HouseError(f"{where} is too small.")
    return [min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)]


def _unique(items: list[dict[str, Any]], key: str) -> None:
    seen: set[str] = set()
    for item in items:
        if item["id"] in seen:
            raise HouseError(f'"{key}": the id "{item["id"]}" is used twice.')
        seen.add(item["id"])
