# Screenshot (`screenshot`)

Built-in native capture plugin for interactive region screenshots, full-output captures, and on-screen OCR via Tesseract.

## Overview

- **ID:** `screenshot` (enabled by default; stays active in baseline mode)
- **Contributes:** `overlay` (`overlayLayer: "capture"`), `actions`, `shortcuts`
- **Permissions:** `screen.capture`, `clipboard.write`, `pictures.write`, `process.ocr`, `input.shortcuts`
- **Stacking:** Mounted in the reserved `capture` overlay layer so it opens directly **on top of** panel popups, Quick Settings, Switchboard, Altscape switchers, and Altscape/built-in Overviews. Only lock screens, polkit prompts, and the ScreenCast picker block it. Cancelling with `Escape` closes only the capture overlay and leaves whatever surface was underneath intact.

## Shortcuts & Controls

| Key | Action |
| --- | --- |
| `Super+Shift+R` | Capture a region (freezes all outputs, drag to select) |
| `Super+Shift+S` | Copy the active monitor directly to the clipboard |
| `Print` | Shell shortcut: save a full screenshot of the active monitor to `~/Pictures/Screenshots/` and copy it |
| `Enter` / `C` | Copy the selected region as PNG to the clipboard (transient toast, not saved to Notifications history) |
| `S` | Save the selected region to `$XDG_PICTURES_DIR/Screenshots/Smoothium-<timestamp>.png` (logged in Notifications) |
| `O` | Run Tesseract OCR on the selected region and copy recognized text to the clipboard |
| `Escape` | Cancel selection without closing underlying popups or overviews |

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `language` | `string` | `"eng"` | Tesseract OCR language code (overridden by `SMOOTHIUM_OCR_LANG` if set) |

Set via **Desktop Settings → Plugins → Screenshot** or CLI:

```sh
smoothium plugin set screenshot language eng
```

## Dependencies & Environment

- **OCR:** Requires `tesseract` and the configured language pack (e.g. `tesseract-ocr-eng`).
- **Save directory:** `$XDG_PICTURES_DIR/Screenshots` (defaults to `~/Pictures/Screenshots`), written with `0600` permissions.
- **Disable via env:** Set `SMOOTHIUM_SCREENSHOT=0` to disable the built-in Screenshot plugin (for example when using another portal screenshot client).

## Files

- `plugin.json` — Manifest, shortcuts, permissions, and `capture` overlay layer declaration.
- `index.tsx` — Multi-output frame capture, crop, PNG encoding, OCR invocation, and selection HUD.
