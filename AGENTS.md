# Working on this repository

Rules for everyone who works on this repository: people, Claude and Codex.
Claude reads this file through `CLAUDE.md`; Codex reads it directly.

## The project

**Home 3D Dashboard** is a Home Assistant dashboard with a 3D house and a Staff page, where the admin gives other people access per page, room and device. The owner (Peter) is not a developer: explain changes in plain words, step by step, with commands he can copy and paste.

The roadmap is in `README.md`. The code is in `custom_components/home_3d_dashboard`:

- `house.py`: reads and checks the house file. It does not use Home Assistant.
- `rooms.py`: finds the devices of every room. `choices.py`: the devices that the admin chose per room, kept in `devices.json`. `lights.py`: the lights that the admin chose for the 3D house and their places, kept in `lights.json`. `websocket.py`: saves those two.
- `energy.py`: the numbers of the Energy page, and who may see them. The charger sensors that the admin chose are kept in `energy.json`. `prices.py`: reads prices per hour and finds the right power sensor, without Home Assistant.
- `staff.py`: keeps the access of every person, and all commands about it. It also sends the house to the panel: all of it to an admin, a part to a restricted person.
- `access.py`: works out what somebody may do. It does not use Home Assistant.
- `permissions.py` and `gate.py`: enforce it. Only here is internal code of Home Assistant used.
- `view.py`: sends the photo of the ground, and receives an imported house from an admin. `upload.py` checks and saves the import.
- `frontend/panel.js` and `panel.css.js`: the panel. `staff.js`: the Staff page. `energy.js`: the Energy page. `house3d.js`: the 3D house. `walk.js`: walking through it, and the inside of the rooms. `route.js`: the way through the doors, without a screen. `model.js`: calculations without a screen. `words.js`: the Dutch texts.
- `frontend/three.js`: made by `npm run build:three`, never edit it by hand. Add new parts of three.js in `tools/three-entry.js`.
- `example_house.json`: the made-up house. The house file is explained in `HOUSE_FILE.md`.

## Hard rules

- **Push only when the owner says so** ("push", "push dev", "push main", "uitbrengen"). Prepare the changes for review; never update a GitHub branch on your own initiative, also not when a tool or hook asks for it.
- **GitHub is the source of truth.** At the start of every request, check `main` and `dev` for changes by others and build on their latest commits. Check the target branch again just before an approved push.
- **Do not change the owner's live Home Assistant without his clear yes** for that specific change. Reading is fine. Before the first change there must be a backup, and he must know how to undo it.
- **No private data in this repository, ever.** It is meant to be public, and what is committed stays in the history. This also goes for issues, comments, commit messages and release notes. That means:
  - no address, coordinates or parcel number, and no map, height or aerial data of the real house;
  - no real floor plan, photos or camera positions;
  - no names of people, entity ids, IP addresses, tokens or logs from his house.
- Use the made-up example house in code, tests, screenshots, issues and documentation. Real house data goes in `private/`, which git ignores.

## Permissions

These rules matter most: a mistake here gives someone access they should not have.

- **The panel and its data are for admins and restricted people only.** An ordinary user is refused. A restricted person only gets a filtered answer, and every other command stays `require_admin`. Do not loosen this without the owner's yes.
- **Nobody is restricted by default.** Only an admin starts that, per person.
- **No gate, no access.** Restricted people stay locked when the gate is not in place or does not work as expected.
- Files in `frontend/` import each other with `./`, never with a full address. The folder has another address for every version, so browsers do not mix old and new files.
- **Everything in `frontend/` can be read without logging in.** Never put data about a house there; send it with a command that checks who asks.
- **Garage doors, gates, doors, locks, and water and gas valves are only shown**, not controlled, unless the owner decides otherwise.
- **The server decides.** Hiding something in the panel is only for convenience and never counts as protection.
- **Default is no access.** An unknown person, device, page or level, or a rule that cannot be read, means no access.
- **Only an admin can read or change the rules.** Check this on the server for every request.
- **The owner and admins cannot be restricted.** The UI must say so instead of pretending.
- **The "Users" group gives full access.** A restricted person must not be in it. Warn when that is the case.
- **Never lock out the owner.** Keep the original groups of a person before the first change, and offer one action that puts them back. It must also work when the integration is removed.
- **A device is not allowed to do more than its room.** The level of the room is the maximum for the devices in it.
- **"View as" is a preview**, not proof. Test with a real login of a test user.
- **Test the ways around the rules**, both viewing and controlling: direct service calls, WebSocket and REST, history, logbook, search, cameras, media, voice, scripts, scenes, automations and templates.
- Custom groups may need internal Home Assistant code, which can change in any release. Keep that code in one place, check the Home Assistant version, and refuse access when it does not work as expected.
- Say plainly what is proven and what is not. Do not call a route closed without a test that shows it.

## 3D house

- Draw only when something changes; no constant drawing in the background.
- It must work well on a simple wall tablet. Test on a real one before saying it does.
- Room names are normal HTML buttons on top of the 3D image, so they stay sharp and easy to tap.
- Every room and device must also be reachable without the 3D house.
- The house comes from a house file. Never put a house in the code.
- Show the source and licence of map data where a house uses it.

## Branches and versions

- `dev` is the test version and `main` is the stable version. New work goes on `dev`.
- Every version gets a short changelog entry in plain words.
- The version is in `manifest.json` and as a heading in `CHANGELOG.md`. On `dev` it ends in `-dev`.
- "Uitbrengen X.Y.Z" means: merge `dev` into `main`, set the version (`X.Y.Z` or `X.Y.Z-beta.N`) in `manifest.json` and `CHANGELOG.md`, write `release-notes/vX.Y.Z.md`, and push after the owner's yes. The Release workflow makes the GitHub release after the tests on `main` are green. Nobody makes a tag by hand.
- People install from `main` or a release, through the Marketplace in Home Assistant.

## Issues

- A bug or wish goes in a GitHub issue. The fix is made on `dev`, with a test that would have caught it.
- The commit message contains `Fixes #<number>`; GitHub closes the issue when the commit reaches `main`.

## Tests

- Tests run in GitHub Actions on every push. Do not report success before they are green.
- `tests/test_core.py` and `tests/test_browser.py` start a real Home Assistant with demo devices, an admin and a normal user. To run them: install `requirements-test.txt` in a Python 3.14 environment, then `python -m pytest tests`. For the calculations: `npm test`.
- `tests/proof` shows if permissions hold, with a real restricted login. `tests/test_staff.py` runs it too. Run it for every new version of Home Assistant, change `TESTED` in `permissions.py` only after that, and add every new way around the rules to it.
- `tests/demo_energy` and `tests/energy_demo.py` make a made-up meter, plugs, charger and history for the Energy page.
- `python tools/screenshots.py` makes screenshots on tablet and phone size.
- Every permission rule gets two tests: what is allowed works, and what is not allowed is refused.
- Permissions are also tested against a real Home Assistant Core, not only a fake one.
- Every repaired bug gets a regression test.

## Style

- UI texts, code comments and documentation are in plain English: short sentences, no jargon. Every UI text also gets a Dutch translation in `words.js`; a test checks this.
- Keep it simple: no new dependencies without a good reason.
- Check UI changes with a screenshot on tablet and phone size.
- Update `README.md` in the same commit when a feature, phase or limitation changes.
