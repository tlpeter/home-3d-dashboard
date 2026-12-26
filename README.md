# Home 3D Dashboard

A Home Assistant dashboard with a 3D model of your home, and a **Staff page** where the admin decides who can see and control what.

> **Status: design phase.** There is a clickable design, but nothing to install yet. The first step is a proof that the permissions really hold (see [Roadmap](#roadmap)).

## What it will do

- **3D house**: turn the house, choose a floor and tap a room to see and control what is in it.
- **Pages**: House, Rooms, Climate, Energy, Cameras, Music, Outside and Staff.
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

## Planned structure

| Part | What it does |
| --- | --- |
| Custom integration | Stores the rules and applies them in Home Assistant |
| Panel | Shows the dashboard and the 3D house (three.js) |
| House file | Describes your house: floors, rooms and devices |

## Your house stays private

Your house file, photos and camera positions stay in your own Home Assistant and never go in this repository. The repository only contains a made-up example house.

## Roadmap

| Phase | Goal | Status |
| --- | --- | --- |
| 0 | Proof of the permissions: one test user, one lamp, after a backup | Next |
| 1 | Clickable design | Nearly done |
| 2 | Base: integration, panel and 3D house | Open |
| 3 | Staff page | Open |
| 4 | Other pages | Open |
| 5 | Finishing: speed on a tablet, phone layout, documentation | Open |

If phase 0 fails, the approach to permissions changes before anything else is built.

## Branches

- `main`: stable version.
- `dev`: test version.

The rules for working on this repository are in [AGENTS.md](AGENTS.md).
