"""Made-up energy devices, for the tests only: a meter, plugs and a charger.

It has the name of a charger integration, so we can test that a charger is found.
"""

from homeassistant.config_entries import SOURCE_IMPORT
from homeassistant.const import Platform


async def async_setup(hass, config):
    """Add the devices when the configuration file has this name."""
    if "ocpp" in config:
        hass.async_create_task(hass.config_entries.flow.async_init("ocpp", context={"source": SOURCE_IMPORT}, data={}))
    return True


async def async_setup_entry(hass, entry):
    """Add the sensors."""
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.SENSOR])
    return True
