# Clipboard History (`clipboard`)

Built-in native plugin for searchable, persistent text and image clipboard history with pinned items, thumbnail previews, and `Super+Shift+V` quick access.

## Overview

- **ID:** `clipboard` (enabled by default; panel icon can be hidden while `Super+Shift+V` and background capture keep running)
- **Contributes:** `panel`, `service`, `overlay` (`overlayLayer: "modal"`), `actions`, `shortcuts`
- **Permissions:** `native`, `clipboard.write`, `input.shortcuts`

## Features

- **Text & image history:** Tracks copied text from Smoothium's compositor clipboard stream and watches Wayland clipboard selections via `wl-paste --watch` (0% CPU when idle) to capture copied PNG, JPEG, and WebP images—including screenshots copied with `Super+Shift+R` / `Super+Shift+S`.
- **Pinned items:** Pin any text or image entry from the row pin button or with `Ctrl+P` in the overlay. Pinned entries stay sorted at the top with a subtle accent indicator, are never evicted when history reaches `max-items`, and survive clicking **Clear** / **Clear unpinned**.
- **Survives restarts:** When `persist-history` is enabled (default), text entries, image metadata, and pinned states are saved atomically to `$XDG_DATA_HOME/smoothium/clipboard/history.json` (mode `0600`) alongside cached images and restored automatically on startup.
- **Image thumbnails & metadata:** Renders live `<Image>` previews with `type.mono` pixel dimensions, file size, and timestamps, and copies images back to the Wayland clipboard via `copyData(mime, bytes)`.
- **Filter tabs & live search:** Switch between **All**, **Pinned**, **Text**, and **Images** (`Tab` or click), type to filter immediately, navigate with `Up`/`Down`, press `Enter` or click to copy and auto-paste into the last focused window via `ydotool` (`Shift+Enter` copies without pasting), `Ctrl+P` to pin/unpin, `Delete` to remove an entry, or `Clear` to wipe unpinned history.
- **Panel face & sheet:** Quick access from the panel with inline pin buttons (or hide the panel icon in **Desktop Settings → Plugins → Clipboard History** and use `Super+Shift+V`).

## Shortcuts

| Key | Action |
| --- | --- |
| `Super+Shift+V` | Toggle the Clipboard History overlay |
| `Tab` (while open) | Cycle **All** → **Pinned** → **Text** → **Images** |
| `Up` / `Down` | Move selection |
| `Enter` / Click | Copy & paste selected text or image into last focused window (when `auto-paste` is enabled) |
| `Shift+Enter` | Copy selected text or image without auto-pasting |
| `Ctrl+P` | Pin or unpin the selected item |
| `Delete` | Remove selected item |
| `Escape` | Clear search filter, then close |

## Settings

| Key | Type | Default | Range | Description |
| --- | --- | --- | --- | --- |
| `max-items` | `integer` | `50` | `10`–`200` | Maximum text and image entries kept in history (pinned items are never evicted) |
| `persist-history` | `boolean` | `true` | — | Save clipboard history and pinned items to disk so they survive restarts |
| `capture-images` | `boolean` | `true` | — | Capture copied PNG/JPEG/WebP images via `wl-paste` |
| `max-image-mb` | `integer` | `10` | `1`–`50` | Maximum image size captured into the local cache |
| `auto-paste` | `boolean` | `true` | — | Automatically paste clicked/selected items into the last focused window (`Ctrl+V`, or `Ctrl+Shift+V` for terminals) |

## Storage & Files

- **History store & image cache:** `$XDG_DATA_HOME/smoothium/clipboard/history.json` and cached image blobs in `$XDG_DATA_HOME/smoothium/clipboard/` (mode `0600`, deduplicated by SHA-256, evicted images automatically deleted).
- `plugin.json` — Manifest, settings schema, and `Super+Shift+V` shortcut.
- `index.tsx` — `ClipboardService`, `ClipboardOverlay`, panel `Face`, and `ClipboardSheet`.
- `../../policy/clipboardHistory.ts` & `../../policy/clipboardHistory.test.mjs` — Pure history deduplication, pinning, persistence serialization/validation, PNG header parsing, filtering, and eviction policy + unit tests.
