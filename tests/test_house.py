"""A house file is accepted when it is right, and refused with a clear text when not."""

import copy
import importlib.util
import io
import json
from pathlib import Path
import sys
import types
import zipfile

import pytest

BASE = Path(__file__).parent.parent / "custom_components" / "home_3d_dashboard"


def _load(name):
    """Load one file of the integration without Home Assistant."""
    spec = importlib.util.spec_from_file_location(f"h3d.{name}", BASE / f"{name}.py")
    module = sys.modules[spec.name] = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


sys.modules["h3d"] = types.ModuleType("h3d")
house = _load("house")
upload = _load("upload")
choices = _load("choices")
prices = _load("prices")

SMALL = {
    "version": 1,
    "floors": [{"id": "ground", "name": "Ground floor", "elevation": 0}],
    "rooms": [
        {
            "id": "living",
            "name": "Living room",
            "floor": "ground",
            "points": [[0, 0], [4, 0], [4, 5], [0, 5]],
        }
    ],
}


def changed(*path, value):
    data = copy.deepcopy(SMALL)
    item = data
    for key in path[:-1]:
        item = item[key]
    item[path[-1]] = value
    return data


def test_example_house_is_right():
    assert len(house.load_house(BASE / "example_house.json")["rooms"]) == 13


def test_small_house_gets_defaults():
    result = house.check_house(SMALL)
    assert result["rooms"][0]["flooring"] == "wood"
    assert result["blocks"] == []


def test_direction_of_corners_does_not_matter():
    points = SMALL["rooms"][0]["points"]
    turned = house.check_house(changed("rooms", 0, "points", value=points[::-1]))
    assert turned["rooms"][0]["points"] == house.check_house(SMALL)["rooms"][0]["points"]


@pytest.mark.parametrize(
    ("data", "text"),
    [
        ([], "must be an object"),
        (changed("version", value=2), '"version"'),
        (changed("floors", value=[]), "at least one floor"),
        (changed("rooms", value=[]), "at least one room"),
        (changed("rooms", 0, "floor", value="cellar"), 'must be one of'),
        (changed("rooms", 0, "id", value="Living room"), "a-z"),
        (changed("rooms", 0, "name", value=None), '"name"'),
        (changed("rooms", 0, "points", value=[[0, 0], [1, 1]]), "corners"),
        (changed("rooms", 0, "points", value=[[0, 0], [1, 0], [2, 0]]), "do not make"),
        (changed("rooms", 0, "points", 0, value=[float("nan"), 0]), "[x, y]"),
        (changed("rooms", 0, "points", 0, value=[True, 0]), "[x, y]"),
        (changed("rooms", 0, "entities", value=["all"]), "entity ids"),
        (changed("rooms", value=SMALL["rooms"] * 2), "used twice"),
        (changed("blocks", value=[{"rect": [0, 0, 1]}]), "[x1, y1, x2, y2]"),
        (changed("trees", value={}), "must be a list"),
        (changed("ground", value={"image": "../secrets.yaml", "center": [0, 0], "size": [9, 9]}), "name of a jpg"),
        (changed("ground", value={"image": "a.jpg", "center": [0, 0], "size": [0, 9]}), "at least 1 metre"),
        (changed("fences", value=[{"points": [[0, 0]]}]), "2 to 100"),
        (changed("cameras", value=[{"id": "a", "name": "A", "x": 0, "y": 0, "entity": "light.a"}]), "must be a camera"),
        (changed("types", value="light"), '"types"'),
        (changed("lamps", value=[{"room": "attic", "x": 0, "y": 0}]), "id of a room"),
        (changed("blocks", value=[{"rect": [0, 0, 5, 5], "eave": 2, "ridge": 3, "roof": "grey"}]), "colour"),
    ],
)
def test_mistakes_are_explained(data, text):
    with pytest.raises(house.HouseError) as err:
        house.check_house(data)
    assert text in str(err.value)


def test_broken_json_names_the_line(tmp_path):
    file = tmp_path / "house.json"
    file.write_text('{\n "version": 1,\n oops')
    with pytest.raises(house.HouseError, match="line 3"):
        house.load_house(file)


def test_missing_file(tmp_path):
    with pytest.raises(house.HouseError, match="cannot be read"):
        house.load_house(tmp_path / "house.json")


PNG = b"\x89PNG\r\n\x1a\n picture"
GROUND = {"ground": {"image": "ground.png", "center": [0, 0], "size": [9, 9]}}


def zipped(files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return data.getvalue()


def test_import_zip_and_keep_the_previous_house(tmp_path):
    folder = tmp_path / "home"
    first = json.dumps(SMALL | GROUND | {"name": "First"})
    upload.save_house(folder, zipped({"my house/house.json": first, "my house/ground.png": PNG}))
    assert house.load_house(folder / "house.json")["name"] == "First"
    assert (folder / "ground.png").read_bytes() == PNG

    upload.save_house(folder, json.dumps(SMALL | {"name": "Second"}).encode())
    assert house.load_house(folder / "house.json")["name"] == "Second"
    assert house.load_house(folder / "previous" / "house.json")["name"] == "First"
    assert (folder / "previous" / "ground.png").read_bytes() == PNG


@pytest.mark.parametrize(
    ("data", "text"),
    [
        (b"hello", "not valid JSON"),
        (b"PK broken", "zip cannot be read"),
        (zipped({"readme.txt": "x"}), "no house.json"),
        (zipped({"a/house.json": "{}", "b/house.json": "{}"}), "more than one"),
        (zipped({"house.json": "{}"}), '"version"'),
        (zipped({"house.json": json.dumps(SMALL | GROUND)}), "ground.png is not in the zip"),
        (zipped({"house.json": json.dumps(SMALL | GROUND), "ground.png": "<html>"}), "not a jpg"),
        (zipped({"house.json": b" " * 3_000_000}), "too big"),
        (zipped({"house.json": json.dumps(SMALL | GROUND), "ground.png": PNG + b"0" * 11_000_000}), "too big"),
    ],
)
def test_a_wrong_import_changes_nothing(tmp_path, data, text):
    (tmp_path / "house.json").write_text(json.dumps(SMALL))
    with pytest.raises(house.HouseError) as err:
        upload.save_house(tmp_path, data)
    assert text in str(err.value)
    assert [file.name for file in tmp_path.iterdir()] == ["house.json"]
    assert house.load_house(tmp_path / "house.json")


def test_files_outside_the_folder_are_never_written(tmp_path):
    folder = tmp_path / "home"
    upload.save_house(folder, zipped({"../../house.json": json.dumps(SMALL), "../evil.txt": "x", "/etc/evil": "x"}))
    assert sorted(str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*")) == ["home", "home/house.json"]


def test_choices_keep_only_the_difference(tmp_path):
    standard = ["light.a", "light.b"]
    choice = choices.make_choice(standard, ["light.b", "switch.c"])
    assert choice == {"add": ["switch.c"], "remove": ["light.a"]}
    # A device that comes in the area later appears by itself.
    assert choices.apply_choice([*standard, "light.new"], choice) == ["light.b", "light.new", "switch.c"]
    assert choices.make_choice(standard, ["light.b", "light.a"]) is None
    choices.save_choices(tmp_path / "home", {"one": choice})
    assert choices.load_choices(tmp_path / "home") == {"one": choice}


@pytest.mark.parametrize("text", ["", "[]", '{"rooms": 1}', '{"rooms": {"one": 1}}'])
def test_broken_choices_are_ignored(tmp_path, text):
    (tmp_path / "devices.json").write_text(text)
    assert choices.load_choices(tmp_path) == {}
