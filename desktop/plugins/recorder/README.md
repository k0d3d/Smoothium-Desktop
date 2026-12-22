# Screen Recorder (`recorder`)

Native screen recorder built in Smoothium's Smoked Glass & Precision Steel design language: the desktop's own ScreenCast portal takes the stream, `smoothium-capture` reads its frames, and the GStreamer engine in [`recorderd.py`](../../system/helpers/recorderd.py) encodes H.264 with AAC audio to an MP4.

## Overview

- **ID:** `recorder` (enabled by default; toggle in Desktop Settings → Plugins or `smoothium plugin disable|enable recorder`)
- **Contributes:** `panel` (camera/recording face), `quick-settings`, `actions` (`toggle`, `start`, `stop`, `pause`), `shortcuts` (`LOGO+ALT+r` toggles, `LOGO+ALT+p` pauses), an `overlay` Studio Recording HUD + Annotation Studio, and a headless `service` that owns the notification channel
- **Permissions:** `native`, `input.shortcuts`, `notifications`
- **Engine:** [`desktop/system/helpers/recorderd.py`](../../system/helpers/recorderd.py), a JSON-line daemon started on first use
- **Capture:** [`smoothium-capture`](../../../src/tools/capture.c), a native PipeWire consumer

## Features

- **Redesigned Quick Sheet (`Record | Library`):**
  - **Capture target cards:** Visual Display, Window, and Region… selector tiles.
  - **Audio mixer selection:** Icon-driven System, Mic, Both, and Off controls.
  - **Compact options bar:** Quick-cycle Frame Rate (`30`/`60 fps`), Delay (`0s`/`3s`/`5s`), and Encoder (`Auto`/`HW`/`SW`).
  - **Smart CTA & Last Recording bar:** Start Recording with `Super+Alt+R` badge, split Stop & Save / Pause controls while live, and inline Play / WebM / GIF / Trim / Copy Path actions after a recording completes.
- **Scrollable Recording Library:** Browse up to 30 recent MP4s from `~/Videos/Smoothium` with friendly timestamps, file sizes, annotation counts, one-click **Play** (`xdg-open`), **Open Folder**, **Copy Path**, **WebM / GIF** export with configurable trim-start, and two-step **Delete** (removes both the MP4 and its `.annotations.json` sidecar).
- **Draggable Studio Recording HUD:**
  - Drag the floating glass pill anywhere on screen via its left handle (`excludeFromCapture` so it never appears in the video).
  - Centered frosted countdown overlay (`3, 2, 1`), monospace timer, dynamic 8-bar audio level visualizer, mic status icon, Pause/Resume, Annotate, Clear, and Stop.
- **Region Selector:** Dimmed backdrop with accent border, corner handles, and a live `W × H` monospace dimension badge.
- **Annotation Studio (Freeze-Frame):**
  - Toggle from the HUD pen icon to freeze the current frame and annotate directly onto the recording while the floating toolbar stays excluded from capture.
  - **5 Tools:** Pen (`1`), Highlighter (`2`), Arrow (`3`), Rectangle (`4`), and Ellipse (`5`).
  - **5 Ink Colors & 3 Stroke Widths**, plus **Undo** (`Ctrl+Z`), **Redo** (`Ctrl+Shift+Z`), **Clear** (`C`), and **Done** (`Esc`).
  - Rich shapes and legacy timestamped points are saved beside the MP4 in `<name>.annotations.json`.

## Shortcuts

| Key | Action |
| --- | --- |
| `Super+Alt+R` | Start or stop recording |
| `Super+Alt+P` | Pause or resume an active recording |
| `1`–`5` (while annotating) | Switch tool: Pen, Highlighter, Arrow, Rectangle, Ellipse |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo annotation |
| `C` (while annotating) | Clear all annotations |
| `Esc` | Cancel region selection or exit Annotation Studio |

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `source` | `string` | `monitor` | `monitor` or `window` |
| `countdown` | `integer` | `3` | Seconds before recording starts (`0`–`10`) |
| `audio` | `string` | `system` | `system`, `mic`, `both` or `none` |
| `fps` | `integer` | `30` | Frame rate (`15`–`60`) |
| `encoder` | `string` | `auto` | `auto` (VA-API/NVENC/QSV if present, else x264), `software`, or `hardware` |

## Files

- `plugin.json` — Manifest, settings, shortcuts, and permissions.
- `index.tsx` — Plugin entry, panel `RecorderFace`, and `Bridge` service.
- `RecorderSheet.tsx` — Segmented `Record | Library` panel sheet.
- `RecorderHUD.tsx` — Region Selector, Countdown Overlay, Draggable Studio Bar, and Annotation Studio.
- `store.ts` — Shared reactive recorder/annotation/library store, daemon IPC, and file actions.
- `state.ts` & `state.test.mjs` — Pure state machine, Chaikin smoothing, arrow/shape geometry, and formatting helpers + unit tests.
- `icons.ts` — Verified Adwaita symbolic SVG icon paths.
