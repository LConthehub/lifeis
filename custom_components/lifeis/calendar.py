"""The Life Is calendar in Home Assistant: your events and reminders, to look at on a calendar card. It changes nothing."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util

from .api import LifeIsError
from .const import CALENDAR_MOST_DAYS, DOMAIN, PART_CALENDAR
from .coordinator import LifeIsConfigEntry, LifeIsCoordinator, clock_words, event_lines
from .entity import LifeIsEntity

PARALLEL_UPDATES = 0

# A calendar card asks for a month or a few weeks at a time. A longer stretch is cut to this many days, so one request
# never turns into many reads of Life Is.
MOST_DAYS_ASKED = 366


def as_calendar_event(line: dict[str, Any]) -> CalendarEvent:
    """One event or reminder from Life Is as Home Assistant shows it.

    Life Is keeps a start time and no end, so a timed event takes an hour, as the Life Is calendar link shows it. An event
    with no time, or over several days, is all day (its time, if any, is said in words). Times are your Home Assistant's own.
    """
    first = date.fromisoformat(line["day"])
    last = date.fromisoformat(line["end_day"]) if line["end_day"] else first
    words = [line["note"]] if line["note"] else []
    if line["time"] and last == first:
        hours, minutes = (int(n) for n in line["time"].split(":"))
        start: date | datetime = datetime(first.year, first.month, first.day, hours, minutes, tzinfo=dt_util.get_default_time_zone())
        end: date | datetime = start + timedelta(hours=1)
    else:
        start, end = first, last + timedelta(days=1)
        if line["time"]:
            words.insert(0, f"Starts at {clock_words(line['time'])}")
    uid = f"event-{line['id']}-{first.year}" if line["yearly"] else f"event-{line['id']}"
    return CalendarEvent(start=start, end=end, summary=line["title"], description="\n".join(words) or None, uid=uid)


async def async_setup_entry(hass: HomeAssistant, entry: LifeIsConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    coordinator = entry.runtime_data
    if PART_CALENDAR in coordinator.parts:
        async_add_entities([LifeIsCalendar(coordinator)])


class LifeIsCalendar(LifeIsEntity, CalendarEntity):
    """On while an event is going on. The card shows any stretch of days, read from Life Is when asked."""

    part = PART_CALENDAR
    _attr_icon = "mdi:calendar-heart"

    def __init__(self, coordinator: LifeIsCoordinator) -> None:
        super().__init__(coordinator, "calendar")

    @property
    def event(self) -> CalendarEvent | None:
        """The event going on now, or else the next one in the coming days."""
        lines = self.coordinator.data.events
        if not lines:
            return None
        now = dt_util.now()
        coming = [e for e in (as_calendar_event(line) for line in lines) if e.end_datetime_local > now]
        return min(coming, key=lambda e: e.start_datetime_local, default=None)

    async def async_get_events(self, hass: HomeAssistant, start_date: datetime, end_date: datetime) -> list[CalendarEvent]:
        """The events from start_date to end_date, asked of Life Is in pieces of up to 62 days."""
        first = dt_util.as_local(start_date).date()
        # The end is the moment after the last one wanted: up to midnight means up to the day before.
        last = min((dt_util.as_local(end_date) - timedelta(microseconds=1)).date(), first + timedelta(days=MOST_DAYS_ASKED - 1))
        lines: dict[str, dict[str, Any]] = {}
        day = first
        while day <= last:
            days = min(CALENDAR_MOST_DAYS, (last - day).days + 1)
            try:
                got = await self.coordinator.client.events(day, days)
            except LifeIsError as err:
                raise HomeAssistantError(translation_domain=DOMAIN, translation_key="calendar_unreachable", translation_placeholders={"error": str(err)}) from err
            # An event over several days can come back in two pieces; it is shown once.
            for line in event_lines(got):
                lines[f"{line['id']}|{line['day']}"] = line
            day += timedelta(days=days)
        events = [as_calendar_event(line) for line in lines.values()]
        return [e for e in events if e.end_datetime_local > start_date and e.start_datetime_local < end_date]
