# Proof of the permissions (phase 0)

Can Home Assistant really keep a person out? This folder tries it on a test server, with a real login of a person who may **control one lamp, see one other lamp, and nothing else**.

Nothing in this folder is part of the dashboard that people install.

## Result on Home Assistant 2026.12.3

| | Ordinary user | Only the rules of Home Assistant | Rules and our gate |
| --- | --- | --- | --- |
| The allowed lamps work | yes | yes | yes |
| Ways to control something else | possible | closed, except services without a device such as `shell_command` | closed |
| Ways to see something else | possible | 24 are open: logbook, templates, cameras, search, voice, … | closed |

73 ways were tried. 59 of them work for an ordinary user, so a refusal means something. The other 14 are refused for an ordinary user too, or could not be tried with demo devices (such as a live camera stream).

Also shown:

- Taking away access works at once, also for a person who is still logged in.
- The screens of Home Assistant keep working. The sidebar only has the 3D dashboard and the profile.
- The rules stay after a restart.
- While Home Assistant starts, there is a moment without the gate. Locking restricted people when Home Assistant stops closes it. They are not logged out.
- When our code is gone, a restricted person who was locked cannot get in at all.

## How it works

- **Rules**: a group per person, with a policy of Home Assistant itself.
- **Gate**: everything a restricted person asks passes one place. What is not on a short list is refused, also commands that come in a later version.

## What this does not prove

- Both parts use internal code of Home Assistant. An update can break them, so the tests must run for every new version, and the integration must lock restricted people when something is not as expected.
- When Home Assistant crashes or loses power, people are not locked first. The short moment during the start is then open for viewing.
- Files in `www` (`/local/...`) can be opened by anyone, also without logging in. That is how Home Assistant works.
- The Home Assistant phone app cannot register for a restricted person behind this gate. A browser works. A phone that was registered before is not tested.
- Other integrations can have their own ways in, without a login. The gate cannot see who that is.
- Real devices, real cameras and a large home are not tested.
- We tried the ways that we know.

## Running it

```
python tests/proof/try_permissions.py
python tests/proof/try_screen.py /tmp/pictures
python tests/proof/try_start.py
```
