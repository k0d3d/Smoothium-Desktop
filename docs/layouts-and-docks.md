# Smoothium Window Layouts & Two-Layer Dock Areas

**Status:** Architecture specification & phased implementation roadmap (16 December 2026).

This document defines Smoothium's multi-mode window layout engine (**Floating**, **Columns**, and **Omarchy-style Sliding Tiles**), its **four-layer scene architecture** for **Desktop** and **On-Top Window Dock Areas**, and the **Super + Right-Click Window Action Menu**.

---

## 1. Four-Layer Scene Architecture

Smoothium renders every monitor inside `<Screen output={output.name}>` in explicit sibling paint order (no `z-index`). Window docking leverages this scene graph directly so docked apps are **real, live, interactive Wayland `<Window>` nodes**—never modal overlays or static mirrors.

```
┌───────────────────────────────────────────────────────────────────┐
│ Layer 4 · Shell Chrome                                            │
│           Floating Panel, Popups, Keystroke, Altscape, OSD, Lock  │
├───────────────────────────────────────────────────────────────────┤
│ Layer 3 · On-Top Dock Layer  (Toggleable · no dim scrim)          │
│           Live <Window>s docked above all workspaces              │
│           Behaves like a live scratchpad without a modal overlay  │
├───────────────────────────────────────────────────────────────────┤
│ Layer 2 · Workspace Layer    (Hideable via Show Desktop)          │
│           Dynamic horizontal workspaces                           │
│           Per-workspace layout: Floating | Columns | Sliding      │
├───────────────────────────────────────────────────────────────────┤
│ Layer 1 · Desktop Dock Layer (Desktop Widgets Surface)            │
│           Live <Window>s pinned directly above the wallpaper      │
│           Persists across workspaces; revealed on Show Desktop    │
├───────────────────────────────────────────────────────────────────┤
│ Layer 0 · Wallpaper / Output Ground                               │
└───────────────────────────────────────────────────────────────────┘
```

### Layer Visibility & Interaction Rules
1. **Desktop Dock Layer (Layer 1):**
   - Painted immediately above the wallpaper and below normal workspace windows on its assigned monitor.
   - Persists across workspace switches.
   - Pressing **Show Desktop (`Super+D`)** smoothly hides/slides away Layer 2 (normal workspace windows), exposing the wallpaper and every live app docked on Layer 1 for direct interaction. Focusing or launching a workspace window, or pressing `Super+D` again, restores Layer 2.
2. **On-Top Dock Layer (Layer 3):**
   - Painted above all workspaces without dimming the screen or trapping focus, so users interact freely with both docked companion windows and normal workspace windows.
   - Pressing **Toggle On-Top Docks (``Super+` ``)** smoothly hides or reveals all Layer 3 docked windows at once.
   - When a workspace window enters **fullscreen**, Layer 3 hides automatically (matching the panel) unless explicitly revealed via the toggle shortcut.
3. **Single-Owner `<Window>` Guarantee:**
   - Smoothium allows exactly one `<Window window={id}>` instance per client ID. A window belongs to **either** a workspace (Layer 2) **or** a dock zone on Layer 1 or Layer 3—never both simultaneously.

---

## 2. Window Layout Modes (Phase 1)

Each workspace has a layout mode (`floating`, `columns`, or `sliding`) initialized from the user's profile (`tiling.mode`) and switchable per workspace at any time.

### 2.1 Floating (`floating`)
- Classic GNOME-style floating placement centered within `output.workArea` with gentle cascade offsets.
- **Manual edge-snapping:** Dragging any normal top-level window to the left, right, or top screen edge displays a translucent accent snap preview and snaps to left half, right half, or maximized on drop (available in both baseline and personal sessions).

### 2.2 Columns (`columns`)
- Two-column auto-tiling (Tiling Shell heritage) with configurable inner/outer gaps, ordered split ratio presets (`[0.33, 0.67, 0.205]`), shared divider drag-resize, and edge snapping.
- Auxiliary windows (dialogs, XDG portal file choosers, fixed-size prompts, wide-short HUD bars) and overflow windows remain floating cleanly.

### 2.3 Sliding Tiles (`sliding` — Omarchy / Niri Style)
- Windows live on an **infinite horizontal strip of columns** per workspace and monitor.
- **Column widths:** Each column has an independent fractional width with presets (`1/3`, `1/2`, `2/3`, `100%`) plus free border drag-resize. Default new-column width is configurable (`tiling.defaultWidth`, default `50%`).
- **Vertical stacking:** Multiple windows can be stacked vertically inside a single column (`Consume` / `Expel`), sharing the column's height.
- **Compositor-driven camera glide:** The strip renders inside a clipped `<Group x={-cameraX}>` animated via Smoothium's compositor transitions—panning never resizes or forces client redraws.
  - Default pan policy: **minimal scroll** (shifts `cameraX` just enough to keep the focused column fully visible inside `workArea`).
  - Optional `tiling.centerActive`: centers the focused column horizontally.
- **Zero-conflict scrolling:**
  - `Super + Wheel` switches workspaces everywhere.
  - `Super + Shift + Wheel` (and `Super + Left/Right`) pans / navigates the Sliding Tiles strip.
- **Float escape hatch:** `Super+T` floats or re-tiles any window; auxiliary dialogs and HUDs always float above the strip.

### Phase 1 Shortcuts

| Shortcut | Behavior |
| --- | --- |
| `Super+Shift+L` | Cycle active workspace layout (`Floating` → `Columns` → `Sliding Tiles`) |
| `Super+Left` / `Super+Right` | **Sliding:** focus previous/next column · **Floating/Columns:** snap left/right |
| `Super+Ctrl+Left` / `Super+Ctrl+Right` | **Sliding:** move focused column left/right |
| `Super+Shift+Wheel` | **Sliding:** pan column strip horizontally |
| `Super+R` | **Sliding:** cycle focused column width (`33%` → `50%` → `67%` → `100%`) |
| `Super+[` / `Super+]` | **Sliding:** consume window into left column / expel window out of column |
| `Super+T` | Toggle float / tile on focused window |
| `Super+Shift+T` | **Columns:** cycle split ratio · **Sliding:** cycle column width |

---

## 3. Window Action Menu & Stacked Dock Areas (Phase 2)

### 3.1 Window Action Menu (`Super + Right-Click`)
- Right-clicking a window while holding `Super` (short tap, preserving `Super + Right-Drag` for resize) opens a native Smoked Glass context menu at the pointer:
  - **Window Screenshot** — captures that specific window to PNG & clipboard.
  - **Maximize / Restore**, **Fullscreen**, **Tile / Float**, **Move to Workspace / Monitor**, **Close**.
  - **Dock to Desktop** / **Dock On Top** / **Undock**.
  - **Drag Handlebar** at the top of the menu — grabbing and dragging the handlebar illuminates all **Dock Areas** (Desktop & On-Top zones) so you can drop the window directly into any zone without conflicting modifier keys.

### 3.2 Stacked Dock Zones
- **Built-in & Custom Zones:** Monitors ship with clean preset zones (corners & edge strips) plus custom user-defined zones persisted per monitor.
- **Tab / Stack per Zone:** Dropping multiple windows into the same dock zone **stacks** them inside that slot with a compact Smoked Glass tab pill bar to switch, reorder, or tear off individual windows.
- **Tear-Off & Session Memory:** Dragging a docked window out past the tear-off threshold returns it to the active workspace. **Window Session** remembers docked app → `(zoneId, layer)` assignments across restarts.

### Phase 2 Shortcuts

| Shortcut | Behavior |
| --- | --- |
| `Super+D` | Show / Peek Desktop (hide/restore Layer 2 windows to expose Desktop Docks) |
| ``Super+` `` *(Super+Grave)* | Hide / Reveal all On-Top Docks (Layer 3) |
| `Super+P` / `Super+Shift+P` | Dock focused window On-Top / to Desktop (or undock if already docked) |
| `Super+Right-Click` | Open Window Action Menu (with Screenshot & Handlebar Drag-to-Dock) |

---

## 4. Module Map

| File | Responsibility |
| --- | --- |
| `desktop/policy/slidingTiles.ts` | Pure Sliding Tiles column/stack/camera engine + `.test.mjs` |
| `desktop/policy/dockZones.ts` *(Phase 2)* | Pure stacked dock zone geometry, hit-testing & layer state + `.test.mjs` |
| `desktop/policy/workspaces.ts` | Unified workspace reducer (`mode`, `sliding`, edge-snap, future `docked`) |
| `desktop/desktop.tsx` | 4-layer `<Screen>` composition, input bindings, animations |
| `desktop/shell/Settings.tsx` | **Tiling** / **Layouts & Docks** profile configuration |
| `desktop/plugins/keystroke/` | Command palette actions for layouts, width cycling, stacking & docking |
| `desktop/plugins/window-session/` | Persisting layout/dock placements across restarts |
