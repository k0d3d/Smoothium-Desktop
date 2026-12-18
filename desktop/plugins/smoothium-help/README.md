# Smoothium Help

Composable interactive guide studio, live layout & dock sandboxes, Explorer Quests, and the **Keystroke Dojo** for Smoothium.

## Contributions

- **`help`** — Native Smoked Glass Help Studio modal (`Super+F1`, `Super+/`, Keystroke `"Smoothium Help"`, or the panel sheet CTA).
- **`panel`** — Top-bar/rail `?` icon face and quick-access sheet with Explorer Rank/XP, Tip of the Moment shuffler, and essential shortcuts.
- **`quick-settings`** — Quick access entry inside Quick Controls.
- **`actions`** — `tip` action to send a Smoothium pro tip notification.

## Highlights

- **Welcome & Live Tour**: Live system pulse (active monitors, workspaces, open windows, enabled plugins), 4-layer architecture overview, tip shuffler, and Explorer Quests.
- **Layouts & Tiling**: Interactive miniature desktop preview animating live between **Floating**, **Columns**, and **Sliding Tiles** (including column width cycling).
- **Stacked Dock Areas**: Interactive 4-layer dock sandbox covering all six default zones with live **Show Desktop (`Super+D`)**, **Hide On-Top (`Super+\``)**, and **Opacity** toggles.
- **Overview & Launcher**: Quick visual reference for AltScape's 12 layouts and Keystroke's inline command prefixes.
- **Shortcuts & Key Lab (Keystroke Dojo)**: Live shortcut practice mode with real-time keycap lighting, streaks, XP rewards, and full categorized shortcut reference.
- **Plugins & Tools**: Live status grid of installed Smoothium plugins and built-in shell services.

## Settings

| Key | Default | Description |
| --- | --- | --- |
| `default-chapter` | `"welcome"` | Starting chapter (`welcome`, `layouts`, `docks`, `overview`, `shortcuts`, `plugins`) |
| `show-quests` | `true` | Show Explorer Quests & XP progression |
| `daily-tip` | `true` | Show Tip of the Moment card in the panel sheet |
| `compact-keycaps` | `false` | Use compact monospace shortcut badges |

## Keyboard Navigation

- `Super+F1` or `Super+/` — Toggle Smoothium Help Studio
- `1`–`6` — Jump directly to chapters 1–6
- `/` — Focus smart fuzzy guide search
- `Escape` — Exit Dojo practice, clear search, or close the studio
