"""Names the Life Is integration shares across its files."""

from datetime import timedelta

DOMAIN = "lifeis"

CONF_PARTS = "parts"

# How often Home Assistant asks Life Is. Each check is at most six reads, well under the
# 60 a minute a Life Is key allows. A calendar card that shows another month asks once more for it.
SCAN_INTERVAL = timedelta(minutes=5)

# The parts of Life Is this integration reads, by the name Life Is gives them on a key,
# and the address it reads for each.
PART_CHORES = "chores"
PART_GROCERIES = "groceries"
PART_PANTRY = "pantry"
PART_MEDIA = "media"
PART_CALENDAR = "calendar"

PART_PATHS = {
    PART_CHORES: "/api/things/upkeep",
    PART_GROCERIES: "/api/kitchen/grocery",
    PART_PANTRY: "/api/kitchen/pantry",
    PART_MEDIA: "/api/media/out",
    # Asked with ?start=<today>&days=<CALENDAR_DAYS>: see LifeIsClient.read_part.
    PART_CALENDAR: "/api/calendar/events",
}

# How many days ahead the calendar is read on each check, for "Today on the calendar" and the next event.
CALENDAR_DAYS = 14
# The most days Life Is gives in one answer. A longer stretch for a calendar card is asked in pieces.
CALENDAR_MOST_DAYS = 62

# Only these kinds of upkeep count as chores. Bills and renewals are money, so they stay out.
CHORE_KINDS = ("chore", "job")
