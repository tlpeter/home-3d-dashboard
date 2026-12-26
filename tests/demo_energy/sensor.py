"""The made-up sensors. Every hour has another price."""

from datetime import timedelta

from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.util import dt as dt_util

# The meters have no state class. Else Home Assistant adds its own history every
# five minutes, and that does not fit the history that the tests put in.
ENERGY, POWER = ("energy", "kWh", None), ("power", "W", "measurement")
SENSORS = {
    "Test meter": {
        "energy import": (5000, *ENERGY), "energy export": (0, *ENERGY), "power": (1500, *POWER), "power phase 1": (700, *POWER),
        "gas": (800, "gas", "m³", None), "price": (0.25, None, "EUR/kWh", None), "cost": (100, "monetary", "EUR", None),
    },
    "Water heater": {"energy": (900, *ENERGY), "power": (1200, *POWER)},
    "Fridge plug": {"energy": (300, *ENERGY), "power": (0.08, "power", "kW", "measurement")},
    # A meter that was built in the wrong way around: the same device is twice in the energy settings.
    "Cooker": {"energy import": (70, *ENERGY), "energy export": (0.01, *ENERGY), "power": (0, *POWER), "production power": (0, *POWER)},
    "Test charger": {"status": ("available", None, None, None), "power": (0, "power", "kW", "measurement"), "wi-fi": (80, None, "%", None)},
}


def prices():
    """Two days of prices. Cheap in the night."""
    start = dt_util.start_of_local_day()
    return [{"start_time": dt_util.as_utc(start + timedelta(hours=i)).isoformat(), "price": round(0.2 + 0.1 * abs((i % 24) - 3) / 20, 3)} for i in range(48)]


async def async_setup_entry(hass, entry, async_add_entities):
    """Add them all."""
    async_add_entities(Made(device, name, *values) for device, sensors in SENSORS.items() for name, values in sensors.items())


class Made(SensorEntity):
    """A sensor that never changes."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, device, name, value, kind, unit, state_class):
        """Fill in the values."""
        self._attr_name, self._attr_native_value, self._attr_device_class = name, value, kind
        self._attr_native_unit_of_measurement, self._attr_state_class = unit, state_class
        self._attr_unique_id = f"{device} {name}"
        self._attr_device_info = DeviceInfo(identifiers={("ocpp", device)}, name=device)
        if name == "price":
            self._attr_extra_state_attributes = {"prices": prices()}
