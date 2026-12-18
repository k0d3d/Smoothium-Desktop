# Window Session (`window-session`)

Built-in native background service and panel plugin that remembers per-app window geometry (size, position, monitor, tiled/pinned side, maximized/fullscreen state) and snapshots your open desktop session with optional automatic relaunch on login.

## Overview

- **ID:** `window-session` (enabled by default; panel icon can be hidden while the background service keeps running)
- **Contributes:** `panel`, `service`, `actions`
- **Permissions:** `native`, `notifications`

## Features

- **Per-app geometry & dock memory:** Debounced auto-save records each top-level window's output-local box, underlying floating restore box (preserved even when maximized, fullscreen, tiled in Columns/Sliding Tiles, or docked), home monitor, tiled/pinned side, workspace index, and optional dock assignment (`zoneId`, `layer`, and `opacity`).
- **Layout-aware automatic restore on open:** When a tracked app opens a new top-level window, `SessionService` restores its remembered placement via `workspaces.restore()` (clamped cleanly to the connected work area on whole pixels). Remembered docked apps re-dock into their saved zone/layer/opacity automatically; remembered floating apps opening on a **Columns** or **Sliding Tiles** monitor tile cleanly into the active layout while stashing their floating restore geometry in `floatingBackup` for when that monitor returns to **Floating**.
- **Monitor hotplug & rescue protection:** When a monitor powers off or disconnects and its windows are temporarily rescued onto another connected output (`home !== monitor`), `captureWindow` preserves the remembered `home` monitor, floating restore box, tiled/pinned state, and dock `homeOutput` so hotplugs never clobber saved session geometry.
- **Dialog & HUD protection:** Transient children (`parent !== null`), XDG portal file choosers (`xdg-desktop-portal-*`, `*.FileChooser`, polkit/pinentry), fixed-size prompts, horizontal HUD toolbars, and compact secondary windows spawned by an already-running maximized app are automatically excluded from saving and restoration so dialogs and HUDs are never stretched full-screen. Stale portal entries are scrubbed on store load.
- **Session snapshot & login relaunch:** Continuously snapshots open top-level windows (using a shutdown grace period and never overwriting a saved snapshot with an empty window list during logout). When **Relaunch saved apps on login** is enabled, relaunches included `.desktop` apps once per fresh standalone login session (deduplicated per app, skipping apps already running, and restoring multi-window layouts via a queued restore list).
- **Hot-reload safe:** Tracks the last relaunched compositor `instance` in `$XDG_RUNTIME_DIR/smoothium-window-session-login.json` so hot-reloading `desktop.json` or toggling settings never re-launches apps.
- **Per-app inclusion control:** Click any app row in the panel sheet to toggle between **Login** (included in relaunch) and **Skip** (geometry remembered, not auto-launched). Non-`.desktop` windows show **Geom** (geometry only).

## Panel Sheet Controls

- **Relaunch apps on login** — Toggle automatic login relaunch directly from the sheet.
- **Save snapshot** — Immediately capture all open windows and geometries.
- **Relaunch now** — Launch all included saved apps not currently running and restore their saved workspaces/geometries.
- **Saved session list** — Scrollable list with app icons, placement metadata (`WS 1 · DP-1 · 1280×840`), and one-click **Login / Skip** pills.
- **Clear saved…** — Two-step confirmation to wipe saved session & remembered geometries.

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `remember-geometry` | `boolean` | `true` | Restore remembered size, position, tiled/pinned side, and maximized/fullscreen state when apps open |
| `remember-monitor` | `boolean` | `true` | Restore remembered monitor (and home monitor on reconnect) |
| `remember-workspace` | `boolean` | `false` | Also place manually opened apps on their remembered workspace (login relaunch always restores workspaces) |
| `relaunch-on-login` | `boolean` | `false` | Automatically relaunch included saved apps on fresh standalone login |
| `auto-save-session` | `boolean` | `true` | Automatically update the saved session snapshot as windows settle |
| `relaunch-delay` | `integer` | `2` (`0`–`30`) | Seconds to wait after login before launching saved apps |

## Storage & Actions

- **Persistent store:** `$XDG_DATA_HOME/smoothium/window-session.json` (defaults to `~/.local/share/smoothium/window-session.json`, atomic `0600` writes, capped at 128 remembered apps).
- **Login marker:** `$XDG_RUNTIME_DIR/smoothium-window-session-login.json`.
- **Actions:** `save`, `relaunch`.

## Files

- `plugin.json` — Manifest and settings schema.
- `index.tsx` — `SessionService`, panel `Face`, and scrollable `SessionSheet`.
- `../../policy/windowSession.ts` & `../../policy/windowSession.test.mjs` — Pure matching, snapshot, relaunch planning, and store sanitization logic + unit tests.
