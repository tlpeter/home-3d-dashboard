"""Importing a house: a zip with a house file and a photo, or only a house file.

This file does not use Home Assistant. Nothing is unpacked to a place that the
zip names: only the house file and its photo are read, checked and written.
"""

from __future__ import annotations

import io
import os
from pathlib import Path, PurePosixPath
import shutil
from typing import Any
import zipfile

from .house import MAX_BYTES, HouseError, parse_house

MAX_PHOTO = 10_000_000
MAX_UPLOAD = MAX_BYTES + MAX_PHOTO + 100_000
HOUSE_FILE = "house.json"
PREVIOUS = "previous"


def read_upload(data: bytes) -> tuple[bytes, dict[str, Any], bytes | None]:
    """Return the house file, the checked house and the photo. Or say what is wrong."""
    if not data.startswith(b"PK"):
        return data, parse_house(data), None
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            files = {
                PurePosixPath(info.filename.replace("\\", "/")): info
                for info in archive.infolist()
                if not info.is_dir()
                and not info.filename.startswith("__MACOSX")
            }
            found = [path for path in files if path.name == HOUSE_FILE]
            if len(found) != 1:
                raise HouseError(
                    "The zip has no house.json."
                    if not found
                    else "The zip has more than one house.json."
                )
            text = _read(archive, files[found[0]], MAX_BYTES, "The house file")
            house = parse_house(text)
            if not house["ground"]:
                return text, house, None
            name = house["ground"]["image"]
            photo = files.get(found[0].parent / name)
            if photo is None:
                raise HouseError(f"The photo {name} is not in the zip.")
            image = _read(archive, photo, MAX_PHOTO, "The photo")
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, EOFError, OSError) as err:
        raise HouseError("The zip cannot be read.") from err
    if not _is_picture(image):
        raise HouseError(f"{name} is not a jpg, png or webp picture.")
    return text, house, image


def _read(archive: zipfile.ZipFile, info: zipfile.ZipInfo, limit: int, what: str) -> bytes:
    # Count what comes out, because the size in the zip can be a lie.
    with archive.open(info) as file:
        data = file.read(limit + 1)
    if len(data) > limit:
        raise HouseError(f"{what} is too big ({limit // 1_000_000} MB at most).")
    return data


def _is_picture(data: bytes) -> bool:
    return data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")) or (
        data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    )


def save_house(folder: Path, data: bytes) -> None:
    """Check the upload, keep the house that was there, and put the new one in place."""
    text, house, image = read_upload(data)  # nothing is changed when this fails
    try:
        folder.mkdir(exist_ok=True)
        _keep_previous(folder)
        if image is not None:
            write_file(folder / house["ground"]["image"], image)
        write_file(folder / HOUSE_FILE, text)
    except OSError as err:
        raise HouseError("The house cannot be saved on this system.") from err


def _keep_previous(folder: Path) -> None:
    current = folder / HOUSE_FILE
    if not current.is_file():
        return
    keep = folder / PREVIOUS
    keep.mkdir(exist_ok=True)
    try:
        old = parse_house(current.read_bytes())["ground"]
    except HouseError:
        old = None  # a broken file is kept too
    shutil.copyfile(current, keep / HOUSE_FILE)
    if old and (folder / old["image"]).is_file():
        shutil.copyfile(folder / old["image"], keep / old["image"])


def write_file(path: Path, data: bytes) -> None:
    """Write next to it first, so there is never half a file."""
    new = path.with_name(f".{path.name}.new")
    new.write_bytes(data)
    os.replace(new, path)
