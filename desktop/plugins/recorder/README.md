# Screen Recorder (`recorder`)

Native screen recorder: the desktop's own ScreenCast portal takes the stream,
`smoothium-capture` reads its frames, and the GStreamer engine in
[`recorderd.py`](../../system/helpers/recorderd.py) encodes H.264 with AAC audio
to an MP4.

## Overview

- **ID:** `recorder` (enabled by default; toggle in Desktop Settings →
  Plugins or `smoothium plugin disable|enable recorder`)
- **Contributes:** `panel` (face), `quick-settings` (a row in Quick controls
  opens the sheet), `actions` (`toggle`, `start`, `stop`, `pause`),
  `shortcuts` (`LOGO+ALT+r` toggles, `LOGO+ALT+p` pauses), an `overlay`
  recording HUD, and a headless `service` that owns the notification channel
- **Permissions:** `native`, `input.shortcuts`, `notifications`
- **Engine:** [`desktop/system/helpers/recorderd.py`](../../system/helpers/recorderd.py),
  a JSON-line daemon started on first use
- **Capture:** [`smoothium-capture`](../../../src/tools/capture.c), a native
  PipeWire consumer; the screen comes from the compositor's ScreenCast backend
  through the XDG portal, and the SharePicker chooses the source

## What it records

- Monitors or windows (the SharePicker's sources), with the cursor embedded,
  or a dragged region of the chosen display (cropped in the encoder).
- System audio (the default sink's monitor), the microphone, both mixed, or
  none.
- Files go to `$XDG_VIDEOS_DIR/Smoothium/Smoothium-<timestamp>-<random>.mp4`
  (default `~/Videos/Smoothium`), mode `0600`, written as a `.part` file and
  hard-linked into place — never overwriting an existing file — only after
  the encoder confirms end-of-stream. A failed recording keeps its `.part`
  file (named in the error) as the recovery copy; an empty one is deleted.
- The recording HUD and the share banner are excluded from capture
  (`excludeFromCapture`), so they never appear in the video. The pen's
  frozen frame is the exception: its layer is not excluded, so the
  recording holds the still (with strokes) until you finish annotating.
- The audio meter is fed by a GStreamer `level` element in the engine,
  reported as `level` events (peak 0–1, every ~100 ms) on the mixed bus —
  it shows the captured mix, so system-only or mic-only selections meter
  what they actually record.

## Controls

| Where | Action |
| --- | --- |
| Quick controls | Row for the plugin opens the sheet: audio, source (Display/Window/Region…), fps, countdown, encoder, Start/Stop, Pause/Resume; after a save, WebM/GIF export with a trim-start cycle |
| `Super+Alt+R` | Start or stop recording |
| `Super+Alt+P` | Pause or resume an active recording only — when idle it does nothing and does not launch the recorder |
| SharePicker | Choose the display or window; the last source picked for the requesting app is pre-selected (Enter/click still confirms) |
| Recording HUD | Compact bottom pill: timer, segmented audio meter, MIC indicator (lit when the microphone is a captured source), Pause/Resume, Pen, Stop |
| Pen (in HUD) | Freeze-frame annotation: Pen captures a still of the output and draws it back full-screen (not capture-excluded, so the recording holds that frozen frame with your strokes); draw, press Pen again to resume live recording. Strokes are also saved beside the MP4 as `<name>.annotations.json` (timestamped points) when the recording saves. Clear removes the current strokes |
| Library (in sheet) | Newest recordings from `~/Videos/Smoothium` with size/date/stroke count, each exportable to WebM/GIF |

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `source` | `string` | `monitor` | `monitor` or `window` (the SharePicker still offers both lists for its type) |
| `countdown` | `integer` | `3` | Seconds between picking a source and recording (0–10); stop cancels |
| `audio` | `string` | `system` | `system`, `mic`, `both` or `none` |
| `fps` | `integer` | `30` | Frame rate (15–60) |
| `encoder` | `string` | `auto` | `auto` (hardware VA-API/NVENC/QSV if present, else x264 with a warning), `software` (x264), or `hardware` (errors when none is available) |

## Requirements

- A session where the ScreenCast portal is routed to Smoothium
  (`scripts/setup-desktop-session` does this on a seat).
- PipeWire for the stream and audio, GStreamer with `x264enc`, `avenc_aac` and
  `mp4mux`, and the built `smoothium-capture` helper. Hardware encoding needs
  a VA-API/NVENC/QSV GStreamer element. Export needs `ffmpeg` (VP9/GIF).

## Files

- `plugin.json` — Manifest, settings, shortcut and permissions.
- `index.tsx` — Shared recorder store, the daemon controller, the Quick
  controls sheet and the notification bridge.
- `state.ts` — The recorder state machine shared by sheet, HUD and actions.
- `../../system/helpers/recorderd.py` — Portal client, capture process and
  encoder.
- [`../../../src/tools/capture.c`](../../../src/tools/capture.c) — Native frame
  source.
- [`../../../tests/recorder-smoke.sh`](../../../tests/recorder-smoke.sh) and
  [`../../../tests/recorder-plugin-smoke.sh`](../../../tests/recorder-plugin-smoke.sh) —
  End-to-end recordings through the portal and through the plugin's shortcut.

## Not yet

- A timeline editor (beyond trim-start + WebM/GIF export), camera overlay and
  live annotations.
