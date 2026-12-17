# KDE Connect (`kdeconnect`)

Built-in native panel plugin that surfaces paired KDE Connect phones and actions through the installed **GSConnect** D-Bus service.

## Overview

- **ID:** `kdeconnect` (enabled by default; stays active in baseline mode)
- **Contributes:** `panel`
- **Permissions:** `native`
- **Backend:** Reuses `org.gnome.Shell.Extensions.GSConnect` over the session D-Bus via [`desktop/system/helpers/gsconnect.py`](../../system/helpers/gsconnect.py) so paired devices, TLS certificates, SMS, and preferences stay unified with GSConnect.

## Features

- **Device list:** Shows up to 3 devices with connection status, pairing state, and live battery percentage/charging indicator.
- **Quick actions:** For paired connected devices, provides primary buttons for **Remote Input** (opens GSConnect's remote keyboard/touchpad dialog for the phone and closes the sheet), **Clipboard** (pushes the current Wayland text clipboard to the phone), and **File / URL** (sends a local file or link), plus compact top-right icon buttons for **Ring** and **Ping**.
- **Pairing & preferences:** Offers direct access to GSConnect's preferences dialog for pairing, file transfer, SMS, and plugin settings.
- **Phone Remote Input:** `scripts/desktop-env` and `scripts/setup-desktop-session` symlink `~/.local/bin/ydotool` and `~/.local/bin/wtype` to Smoothium's trusted `smoothium-input` helper, letting GSConnect's mousepad/remote-input plugin inject pointer/key events without `/dev/uinput` or root access.

## Requirements

- GNOME Shell **GSConnect** extension installed on the machine (no KDE Plasma, Qt, or Quickshell required).
- If GSConnect is unavailable, the sheet reports the missing dependency clearly without faking connection state.

## Files

- `plugin.json` — Plugin manifest.
- `index.tsx` — Panel face (phone glyph) and interactive device sheet.
- `../../system/helpers/gsconnect.py` — D-Bus ObjectManager / GAction bridge helper.
