# Home 3D Dashboard

A Home Assistant dashboard with a 3D model of your home, and a **Staff page** where the admin decides who can see and control what.

> **Status: beta (0.1.0-beta.9).** The 3D house, the control of rooms and the Staff page work. The Staff page was only tried on a test server, with demo devices and a simulated phone app. Try it with a test person first (see [Try the Staff page](#try-the-staff-page)).

## What works now

- **3D house**: turn it, choose a floor and tap a room.
- **Lights in the 3D house**: an admin chooses which lights are a point in their room, with **Lights in 3D** below the house. No lights are shown before that. A point shines when the light is on; tap it to switch it. Drag it to its place; the place is remembered for everyone. The house from the outside only shows the lights outside.
- **Rooms**: the same rooms without 3D, for a device that cannot show it.
- **Energy**: what the house uses now and what that costs, the price per hour, today and this month, the biggest users and your car charger. It uses the energy settings of Home Assistant (**Settings → Dashboards → Energy**). What you do not have, such as solar panels, is not shown. This page only shows; it controls nothing.
- **Usage** in the 3D house: a button that colours every room by the power it uses now, from green to red. It only knows devices that are measured and are in a room.
- **Climate, Cameras, Music and Outside**: pages with one kind of device, or everything outside.
- **Staff page**: give other people access per page, room and device. Nobody is restricted until you do that.
- **Walk** through the house at eye height. Tap a room and you walk there through the doors, drag to look around, tap the floor or use the arrow keys (or W, A, S, D). The devices of the room you are in are next to the picture, and the lights that you chose hang on the ceiling. A room that is closed for a person has a closed door. Floors lower than 2.1 metres, such as under a sloping roof, are only in the view from above for now.
- **Full screen**: a button at the top right hides the menu of Home Assistant and the bars of the browser. Each device remembers its own choice. After a new start, the browser needs one tap before it fills the screen again. A device that does not allow this, such as an iPhone, only hides the menu.
- **English and Dutch**, in the language of Home Assistant.
- **Choose devices**: add or remove devices in a room, from the dashboard itself. This does not change the areas in Home Assistant.
- **Control**: lights, climate, blinds, music, fans, valves and switches. Garage doors, gates, doors, locks, and water and gas valves are only shown.
- **Outside**: a photo of the ground, fences, sheds and cameras. A camera picture is renewed every ten seconds; tap it for live view.
- **Your own house**: from a [house file](HOUSE_FILE.md). Rooms get their devices from the areas in Home Assistant.

It is tested with demo devices in Home Assistant 2026.12.3. The first beta also runs in one real home. Other homes, tablets and devices can behave differently.

## Installation

Since Home Assistant 2026.11, HACS is built in as the **Marketplace**.

1. Make a backup of Home Assistant.
2. Go to **Settings → Marketplace** and choose **Add from link**. Fill in `tlpeter/home-3d-dashboard` and choose the type **Integration** if it asks for one.
3. Open **Home 3D Dashboard** in the list and choose **Install**.
4. Restart Home Assistant.
5. Go to **Settings → Devices & services → Add integration** and choose **Home 3D Dashboard**.
6. Open **3D Dashboard** in the sidebar. You see the example house.
7. Choose **Import a house** and pick a zip with your [house file](HOUSE_FILE.md) and photo. No file access is needed.

Without the Marketplace: copy the folder `custom_components/home_3d_dashboard` to `custom_components` in the configuration folder of Home Assistant, and go on with step 4.

To undo: delete the integration on the same page first, then remove it in the Marketplace and restart. Your own house stays in the folder `home_3d_dashboard` until you delete it. The dashboard changes no settings or automations, and only the users that you restrict on the Staff page ([what happens to them](#when-something-is-off)).

## Staff page

Only admins see this page. For each person you choose:

- a **role** to start with: family, child, guest, wall tablet, or your own choice;
- the **pages** in the menu;
- **no access, view or control** per kind of device, and per device if you tap the name. When not all devices of a kind are the same, it turns blue and shows how many are open, for example "3 of 5 devices";
- the same three levels per **room**. A device never allows more than its room.

**View as** shows the dashboard the way that person sees it. The last change can be undone, and the page shows who changed what.

Good to know:

- Nobody is restricted until you save a role for that person. Other ordinary users keep what they have in Home Assistant, and cannot open this dashboard.
- The first time you restrict a person, that person is logged out everywhere and must log in again, also in the phone app.
- The owner and admins cannot be restricted. Home Assistant does not support that.
- Garage doors, gates, doors, locks, and water and gas valves can only be viewed.
- **Energy** is different from the other pages: who gets it sees the use and the costs of the whole house, and your charger. Devices are only named when their room is open. No role gets this page by itself.
- A new device in an open room follows the level of its kind.

### Try the Staff page

1. Make a backup of Home Assistant.
2. Make a test person: **Settings → People → Add person**, allow login, and do not make it an admin.
3. Open the Staff page, choose the test person and the role **Own choice**. Open one room with **Control** and one kind of device, and save.
4. Log in as the test person in a private browser window, and after that in the phone app.
5. To undo: **No longer restrict** on the Staff page.

### Phone app

A restricted person can log in with the Home Assistant app and gets the dashboard as start page. The app may send the location and sensors of the phone. Things in the app that go around the dashboard are refused: actions on devices that are not open, events, tags, templates, zones and voice. This was tested with the messages that the app sends, **not with a real phone**. Notifications, widgets, a watch and Android Auto or CarPlay are not tested.

The app needs the settings of your home to start, and those contain its location. So a restricted person who is technical can find the location of your home that way.

## How access is enforced

Hiding a button is not security. So the server refuses the request, in two ways:

- **Rules**: the person gets an own group in Home Assistant, with only the devices that are open.
- **Gate**: everything that a restricted person asks passes one place first. What is not on a short list is refused.

83 ways around it were tried on Home Assistant 2026.12.3, with a real login ([result](tests/proof/README.md)): history, search, cameras, media, voice, scripts, scenes, automations, the phone app and more. All were closed. The same attack runs in the tests of every change.

### When something is off

- **Home Assistant stops, or the integration is off**: restricted people are locked until the gate is there again. After a normal restart they do not have to log in again.
- **An update of Home Assistant changes something the gate needs**: restricted people stay locked, and the Staff page says so. You and other users notice nothing.
- **You delete the integration**: they get their old groups back, but their accounts stay closed, so nobody gets full access by accident. Open them again in **Settings → People**.

### What it does not do

- It uses internal parts of Home Assistant, which can change in any version.
- After a crash or power cut, people are not locked first. For a moment during the start they can then look at more than they should. Controlling stays closed.
- Files in the `www` folder (`/local/...`) are open to everyone, also without this dashboard.
- Other integrations can have their own ways in that the gate does not see.
- It keeps family and guests in their part of the dashboard. It is not made to stop a determined hacker.

## Structure

| Part | What it does |
| --- | --- |
| Custom integration | Reads the house file, finds the devices of every room, keeps the access of every person and enforces it |
| Panel | Shows the dashboard and the 3D house (three.js) |
| [House file](HOUSE_FILE.md) | Describes your house: floors, rooms and devices |

## Your house stays private

Your house file, photos and camera positions stay in your own Home Assistant and never go in this repository. The repository only contains a made-up example house.

## Roadmap

| Phase | Goal | Status |
| --- | --- | --- |
| 0 | Proof of the permissions | Works on a test server ([result](tests/proof/README.md)); still to do in a real home, with a real phone |
| 1 | Clickable design | Done |
| 2 | Base: integration, panel and 3D house | Done, in beta |
| 3 | Staff page | In beta, not yet tried with a real phone |
| 4 | Other pages | In beta |
| 5 | Finishing: speed on a tablet, phone layout, documentation | Open |

## Wishlist

- Place other devices in the rooms, such as a thermostat on the wall and a blind on its window.
- Walk on floors under a sloping roof.
- Nicer furniture.

## Branches

- `main`: stable version.
- `dev`: test version.

The rules for working on this repository are in [AGENTS.md](AGENTS.md).
