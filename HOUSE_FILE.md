# The house file

The house file describes your home: floors, rooms and what it looks like. Without one you see the example house.

> Keep your house file private. It shows how your home is laid out. Never put it, or the photo, in this repository.

## Importing

Open the dashboard as an admin, choose **Import a house** and pick:

- a zip with `house.json` and the photo of the ground next to it, or
- only the file `house.json`.

The file is checked first. When something is wrong, nothing changes and the page says what to fix. The house that was there is kept in the folder `previous`.

## Where it goes

In the configuration folder of Home Assistant (where `configuration.yaml` is):

```
home_3d_dashboard/house.json
```

You can also put it there yourself. Change the file and reload the page to see the result. A restart is not needed. If there is a mistake, the page says what is wrong and where.

A good start is a copy of the example: [example_house.json](custom_components/home_3d_dashboard/example_house.json).

## Sizes

- Everything is in **metres**.
- Think of a plan on paper with the street at the bottom. `x` goes to the right. `y` goes down, towards the street, so things behind the house have a smaller `y`.
- `elevation` is the height of a floor above the ground. `height` is the height of its ceiling. You can walk on a floor of 2.1 metres or higher.
- You walk from room to room through a `door` in the wall between them. Without a door there is no way, and the dashboard takes you to the room at once.

## Small example

```json
{
  "version": 1,
  "name": "My home",
  "floors": [
    { "id": "ground", "name": "Ground floor", "elevation": 0 }
  ],
  "rooms": [
    { "id": "living", "name": "Living room", "floor": "ground", "area": "Living room",
      "points": [[0, -5], [6, -5], [6, 0], [0, 0]] },
    { "id": "garden", "name": "Garden", "floor": "outside", "area": "Garden", "position": [3, -9] }
  ],
  "blocks": [
    { "rect": [0, -5, 6, 0], "eave": 2.7, "ridge": 5 }
  ],
  "openings": [
    { "type": "window", "floor": "ground", "x": 2, "y": 0, "width": 1.6 }
  ]
}
```

## All parts

| Part | Fields |
| --- | --- |
| `floors` | `id`, `name`, `elevation`, and `height` (default 2.6) |
| `rooms` inside | `id`, `name`, `floor`, `points` (the corners, in order), `flooring` (`wood`, `tile`, `white_tile`, `stone` or `carpet`) |
| `rooms` outside | `id`, `name`, `"floor": "outside"`, and `position` or `points` (the edge of a field or garden) |
| `rooms`, devices | `area` (id or name of the area in Home Assistant), `entities` (extra devices), `exclude` (devices to leave out; `*` stands for anything). What you list in `entities` always stays |
| `types` | For the whole house: which kinds of devices to take from the areas, for example `["light", "cover", "climate"]`. Without it: all kinds |
| `exclude` | For the whole house: devices to leave out, for example `["light.*_segment_*"]` |
| `ground` | A photo from above: `image` (name of a jpg, png or webp file next to the house file, 10 MB at most), `center` as `[x, y]`, `size` as `[width, depth]` in metres. The street is at the bottom of the photo |
| `blocks` | The outside: `rect` (two opposite corners), `eave` and `ridge` (heights of the roof), `direction` of the ridge (`x` or `y`), `walls` and `roof` (colours such as `#8a5341`; `"roof": "photo"` takes the colours from the ground photo), `material` (`brick`, `wood` or `plaster`), `window_room` (put small windows around a shed that glow with the lights of this room) |
| `blocks`, more | `shape` (`gable`, `lean` for one slope, or `flat`), `high_side` of a lean roof (`front`, `back`, `left`, `right`), `open` (posts instead of walls), `rotation` in degrees, `extend` (make the roof longer at the left/back and right/front end, to join another roof), `background` (a building of the neighbours: does not count for the camera) |
| `openings` | `type` (`window`, `door` or `garage`), `floor`, `x` and `y` of the middle, `width`, `height`, `sill` (height of the bottom; use 0 for a door), `blind` (`false` for a window without a blind) |
| `skylights` | `x`, `y`, `width`, `length`. For a roof with two slopes |
| `partitions` | Extra inner walls: `floor`, `points` |
| `chimneys` | `x`, `y`, `top` (height above the ground), `width`, `color` |
| `furniture` | `type`, `floor` (or `outside`), `x`, `y`, `width`, `depth`, `height`, `rotation` in degrees. Types: `sofa`, `table`, `chair`, `office_chair`, `desk`, `tv`, `sideboard`, `cabinet`, `counter`, `stove`, `fridge`, `washer`, `sink`, `bed`, `bath`, `toilet`, `stairs` and `box` (with a `color`) |
| `lamps` | Outdoor lamps: `room` (its lights decide if the lamp is on), `x`, `y`, `height`, `radius` of the light on the ground |
| `light_strings` | Lights along a gutter: `room`, `points`, `height` |
| `fences` | `points`, `height`, `style` (`rail`, `solid` or `hedge`), `color` |
| `cameras` | `id`, `name`, `entity` (such as `camera.garden`), `x`, `y`, `height`, `direction` in degrees (0 is away from the street, 90 is to the right), `range` in metres, `lamp_room` (the camera has a floodlight that follows the lights of this room) |
| `trees` | `x`, `y`, `height`, `kind` (`round` or `tall`) |
| `credit` | Source and licence of map data, shown under the house |

An `id` may only have a-z, 0-9 and _.

## Choosing devices in the dashboard

Open a room and choose **Choose devices**. Your choice is kept in `devices.json`, next to the house file, and goes above the house file. It stays when you import a new house, as long as the room has the same `id`. A device that you add to the area later still appears by itself.

The lights that you chose for the 3D house, and their places, are kept in `lights.json`, in the same way. When a room changes shape and a light is no longer in it, the dashboard chooses a new place.

## Devices without an area

Some devices from `configuration.yaml` have no unique ID, so Home Assistant cannot give them an area. Put those in `entities` of the room.

## Not possible yet

- Roofs with more than two slopes.
