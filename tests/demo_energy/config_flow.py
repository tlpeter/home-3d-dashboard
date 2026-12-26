"""Lets the test server add the made-up devices by itself."""

from homeassistant.config_entries import ConfigFlow


class Flow(ConfigFlow, domain="ocpp"):
    """Only from the configuration file."""

    async def async_step_import(self, data):
        """Add the devices once."""
        self._async_abort_entries_match()
        return self.async_create_entry(title="Made-up energy", data={})
