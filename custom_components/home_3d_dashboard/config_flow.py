"""Adding the integration: one click, nothing to fill in."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult

from .const import DOMAIN


class Home3DDashboardConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add the dashboard."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for a confirmation and add the dashboard."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="Home 3D Dashboard", data={})
