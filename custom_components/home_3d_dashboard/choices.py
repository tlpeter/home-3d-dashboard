"""The devices that the admin chose for a room.

Only the difference with the standard list is kept. So a device that is added to
the area later still appears by itself. This file does not use Home Assistant.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .house import ENTITY
from .upload import write_file

CHOICES_FILE = "devices.json"
MAX_DEVICES = 500


def load_choices(folder: Path) -> dict[str, dict[str, list[str]]]:
    """Read the choices. A part that is not right is left out."""
    try:
        data = json.loads((folder / CHOICES_FILE).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, RecursionError):
        return {}
    rooms = data.get("rooms") if isinstance(data, dict) else None
    if not isinstance(rooms, dict):
        return {}
    return {
        room: {key: _entities(choice.get(key)) for key in ("add", "remove")}
        for room, choice in rooms.items()
        if isinstance(choice, dict)
    }


def save_choices(folder: Path, choices: dict[str, dict[str, list[str]]]) -> None:
    """Write the choices."""
    folder.mkdir(exist_ok=True)
    text = json.dumps({"version": 1, "rooms": choices}, indent=2)
    write_file(folder / CHOICES_FILE, text.encode())


def make_choice(standard: list[str], wanted: list[str]) -> dict[str, list[str]] | None:
    """What differs from the standard list. None when nothing does."""
    add = [entity for entity in dict.fromkeys(wanted) if entity not in standard]
    remove = [entity for entity in standard if entity not in wanted]
    return {"add": add, "remove": remove} if add or remove else None


def apply_choice(standard: list[str], choice: dict[str, list[str]] | None) -> list[str]:
    """The devices to show."""
    if not choice:
        return standard
    kept = [entity for entity in standard if entity not in choice["remove"]]
    return kept + [entity for entity in choice["add"] if entity not in kept]


def is_device_list(value: Any) -> bool:
    """Check a list that somebody sent."""
    return (
        isinstance(value, list)
        and len(value) <= MAX_DEVICES
        and all(isinstance(entity, str) and ENTITY.match(entity) for entity in value)
    )


def _entities(value: Any) -> list[str]:
    return value if is_device_list(value) else []
