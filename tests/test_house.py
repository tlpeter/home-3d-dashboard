"""A house file is accepted when it is right, and refused with a clear text when not."""

import copy
import importlib.util
import json
from pathlib import Path

import pytest

BASE = Path(__file__).parent.parent / "custom_components" / "home_3d_dashboard"
spec = importlib.util.spec_from_file_location("house", BASE / "house.py")
house = importlib.util.module_from_spec(spec)
spec.loader.exec_module(house)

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
