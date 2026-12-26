"""The lights that the admin chose to see in the 3D house, and their places.

A light that is not here is not shown. A light with None as its place gets one
from the panel. This file does not use
Home Assistant.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from .house import ENTITY
from .upload import write_file

LIGHTS_FILE = "lights.json"
FARTHEST = 1000  # metres
Places = dict[str, dict[str, list[float] | None]]


def is_place(value: Any) -> bool:
    """A place is [x, y] in metres, like in the house file."""
    return (
        isinstance(value, list)
        and len(value) == 2
        and all(type(n) in (int, float) and math.isfinite(n) and abs(n) <= FARTHEST for n in value)
    )


def load_places(folder: Path) -> Places:
    """Read the lights: room, light, [x, y] or None. A part that is not right is left out."""
    try:
        data = json.loads((folder / LIGHTS_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return {}
    rooms = data.get("rooms") if isinstance(data, dict) else None
    if not isinstance(rooms, dict):
        return {}
    return {
        room: {light: place for light, place in lights.items() if ENTITY.match(light) and (place is None or is_place(place))}
        for room, lights in rooms.items()
        if isinstance(lights, dict)
    }


def save_places(folder: Path, places: Places) -> None:
    """Write the places."""
    folder.mkdir(exist_ok=True)
    text = json.dumps({"version": 1, "rooms": {room: lights for room, lights in places.items() if lights}}, indent=2)
    write_file(folder / LIGHTS_FILE, text.encode())


def rename_light(folder: Path, old: str, new: str) -> None:
    """A light keeps its place when it gets another name in Home Assistant."""
    places = load_places(folder)
    if not any(old in lights for lights in places.values()):
        return
    save_places(folder, {room: {new if light == old else light: place for light, place in lights.items()} for room, lights in places.items()})
