# Changelog

## 0.1.0-beta.10-dev

- Repaired: the house was loaded twice when you opened the dashboard. A tap at that moment could be lost.

## 0.1.0-beta.9

- **Walk** through the house at eye height, with whole walls, a ceiling and a view through the windows. Tap a room in the bar to walk there, drag to look around, and tap the floor or use the arrow keys to walk.
- The devices of the room where you are, are next to the picture. The lights that you chose for the 3D house hang on the ceiling; tap one to switch it.
- Restricted people only walk in rooms that are open for them. Other doors are closed.
- Not yet: floors under a sloping roof, and other devices than lights in the room itself.

## 0.1.0-beta.8

- **Full screen**: a button at the top right hides the menu of Home Assistant and the bars of the browser. This device remembers it. The same button, or the Escape key, brings everything back.

## 0.1.0-beta.7

- The 3D house shows no lights until the admin chooses them. Open **Lights in 3D** below the house, tick the lights that you want to see, and drag them to their place. Lights that you moved before stay.

## 0.1.0-beta.6

- Repaired: after an update the 3D house or the whole dashboard could stop working in a browser that still had files of the old version. Every version now has its own address, so old and new files no longer mix.

## 0.1.0-beta.5

- **Energy** page: use and cost of this moment, the price per hour, today and this month, the biggest users and the car charger. It uses the energy settings of Home Assistant and leaves out what you do not have.
- **Usage** in the 3D house: colour the rooms by the power they use now.
- Only admins see this, until you open the Energy page for somebody on the Staff page. Then that person sees the use and costs of the whole house.

## 0.1.0-beta.4

- **Lights in the 3D house**: every light is a point in its room. It shines when the light is on, in its own colour. Tap it to switch it.
- **Move lights** (admins only): drag a light to its place in its room, or use the arrow keys. The place is saved right away for everyone. With undo, and back to the automatic place.
- Restricted people only see the lights that are open for them, and cannot move them.

## 0.1.0-beta.3

- **Staff page**: give other people access per page, room, kind of device and device. With roles, View as, undo and a log. Nobody is restricted until you do that.
- Restricted people can use the dashboard in a browser and in the Home Assistant phone app. What is not open is refused by the server.
- Tested on a test server only, not yet with a real phone. Make a backup and try it with a test person first.

## 0.1.0-beta.2

- Choose the devices of a room in the dashboard: add, remove, or go back to the standard list. The areas in Home Assistant do not change.

## 0.1.0-beta.1

First version that can be installed. Only admins can open it.

- The 3D house is drawn from a house file, with a made-up example house.
- **House** page: turn the house, choose a floor, tap a room and control what is in it.
- Climate, Cameras, Music and Outside pages: one kind of device, or everything outside, per room.
- English and Dutch, in the language of Home Assistant.
- **Rooms** page: all rooms with their lights and temperature, also when 3D does not work.
- Rooms get their devices from the areas in Home Assistant.
- Lights, climate, blinds, music, fans, valves and switches can be controlled. Garage doors, gates, doors, locks, and water and gas valves are only shown.
- Outside: a photo of the ground, fences, hedges, sheds, neighbours, chimneys and cameras. Outdoor lamps, floodlights and light strings shine when they are on.
- Tap a camera to see its picture and which way it looks.
- The photo and the house file are only sent to an admin who is logged in.
- Choose which kinds of devices are shown, and leave out technical ones.
- Import a house: a zip or a house file, from the dashboard itself. The house that was there is kept.
- A mistake in the house file is explained on the screen.
