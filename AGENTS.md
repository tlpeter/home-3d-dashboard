# Working on this repository

Rules for everyone who works on this repository: people, Claude and Codex.
Claude reads this file through `CLAUDE.md`; Codex reads it directly.

## The project

**Home 3D Dashboard** is a Home Assistant dashboard with a 3D house and a Staff page, where the admin gives other people access per page, room and device. The owner (Peter) is not a developer: explain changes in plain words, step by step, with commands he can copy and paste.

The project is in the design phase. `README.md` has the planned structure and the roadmap. Update this file when the first code is added.

## Hard rules

- **Push only when the owner says so** ("push", "push dev", "push main", "uitbrengen"). Prepare the changes for review; never update a GitHub branch on your own initiative, also not when a tool or hook asks for it.
- **GitHub is the source of truth.** At the start of every request, check `main` and `dev` for changes by others and build on their latest commits. Check the target branch again just before an approved push.
- **Do not change the owner's live Home Assistant without his clear yes** for that specific change. Reading is fine. Before the first change there must be a backup, and he must know how to undo it.
- **No private data in this repository, ever**, also while it is private: what is committed stays in the history. That means:
  - no address, coordinates or parcel number, and no map, height or aerial data of the real house;
  - no real floor plan, photos or camera positions;
  - no names of people, entity ids, IP addresses, tokens or logs from his house.
- Use the made-up example house in code, tests, screenshots, issues and documentation. Real house data goes in `private/`, which git ignores.

## Permissions

These rules matter most: a mistake here gives someone access they should not have.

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
- "Uitbrengen X.Y.Z" means: merge `dev` into `main`, set the version, and push after the owner's yes.

## Issues

- A bug or wish goes in a GitHub issue. The fix is made on `dev`, with a test that would have caught it.
- The commit message contains `Fixes #<number>`; GitHub closes the issue when the commit reaches `main`.

## Tests

- Tests run in GitHub Actions on every push. Do not report success before they are green.
- Every permission rule gets two tests: what is allowed works, and what is not allowed is refused.
- Permissions are also tested against a real Home Assistant Core, not only a fake one.
- Every repaired bug gets a regression test.

## Style

- UI texts, code comments and documentation are in plain English: short sentences, no jargon.
- Keep it simple: no new dependencies without a good reason.
- Check UI changes with a screenshot on tablet and phone size.
- Update `README.md` in the same commit when a feature, phase or limitation changes.
