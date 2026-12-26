# Proof of the permissions (phase 0)

Can Home Assistant really keep a person out? This folder tries it on a test server, with a real login of a person who may **control one lamp, see one other lamp, and nothing else**.

Nothing in this folder is part of the dashboard that people install. `tests/test_staff.py` runs the same attack on every change.

## Result on Home Assistant 2026.12.3

| | Ordinary user | Only the rules of Home Assistant | Our Staff page: rules and gate |
| --- | --- | --- | --- |
| The allowed lamps work | yes | yes | yes |
| Ways that are open to see or control something else | 63 of 83 | 30 | 0 |

The other 20 ways are refused for an ordinary user too, or could not be tried with demo devices (such as a live camera stream). For those, "closed" says less.

Also tested in `tests/test_staff.py` and `tests/test_browser.py`:

- Taking away access works at once, also for a person who is still logged in, on a screen or in the phone app.
- The screens of Home Assistant keep working. The sidebar only has the 3D dashboard and the profile.
- After a restart it works again without a new login. After a crash the rules are still there.
- When the integration is off or deleted, a restricted person cannot get in.

## How it works

- **Rules**: a group per person, with a policy of Home Assistant itself (`permissions.py`).
- **Gate**: everything a restricted person asks passes one place (`gate.py`). What is not on a short list is refused, also commands that come in a later version.

## What this does not prove

- Both parts use internal code of Home Assistant. An update can break them, so the tests must run for every new version, and the integration must lock restricted people when something is not as expected.
- When Home Assistant crashes or loses power, people are not locked first. The short moment during the start is then open for viewing.
- Files in `www` (`/local/...`) can be opened by anyone, also without logging in. That is how Home Assistant works.
- The phone app is only simulated: we send the same messages, also encrypted. A real phone is not tested.
- Other integrations can have their own ways in, without a login. The gate cannot see who that is.
- Real devices, real cameras and a large home are not tested.
- We tried the ways that we know.

## Running it

```
python tests/proof/try_permissions.py
```
