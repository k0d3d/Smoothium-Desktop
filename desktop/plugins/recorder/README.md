# Screen Recorder (`recorder`)

Native screen recorder: the desktop's own ScreenCast portal takes the stream,
`smoothium-capture` reads its frames, and the GStreamer engine in
[`recorderd.py`](../../system/helpers/recorderd.py) encodes H.264 with AAC audio
to an MP4.

## Overview

- **ID:** `recorder` (disabled by default; enable in Desktop Settings → Plugins
  or `smoothium plugin enable recorder`)
- **Contributes:** `quick-settings` (a row in Quick controls opens the sheet),
  `actions` (`toggle`, `start`, `stop`), `shortcuts` (`LOGO+ALT+r` toggles), and
  a headless `service` that owns the notification channel
- **Permissions:** `native`, `input.shortcuts`, `notifications`
- **Engine:** [`desktop/system/helpers/recorderd.py`](../../system/helpers/recorderd.py),
  a JSON-line daemon started on first use
- **Capture:** [`smoothium-capture`](../../../src/tools/capture.c), a native
  PipeWire consumer; the screen comes from the compositor's ScreenCast backend
  through the XDG portal, and the SharePicker chooses the source

## What it records

- Monitors or windows (the SharePicker's sources), with the cursor embedded.
- System audio (the default sink's monitor), the microphone, both mixed, or
  none.
- Files go to `$XDG_VIDEOS_DIR/Smoothium/Smoothium-<timestamp>.mp4` (default
  `~/Videos/Smoothium`), mode `0600`, written as a `.part` file and renamed only
  when the recording finishes.

## Controls

| Where | Action |
| --- | --- |
| Quick controls | Row for the plugin opens the sheet: audio source, Start/Stop |
| `Super+Alt+R` | Start or stop recording |
| SharePicker | Choose the display or window; Enter takes the first source |

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `audio` | `string` | `system` | `system`, `mic`, `both` or `none` |
| `fps` | `integer` | `30` | Frame rate (15–60) |

## Requirements

- A session where the ScreenCast portal is routed to Smoothium
  (`scripts/setup-desktop-session` does this on a seat).
- PipeWire for the stream and audio, GStreamer with `x264enc`, `avenc_aac` and
  `mp4mux`, and the built `smoothium-capture` helper.

## Files

- `plugin.json` — Manifest, settings, shortcut and permissions.
- `index.tsx` — Shared recorder store, the daemon controller, the Quick
  controls sheet and the notification bridge.
- `../../system/helpers/recorderd.py` — Portal client, capture process and
  encoder.
- [`../../../src/tools/capture.c`](../../../src/tools/capture.c) — Native frame
  source.
- [`../../../tests/recorder-smoke.sh`](../../../tests/recorder-smoke.sh) and
  [`../../../tests/recorder-plugin-smoke.sh`](../../../tests/recorder-plugin-smoke.sh) —
  End-to-end recordings through the portal and through the plugin's shortcut.

## Not yet

- On-screen recording HUD. The share's own banner is drawn into captured
  frames today; excluding shell overlays from capture is the next compositor
  piece.
- Pause/resume in the sheet (the engine already supports it), region and window
  settings UI, source memory, and the editing/export phase.
