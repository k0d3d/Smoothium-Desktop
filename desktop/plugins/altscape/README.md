# Altscape (`altscape`)

Built-in native window switcher and Desktop Overview plugin with 12 live-preview layouts, spring motion, drag-to-workspace management, and workspace/monitor filtering.

## Overview

- **ID:** `altscape` (enabled by default; stays active in baseline mode)
- **Contributes:** `panel`, `overview`, `overlay` (`overlayLayer: "modal"`), `actions`, `shortcuts`
- **Permissions:** `native`, `input.shortcuts`
- **Panel visibility:** Can be hidden from the panel in **Desktop Settings → Plugins → Altscape → Show icon in panel** while keeping `Super` Overview and `Super+Alt+Tab` active.

## Entry Points

1. **Desktop Overview (`Super`):** Replaces the built-in windows Overview through the `overview` slot, pinned to the monitor where it was opened (moving the mouse across monitors never pulls Overview onto another screen). Use **Apps**, `Super+Space`, or `Super+A` to open the composable app launcher (Keystroke by default, or the built-in app grid). Disable Altscape to fall back to the built-in windows Overview.
2. **Window Switcher (`Super+Alt+Tab` / `Super+Alt+Shift+Tab`):** Opens the modal switcher overlay pinned to its launch monitor. Hold `Super+Alt` and tap `Tab` to step; release `Alt` to switch when **Switch on release** is enabled. Plain `Alt+Tab` still opens Switchboard.
3. **Panel Gallery:** Click the Altscape icon on the panel to preview all 12 animated layouts, switch layouts immediately, or tune motion & settings.

## Layouts (12)

`overview` (default), `grid`, `strip`, `carousel`, `ring`, `list`, `stack`, `dock`, `compact`, `spread`, `columns`, `fan`.

- **Drag & drop:** Drag window cards onto workspace pills in the strip or drag between miniature workspace previews in `overview` to move windows across workspaces. Drag any occupied workspace tile horizontally in the top strip to reorder workspaces (or use `Super+Ctrl+PageUp` / `Super+Ctrl+PageDown` on the desktop).
- **Dock layer badges:** Windows pinned to a Dock Area show a top-left pill badge on cards (amber **On-Top** with a pin icon, or sage **Desktop** with a display icon; icon-only on narrow thumbnails), `On-Top Dock` / `Desktop Dock` labels in `list` rows, and a `· On-Top` / `· Desktop` suffix in the focused title footer.
- **Close badge:** Hovering cards exposes an `×` close button (or middle-click / press `Delete`).
- **Mouse wheel:** Configurable via `scroll-mode`:
  - `edge-switch` (default): On window-cycling layouts (`carousel`, `strip`, `ring`, `stack`, `fan`, `dock`, `list`), scrolling cycles windows until the first or last window and then spills smoothly into the adjacent workspace (landing on its first window scrolling forward, or its last window scrolling backward); `Ctrl+Scroll` jumps workspaces directly. On grid layouts (`grid`, `overview`, `spread`, `columns`, `compact`), scrolling switches workspaces and `Ctrl+Scroll` cycles windows.
  - `ctrl-windows`: Scrolling always switches workspaces, and `Ctrl+Scroll` cycles windows on every layout.
- **Monitor-aware workspace previews:** When `monitor` is set to `current`, the top workspace preview strip filters thumbnails strictly to the monitor Altscape opened on and projects each window using monitor-local geometry and aspect ratio (with slim edge peeks for off-screen Sliding Tiles columns). When `monitor` is `all`, thumbnails display the combined multi-monitor map.
- **Backdrop click:** Clicking outside any window card in Overview enters the active workspace, focusing the currently highlighted window if it belongs to that workspace (preferring the active monitor when `monitor === "current"`), otherwise the most-recently-used window on that workspace, or simply closing Overview on an empty workspace.
- **Screenshots:** Screenshot capture (`Super+Shift+R`, `Super+Shift+S`, `Print`) works directly on top of Altscape Overviews.

## Keyboard Shortcuts (while open)

| Key | Action |
| --- | --- |
| `Arrow keys` / `Tab` / `Shift+Tab` | Move selection |
| `Home` / `End` | Jump to first / last window |
| Type / `Backspace` | Filter live by window title or app name |
| `Enter` / Click | Activate selected window |
| `Delete` / Middle click | Close selected window |
| `[` / `]` | Cycle through all 12 layouts (persists to settings) |
| `1`–`9` (when search is empty) | Jump directly to a numbered workspace |
| `Escape` | Clear search filter first, then close |

Workspace scope (`scope`) and monitor scope (`monitor`) are configured in **Desktop Settings → Plugins → Altscape** (or via `smoothium plugin set altscape scope|monitor ...`).

## Settings

| Key | Type | Default | Choices / Range |
| --- | --- | --- | --- |
| `layout` | `string` | `"overview"` | `grid`, `strip`, `carousel`, `ring`, `list`, `overview`, `stack`, `dock`, `compact`, `spread`, `columns`, `fan` |
| `motion` | `string` | `"lift"` | `lift`, `grow`, `bounce`, `glow`, `spotlight`, `outline`, `none` |
| `opening` | `string` | `"zoom"` | `zoom`, `fade`, `slide`, `rise`, `drop`, `unfold`, `none` |
| `closing` | `string` | `"fade"` | `zoom`, `fade`, `slide`, `rise`, `drop`, `unfold`, `none` |
| `speed` | `integer` | `180` | `40`–`600` ms |
| `backdrop` | `boolean` | `true` | Blur backdrop behind stage |
| `scope` | `string` | `"all"` | `all`, `current`, `other` |
| `monitor` | `string` | `"all"` | `all`, `current` |
| `preview` | `integer` | `240` | `120`–`520` px |
| `gap` | `integer` | `12` | `0`–`48` px |
| `titles` | `boolean` | `true` | Show window titles |
| `switch-on-release` | `boolean` | `true` | Activate on modifier release in switcher mode |
| `scroll-mode` | `string` | `"edge-switch"` | `edge-switch` (cycle windows to edge then switch workspace), `ctrl-windows` (`Ctrl+Scroll` windows, scroll workspaces) |

## Files

- `plugin.json` — Manifest, settings schema, and shortcut definitions.
- `index.tsx` — Switcher overlay entry and plugin export.
- `overview.tsx` — `overview` slot provider (`OverviewProvider`).
- `stage.tsx` — Shared interactive stage, live `Mirror` cards, drag-to-workspace, and workspace strip.
- `gallery.tsx` — Panel popover layout gallery and quick motion settings.
- `motion.ts` — Spring/easing presets and layout transitions.
- `../../policy/altscape.ts` & `../../policy/altscape.test.mjs` — Pure geometry, filtering, and ordering policy + unit tests.
