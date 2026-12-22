"""The setup screen: your Life Is address and an API key. It checks what the key can read before saving."""

from __future__ import annotations

from collections.abc import Mapping
import hashlib
from typing import Any
from urllib.parse import urlsplit

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_API_KEY, CONF_URL, CONF_VERIFY_SSL
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from .api import LifeIsBadKey, LifeIsCannotConnect, LifeIsClient, LifeIsNoReach
from .const import CONF_PARTS, DOMAIN, PART_PATHS

KEY_PREFIX = "lip_"


def clean_url(url: str) -> str | None:
    """'lifeis.example.com/' as 'https://lifeis.example.com'. None when it isn't a web address."""
    url = url.strip()
    if "://" not in url:
        url = "https://" + url
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        return None
    return f"{parts.scheme}://{parts.netloc}{parts.path}".rstrip("/")


def key_id(key: str) -> str:
    """Tells keys apart without keeping the key itself in the entry's name."""
    return hashlib.sha256(key.encode()).hexdigest()[:16]


async def reachable_parts(client: LifeIsClient) -> list[str]:
    """The parts this key may read. A wrong key or a down server raises."""
    parts = []
    for part in PART_PATHS:
        try:
            await client.read_part(part, dt_util.now().date())
        except LifeIsNoReach:
            continue
        parts.append(part)
    return parts


class LifeIsConfigFlow(ConfigFlow, domain=DOMAIN):
    """Adds one Life Is key."""

    VERSION = 1

    async def _check(self, url: str, key: str, verify_ssl: bool) -> tuple[list[str], dict[str, str]]:
        errors: dict[str, str] = {}
        if not key.startswith(KEY_PREFIX):
            return [], {CONF_API_KEY: "not_api_key"}
        client = LifeIsClient(async_get_clientsession(self.hass, verify_ssl=verify_ssl), url, key)
        try:
            parts = await reachable_parts(client)
        except LifeIsBadKey:
            return [], {CONF_API_KEY: "bad_key"}
        except LifeIsCannotConnect:
            return [], {"base": "cannot_connect"}
        if not parts:
            errors["base"] = "no_parts"
        return parts, errors

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = clean_url(user_input[CONF_URL])
            key = user_input[CONF_API_KEY].strip()
            if url is None:
                errors[CONF_URL] = "bad_url"
            else:
                parts, errors = await self._check(url, key, user_input[CONF_VERIFY_SSL])
                if not errors:
                    await self.async_set_unique_id(f"{url}|{key_id(key)}")
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(
                        title=f"Life Is ({urlsplit(url).netloc})",
                        data={CONF_URL: url, CONF_API_KEY: key, CONF_VERIFY_SSL: user_input[CONF_VERIFY_SSL], CONF_PARTS: parts},
                    )
        defaults = user_input or {}
        schema = vol.Schema({
            vol.Required(CONF_URL, default=defaults.get(CONF_URL, "")): str,
            vol.Required(CONF_API_KEY): str,
            vol.Required(CONF_VERIFY_SSL, default=defaults.get(CONF_VERIFY_SSL, True)): bool,
        })
        return self.async_show_form(
            step_id="user",
            data_schema=schema,
            errors=errors,
            description_placeholders={"example_url": "https://lifeis.example.com"},
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """The key stopped working: ask for a new one."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            key = user_input[CONF_API_KEY].strip()
            parts, errors = await self._check(entry.data[CONF_URL], key, entry.data.get(CONF_VERIFY_SSL, True))
            if not errors:
                return self.async_update_reload_and_abort(
                    entry,
                    unique_id=f"{entry.data[CONF_URL]}|{key_id(key)}",
                    data_updates={CONF_API_KEY: key, CONF_PARTS: parts},
                )
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_API_KEY): str}),
            errors=errors,
            description_placeholders={"url": entry.data[CONF_URL]},
        )
