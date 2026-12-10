"""Names the Life Is integration shares across its files."""

from datetime import timedelta

DOMAIN = "lifeis"

CONF_PARTS = "parts"

# How often Home Assistant asks Life Is. Each check is at most three reads, well under the
# 60 a minute a Life Is key allows.
SCAN_INTERVAL = timedelta(minutes=5)

# The parts of Life Is this integration reads, by the name Life Is gives them on a key,
# and the address it reads for each.
PART_CHORES = "chores"
PART_GROCERIES = "groceries"
PART_PANTRY = "pantry"
PART_MEDIA = "media"

PART_PATHS = {
    PART_CHORES: "/api/things/upkeep",
    PART_GROCERIES: "/api/kitchen/grocery",
    PART_PANTRY: "/api/kitchen/pantry",
    PART_MEDIA: "/api/media/out",
}

# Only these kinds of upkeep count as chores. Bills and renewals are money, so they stay out.
CHORE_KINDS = ("chore", "job")
