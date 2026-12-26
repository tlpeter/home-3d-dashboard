"""All use of internal code of Home Assistant for permissions is in this file and gate.py.

Home Assistant can enforce a policy per group, but has no command to make one.
An update of Home Assistant can change this. `find_problem` looks if everything
is still as expected. When it is not, restricted people stay locked.
"""

from __future__ import annotations

from typing import Any

from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.auth.models import Group, User
from homeassistant.auth.permissions import POLICY_SCHEMA, PolicyPermissions
from homeassistant.core import HomeAssistant, callback

PREFIX = "home_3d_dashboard-"
TESTED = "2026.12"


def is_restricted(user: User | None) -> bool:
    """A person with one of our groups. An admin never is."""
    return (
        user is not None
        and any(group.id.startswith(PREFIX) for group in user.groups)
        and not any(group.id == GROUP_ID_ADMIN for group in user.groups)
    )


def can_restrict(user: User) -> bool:
    """The owner, admins and accounts of the system cannot be restricted."""
    return not (user.is_owner or user.system_generated or any(g.id == GROUP_ID_ADMIN for g in user.groups))


async def set_policy(hass: HomeAssistant, user: User, policy: dict[str, Any]) -> None:
    """Give a person a group of their own, and only that group."""
    group_id = PREFIX + user.id
    store = hass.auth._store  # noqa: SLF001
    store._groups[group_id] = Group(  # noqa: SLF001
        name="Home 3D Dashboard", id=group_id, policy=POLICY_SCHEMA(policy)
    )
    await hass.auth.async_update_user(user, group_ids=[group_id])


async def restore_groups(hass: HomeAssistant, user: User, groups: list[str]) -> None:
    """Give a person the groups back that they had before."""
    store = hass.auth._store  # noqa: SLF001
    known = [group for group in groups if group in store._groups and not group.startswith(PREFIX)]  # noqa: SLF001
    await hass.auth.async_update_user(user, group_ids=known or [GROUP_ID_USER])
    store._groups.pop(PREFIX + user.id, None)  # noqa: SLF001


async def lock(hass: HomeAssistant, user: User) -> None:
    """Close the account, but do not log out. `hass.auth` itself would log out."""
    await hass.auth._store.async_deactivate_user(user)  # noqa: SLF001


async def unlock(hass: HomeAssistant, user: User) -> None:
    """Open the account again."""
    await hass.auth._store.async_activate_user(user)  # noqa: SLF001


@callback
def close_connections(hass: HomeAssistant, user: User) -> None:
    """End open connections, without logging out. The app connects again by itself."""
    for token_id in list(user.refresh_tokens):
        for end in list(hass.auth._revoke_callbacks.get(token_id, ())):  # noqa: SLF001
            end()


@callback
def log_out(hass: HomeAssistant, user: User) -> None:
    """Log a person out everywhere."""
    for token in list(user.refresh_tokens.values()):
        hass.auth.async_remove_refresh_token(token)


@callback
def find_problem(hass: HomeAssistant, user: User) -> str | None:
    """Look if the parts that we use still work. Returns what is wrong."""
    store = getattr(hass.auth, "_store", None)
    if not isinstance(getattr(store, "_groups", None), dict):
        return "groups"
    if not all(callable(getattr(store, name, None)) for name in ("async_activate_user", "async_deactivate_user")):
        return "accounts"
    if not hasattr(getattr(hass.auth, "_revoke_callbacks", None), "get"):
        return "connections"
    policy = POLICY_SCHEMA({"entities": {"entity_ids": {"light.a": {"read": True, "control": True}, "light.b": {"read": True}}}})
    rules = PolicyPermissions(policy, user.perm_lookup)
    if (
        [rules.check_entity(f"light.{x}", "control") for x in "abc"] != [True, False, False]
        or [rules.check_entity(f"light.{x}", "read") for x in "abc"] != [True, True, False]
        or rules.access_all_entities("read")
    ):
        return "rules"
    return None
