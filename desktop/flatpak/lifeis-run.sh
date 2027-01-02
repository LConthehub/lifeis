#!/bin/sh
# zypak-wrapper comes from the Electron base app; it lets Electron run inside the Flatpak sandbox.
exec zypak-wrapper /app/lifeis/lifeis "$@"
