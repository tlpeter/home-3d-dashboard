"""Only for the proof: gives a test user a group with its own policy.

Home Assistant has no screen or command for this, so it uses internal code.
"""

from homeassistant.auth.models import Group
from homeassistant.auth.permissions import POLICY_SCHEMA
from homeassistant.components import websocket_api
from homeassistant.core import callback

from . import gate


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


@websocket_api.websocket_command({"type": "proof_groups/refused"})
@websocket_api.require_admin
@callback
def ws_refused(hass, connection, msg):
    """What the gate refused."""
    connection.send_result(msg["id"], sorted(set(gate.refused)))


async def async_setup(hass, config):
    """Add the command."""
    websocket_api.async_register_command(hass, ws_set)
    websocket_api.async_register_command(hass, ws_refused)
    if (config["proof_groups"] or {}).get("gate"):
        gate.add(hass)

        # Locked while Home Assistant is off, and open again only when the gate is there.
        # So when our code does not load, a restricted person cannot get in at all.
        async def lock(_event):
            for user in await hass.auth.async_get_users():
                if gate.restricted(user):
                    await hass.auth._store.async_deactivate_user(user)  # does not log out, unlike hass.auth

        hass.bus.async_listen_once("homeassistant_stop", lock)
        for user in await hass.auth.async_get_users():
            if gate.restricted(user):
                await hass.auth.async_update_user(user, is_active=True)
    return True
