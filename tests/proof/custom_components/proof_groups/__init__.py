"""Only for the proof: gives a test user a group with its own policy.

Home Assistant has no screen or command for this, so it uses internal code.
"""

from homeassistant.auth.models import Group
from homeassistant.auth.permissions import POLICY_SCHEMA
from homeassistant.components import websocket_api


@websocket_api.websocket_command({"type": "proof_groups/set", "user": str, "policy": dict})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_set(hass, connection, msg):
    """Make the group and put only this user in it."""
    store, group_id = hass.auth._store, f"proof-{msg['user']}"
    store._groups[group_id] = Group(name="Proof", id=group_id, policy=POLICY_SCHEMA(msg["policy"]))
    user = await hass.auth.async_get_user(msg["user"])
    await hass.auth.async_update_user(user, group_ids=[group_id])
    connection.send_result(msg["id"])


async def async_setup(hass, config):
    """Add the command."""
    websocket_api.async_register_command(hass, ws_set)
    return True
