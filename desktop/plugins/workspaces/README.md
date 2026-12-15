# Workspace Indicator (`workspaces`)

Built-in native panel plugin that displays the active workspace on the panel and opens a quick workspace switcher sheet.

## Overview

- **ID:** `workspaces` (disabled by default; enable in **Desktop Settings → Plugins → Workspace Indicator** or via `smoothium plugin enable workspaces`)
- **Contributes:** `panel`
- **Permissions:** `native`

## Features

- **Panel face:** Renders compact dots (with an accent pill for the active workspace) or a monospace `index/count` ratio. Automatically switches to numeric display when more than 4 workspaces are open or when the panel is compact.
- **Scroll-wheel switching:** Scroll over the panel indicator to step between adjacent workspaces.
- **Popover sheet:** Lists every workspace with its open window count, lets you jump directly to any workspace with a click, and includes `↑` / `↓` controls to reorder occupied workspaces.

## Settings

| Key | Type | Default | Choices | Description |
| --- | --- | --- | --- | --- |
| `style` | `string` | `"dots"` | `dots`, `number` | Indicator style on the panel |

```sh
smoothium plugin enable workspaces
smoothium plugin set workspaces style number
```

## Files

- `plugin.json` — Manifest and `style` setting definition.
- `index.tsx` — Panel `Face` and `WorkspacesSheet` popover.
