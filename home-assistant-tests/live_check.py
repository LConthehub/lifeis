"""Adds the integration to a test Home Assistant against a real Life Is and prints what the sensors show.

    python home-assistant-tests/live_check.py http://localhost:8020 lip_yourkey

It only reads from Life Is. The test Home Assistant is thrown away at the end.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from harness import start_home_assistant, stop_home_assistant  # noqa: E402

from homeassistant.config_entries import SOURCE_USER  # noqa: E402
from homeassistant.helpers import entity_registry as er  # noqa: E402


async def main(url: str, key: str) -> int:
    hass, folder = await start_home_assistant()
    try:
        flow = await hass.config_entries.flow.async_init("lifeis", context={"source": SOURCE_USER})
        result = await hass.config_entries.flow.async_configure(flow["flow_id"], {"url": url, "api_key": key, "verify_ssl": True})
        await hass.async_block_till_done()
        if result.get("errors"):
            print("Setup screen said:", result["errors"])
            return 1
        print(f"Added: {result['title']}, reads {', '.join(result['data']['parts'])}")
        for entity in er.async_entries_for_config_entry(er.async_get(hass), result["result"].entry_id):
            state = hass.states.get(entity.entity_id)
            attrs = {k: v for k, v in state.attributes.items() if k in ("friendly_name", "unit_of_measurement", "items")}
            print(f"\n{entity.entity_id} = {state.state}\n{json.dumps(attrs, indent=2)}")
        return 0
    finally:
        await stop_home_assistant(hass, folder)


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1], sys.argv[2])))
