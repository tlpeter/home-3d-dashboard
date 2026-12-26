"""Reads energy prices per hour, and finds the right power sensor.

This file does not use Home Assistant.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import math
import re
from typing import Any

# Integrations keep their list of prices under different names.
LISTS = ("prices", "raw_today", "raw_tomorrow", "prices_today", "prices_tomorrow", "today", "tomorrow", "forecast")
STARTS = ("start_time", "start", "startsAt", "time", "from", "datetime", "hour", "timestamp")
VALUES = ("price", "value", "total", "electricity_price", "per_kwh")
MAX_SLOTS = 200  # two days in quarters of an hour

ONE_WAY_BACK = re.compile(r"production|export|return|deliver|feed")
ONE_WAY_IN = re.compile(r"consumption|import|usage")
A_PART = re.compile(r"phase|_l[123]\b|_l[123]_|reactive|apparent|peak|average|max|min\b|limit|factor")


def is_number(value: Any) -> bool:
    """A real number, so not True, nan or infinite."""
    return type(value) in (int, float) and math.isfinite(value)


def read_prices(attributes: Any, midnight: datetime) -> list[dict[str, Any]]:
    """The prices of today and tomorrow, from the attributes of a price sensor."""
    end, found = midnight + timedelta(days=2), {}
    for name in LISTS:
        items = attributes.get(name)
        if not isinstance(items, list | tuple):
            continue
        for item in items[:1000]:
            if not hasattr(item, "get"):
                continue
            start = _time(next((item.get(key) for key in STARTS if item.get(key) is not None), None), midnight)
            price = next((item.get(key) for key in VALUES if item.get(key) is not None), None)
            if start and is_number(price) and midnight <= start < end:
                found[start] = price
    return [{"start": start.isoformat(), "price": found[start]} for start in sorted(found)[:MAX_SLOTS]]


def _time(value: Any, midnight: datetime) -> datetime | None:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    # A time without a zone is the time at home.
    return (value if value.tzinfo else value.replace(tzinfo=midnight.tzinfo)).astimezone(midnight.tzinfo)


def pick_power(meter: str, sensors: list[str]) -> tuple[str | None, str | None]:
    """The power sensor that belongs to a meter, and the one for what goes back.

    `sensors` are the power sensors of the same device.
    """
    whole = [s for s in sensors if not A_PART.search(s)]
    usable = [s for s in whole if not ONE_WAY_BACK.search(s)]
    if not usable:
        return None, None
    best = min(usable, key=lambda s: (-_same_start(meter, s), len(s), s))
    back = [s for s in whole if ONE_WAY_BACK.search(s)]
    return best, back[0] if len(back) == 1 and ONE_WAY_IN.search(best) else None


def _same_start(a: str, b: str) -> int:
    count = 0
    for x, y in zip(a, b, strict=False):
        if x != y:
            break
        count += 1
    return count


def device_total(sensors: list[str]) -> list[str]:
    """The power sensors of one device that together are its use."""
    usable = [s for s in sensors if not A_PART.search(s) and not ONE_WAY_BACK.search(s)]
    if not usable:
        return []
    if len({len(s) for s in usable}) == 1:
        return usable  # such as the sockets of a power strip
    return [min(usable, key=lambda s: (len(s), s))]
