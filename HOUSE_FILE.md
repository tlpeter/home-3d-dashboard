# The house file

The house file describes your home: floors, rooms and what it looks like. Without one you see the example house.

> Keep your house file private. It shows how your home is laid out. Never put it in this repository.

## Where it goes

In the configuration folder of Home Assistant (where `configuration.yaml` is):

```
home_3d_dashboard/house.json
```

Change the file and reload the page to see the result. A restart is not needed. If there is a mistake, the page says what is wrong and where.

A good start is a copy of the example: [example_house.json](custom_components/home_3d_dashboard/example_house.json).

## Sizes

- Everything is in **metres**.
- Think of a plan on paper with the street at the bottom. `x` goes to the right. `y` goes down, towards the street, so things behind the house have a smaller `y`.
- `elevation` is the height of a floor above the ground.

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
| `rooms` inside | `id`, `name`, `floor`, `points` (the corners, in order), `flooring` (`wood`, `tile`, `stone` or `carpet`) |
| `rooms` outside | `id`, `name`, `"floor": "outside"`, `position` |
| `rooms`, devices | `area` (id or name of the area in Home Assistant), `entities` (extra devices), `exclude` (devices to leave out) |
| `blocks` | The outside: `rect` (two opposite corners), `eave` and `ridge` (heights of the roof), `direction` of the ridge (`x` or `y`), `walls` and `roof` (colours such as `#8a5341`) |
| `openings` | `type` (`window` or `door`), `floor`, `x` and `y` of the middle, `width`, `height`, `sill` (height of the bottom; use 0 for a door) |
| `furniture` | `type` (`sofa`, `table`, `desk`, `counter`, `cabinet`, `bed`, `bath` or `toilet`), `floor`, `x`, `y`, `width`, `depth`, `rotation` in degrees |
| `trees` | `x`, `y`, `height` |
| `credit` | Source and licence of map data, shown under the house |

An `id` may only have a-z, 0-9 and _.

## Devices without an area

Some devices from `configuration.yaml` have no unique ID, so Home Assistant cannot give them an area. Put those in `entities` of the room.

## Not possible yet

- A photo of the ground, fences and camera positions.
- Roofs with another shape than two slopes.
