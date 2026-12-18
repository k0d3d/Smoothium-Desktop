# Clipboard History (`clipboard`)

Built-in native plugin for searchable text and image clipboard history with thumbnail previews and `Super+Shift+V` quick access.

## Overview

- **ID:** `clipboard` (enabled by default; panel icon can be hidden while `Super+Shift+V` and background capture keep running)
- **Contributes:** `panel`, `service`, `overlay` (`overlayLayer: "modal"`), `actions`, `shortcuts`
- **Permissions:** `native`, `clipboard.write`, `input.shortcuts`

## Features

- **Text & image history:** Tracks copied text from Smoothium's compositor clipboard stream and watches Wayland clipboard selections via `wl-paste --watch` (0% CPU when idle) to capture copied PNG, JPEG, and WebP images—including screenshots copied with `Super+Shift+R` / `Super+Shift+S`.
- **Image thumbnails & metadata:** Renders live `<Image>` previews with `type.mono` pixel dimensions, file size, and timestamps, and copies images back to the Wayland clipboard via `copyData(mime, bytes)`.
- **Filter tabs & live search:** Switch between **All**, **Text**, and **Images** (`Tab` or click), type to filter immediately, navigate with `Up`/`Down`, press `Enter` or click to copy and auto-paste into the last focused window via `ydotool` (`Shift+Enter` copies without pasting), `Delete` to remove an entry, or `Clear` to wipe history and cached image files.
- **Panel face & sheet:** Quick access from the panel (or hide the panel icon in **Desktop Settings → Plugins → Clipboard History** and use `Super+Shift+V`).

## Shortcuts

| Key | Action |
| --- | --- |
| `Super+Shift+V` | Toggle the Clipboard History overlay |
| `Tab` (while open) | Cycle **All** → **Text** → **Images** |
| `Up` / `Down` | Move selection |
| `Enter` / Click | Copy & paste selected text or image into last focused window (when `auto-paste` is enabled) |
| `Shift+Enter` | Copy selected text or image without auto-pasting |
| `Delete` | Remove selected item |
| `Escape` | Clear search filter, then close |

## Settings

| Key | Type | Default | Range | Description |
| --- | --- | --- | --- | --- |
| `max-items` | `integer` | `40` | `10`–`200` | Maximum text and image entries kept in history |
| `capture-images` | `boolean` | `true` | — | Capture copied PNG/JPEG/WebP images via `wl-paste` |
| `max-image-mb` | `integer` | `10` | `1`–`50` | Maximum image size captured into the local cache |
| `auto-paste` | `boolean` | `true` | — | Automatically paste clicked/selected items into the last focused window (`Ctrl+V`, or `Ctrl+Shift+V` for terminals) |

## Storage & Files

- **Image cache:** `$XDG_DATA_HOME/smoothium/clipboard/` (mode `0600`, deduplicated by SHA-256, evicted images automatically deleted).
- `plugin.json` — Manifest, settings schema, and `Super+Shift+V` shortcut.
- `index.tsx` — `ClipboardService`, `ClipboardOverlay`, panel `Face`, and `ClipboardSheet`.
- `../../policy/clipboardHistory.ts` & `../../policy/clipboardHistory.test.mjs` — Pure history deduplication, PNG header parsing, filtering, and eviction policy + unit tests.
