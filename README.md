# Home 3D Dashboard

A Home Assistant dashboard with a 3D model of your home, and a **Staff page** where the admin decides who can see and control what.

> **Status: first test version (0.1.0-dev), for admins only.** The 3D house and the control of rooms work. The Staff page does not exist yet: giving other people access is not possible and not proven (see [Roadmap](#roadmap)).

## What works now

- **3D house**: turn it, choose a floor and tap a room.
- **Rooms**: the same rooms without 3D, for a device that cannot show it.
- **Climate, Cameras, Music and Outside**: pages with one kind of device, or everything outside.
- **English and Dutch**, in the language of Home Assistant.
- **Control**: lights, climate, blinds, music, fans, valves and switches. Garage doors, gates, doors, locks, and water and gas valves are only shown.
- **Outside**: a photo of the ground, fences, sheds and cameras. A camera picture is renewed every ten seconds; tap it for live view.
- **Your own house**: from a [house file](HOUSE_FILE.md). Rooms get their devices from the areas in Home Assistant.

It is tested with demo devices in Home Assistant 2026.12.3. It has not been tried on a real wall tablet or with real devices.

## Installation

HACS cannot install from a private repository, so for now this goes by hand.

1. Make a backup of Home Assistant.
2. Copy the folder `custom_components/home_3d_dashboard` from the `dev` branch to `custom_components` in the configuration folder of Home Assistant.
3. Restart Home Assistant.
4. Go to **Settings → Devices & services → Add integration** and choose **Home 3D Dashboard**.
5. Open **3D Dashboard** in the sidebar. You see the example house until you add your own [house file](HOUSE_FILE.md).

To undo: delete the integration on the same page, remove the folder `custom_components/home_3d_dashboard` and restart. The dashboard changes no settings, automations or users.

## What it will do

- **3D house**: turn the house, choose a floor and tap a room to see and control what is in it.
- **Pages**: Energy and Staff, next to the pages that already work.
- **Staff page**: give each person access per page, per room and per device.
- **Tablet and phone**: made for a wall tablet, and usable on a phone.

## Staff page

Each person starts with a role, which you can then change.

| Role | Meant for |
| --- | --- |
| **Admin** | Full access, and the only role that sees the Staff page |
| **Family** | People who live in the house |
| **Child** | A smaller set of rooms and devices |
| **Guest** | Only what a visitor needs |
| **Tablet** | A shared screen on the wall |

For every device there are three levels: **no access**, **view** and **control**. When only some devices of a type are allowed, the type gets its own colour and shows how many, for example "3 of 5".

**View as** shows the dashboard the way another person sees it. Changes can be undone and are kept in a log.

## How access is enforced

Hiding a button is not security: someone could still reach the device in another way. The plan is therefore to let Home Assistant itself refuse the request, on the server.

- Someone without a rule has **no access**.
- Home Assistant does not restrict the owner and admins, so a restricted person must be a normal user.
- History, search, cameras, voice and scripts can each be a way around the rules. Every one of them must be tested before this is used for real.

This is a plan, not a proven feature. Until the proof in phase 0 has passed, do not rely on it to keep anyone out.

## Structure

| Part | What it does |
| --- | --- |
| Custom integration | Reads the house file and finds the devices of every room. Later: stores the rules and applies them |
| Panel | Shows the dashboard and the 3D house (three.js) |
| [House file](HOUSE_FILE.md) | Describes your house: floors, rooms and devices |

## Your house stays private

Your house file, photos and camera positions stay in your own Home Assistant and never go in this repository. The repository only contains a made-up example house.

## Roadmap

| Phase | Goal | Status |
| --- | --- | --- |
| 0 | Proof of the permissions: one test user, one lamp, after a backup | Next, needed before phase 3 |
| 1 | Clickable design | Done |
| 2 | Base: integration, panel and 3D house | On `dev`, to be tried at home |
| 3 | Staff page | Open |
| 4 | Other pages | Climate, Cameras, Music and Outside on `dev`; Energy is open |
| 5 | Finishing: speed on a tablet, phone layout, documentation | Open |

If phase 0 fails, the approach to permissions changes before the Staff page is built. Until then the dashboard stays for admins only.

## Branches

- `main`: stable version.
- `dev`: test version.

The rules for working on this repository are in [AGENTS.md](AGENTS.md).
