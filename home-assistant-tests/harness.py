"""Starts a real Home Assistant core (no web pages) with the Life Is integration in a throwaway folder.

Home Assistant's own test helper package is not needed: this is the same core Home Assistant runs, set up the way
it starts at home, minus the frontend (which only draws pages, and is a separate download).
"""

from __future__ import annotations

import os
from pathlib import Path
import shutil
import tempfile

from homeassistant import bootstrap
from homeassistant.core import HomeAssistant
from homeassistant.runner import RuntimeConfig

HERE = Path(__file__).resolve().parent
INTEGRATION = HERE.parent / "custom_components" / "lifeis"

CONFIG = """
homeassistant:
  name: Test home
  time_zone: America/Los_Angeles
  unit_system: us_customary
logger:
  # The parts of Home Assistant this test setup leaves out (voice, cameras, the pages) complain loudly; only the
  # integration's own warnings are of use here.
  default: critical
  logs:
    custom_components.lifeis: warning
"""


async def start_home_assistant() -> tuple[HomeAssistant, str]:
    """A running Home Assistant and its folder. Stop it with stop_home_assistant."""
    folder = tempfile.mkdtemp(prefix="lifeis-ha-")
    shutil.copytree(INTEGRATION, os.path.join(folder, "custom_components", "lifeis"))
    Path(folder, "configuration.yaml").write_text(CONFIG)
    # The frontend is the only must-have piece missing here; without this Home Assistant would start in recovery
    # mode, which skips custom integrations.
    bootstrap.CRITICAL_INTEGRATIONS = set()
    # Home Assistant's check for slow file or network calls in the wrong place is turned on once per Python; the
    # second start in the same run would refuse to turn it on again. It stays on from the first.
    if not getattr(bootstrap.block_async_io, "_lifeis_once", False):
        enable = bootstrap.block_async_io.enable

        def enable_once() -> None:
            if not bootstrap.block_async_io._lifeis_once:  # noqa: SLF001
                bootstrap.block_async_io._lifeis_once = True  # noqa: SLF001
                enable()

        bootstrap.block_async_io._lifeis_once = False  # noqa: SLF001
        bootstrap.block_async_io.enable = enable_once
    runtime = RuntimeConfig(config_dir=folder, skip_pip=True, safe_mode=False, recovery_mode=False, debug=False)
    hass = await bootstrap.async_setup_hass(runtime)
    assert hass is not None and not hass.config.recovery_mode, "Home Assistant did not start"
    await hass.async_start()
    return hass, folder


async def stop_home_assistant(hass: HomeAssistant, folder: str) -> None:
    await hass.async_stop(force=True)
    shutil.rmtree(folder, ignore_errors=True)
