# Smoothium Window Layouts & Two-Layer Dock Areas

**Status:** Phase 1 & Phase 2 implemented and verified in headless compositor suites (18 December 2026).

This document describes Smoothium's multi-mode window layout engine (**Floating**, **Columns**, and **Omarchy-style Sliding Tiles**), its **four-layer scene architecture** for **Desktop** and **On-Top Stacked Dock Areas**, **Monitor Power-Off & Hotplug Resilience**, and the **Super + Right-Click Window Action Menu**. For an interactive visual walkthrough and shortcut practice (**Keystroke Dojo**), press `Super+F1` or `Super+/` to open **[Smoothium Help](../desktop/plugins/smoothium-help/README.md)**.

---

## 1. Four-Layer Scene Architecture

Smoothium renders every monitor inside `<Screen output={output.name}>` in explicit sibling paint order (no `z-index`). Window docking uses this scene graph directly so docked apps are **real, live, interactive Wayland `<Window>` nodes**—never modal overlays or static mirrors.

```
┌───────────────────────────────────────────────────────────────────┐
│ Layer 4 · Shell Chrome                                            │
│           Floating Panel, Popups, Keystroke, Altscape, OSD,       │
│           Window Action Menu, Dock Drop Overlay, Lock             │
├───────────────────────────────────────────────────────────────────┤
│ Layer 3 · On-Top Dock Layer  (Toggleable · no dim scrim)          │
│           Live <Window>s docked above all workspaces              │
│           Behaves like a live scratchpad without a modal overlay  │
├───────────────────────────────────────────────────────────────────┤
│ Layer 2 · Workspace Layer    (Hideable via Show Desktop)          │
│           Dynamic horizontal workspaces                           │
│           Per-monitor, per-workspace: Floating | Columns | Sliding│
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
   - Pressing **Show Desktop (`Super+D`)** smoothly hides and slides away Layer 2 (normal workspace windows) on the **active monitor only** (the monitor under the pointer, falling back to the focused window's monitor), exposing the wallpaper and every live app docked on Layer 1 for direct interaction while leaving other monitors untouched. Focusing or launching a workspace window on that monitor, switching workspaces on it, or pressing `Super+D` again restores Layer 2.
2. **On-Top Dock Layer (Layer 3):**
   - Painted above all workspaces without dimming the screen or trapping focus, so users interact freely with both docked companion windows and normal workspace windows.
   - Pressing **Toggle On-Top Docks (``Super+` ``)** smoothly hides or reveals all Layer 3 docked windows on the **active monitor only**, leaving On-Top docks on other monitors untouched.
   - When a workspace window on that monitor enters **fullscreen**, Layer 3 hides automatically (matching the panel).
3. **Single-Owner `<Window>` Guarantee:**
   - Smoothium mounts exactly one `<Window window={id}>` per client ID. A window belongs to **either** a workspace (Layer 2) **or** a dock zone on Layer 1 or Layer 3—never both simultaneously.

---

## 2. Per-Monitor Window Layout Modes (Phase 1)

Layout modes are tracked **per monitor and per workspace** (`workspaceModes[workspace][output]`), initialized from `tiling.mode` in `~/.config/smoothium/desktop.json`. Pressing `Super+Shift+L` toggles **only the monitor under the mouse pointer**, leaving other monitors' layouts and windows untouched.

All workspace `<Window>` nodes remain mounted directly under `<Group key={workspace}>` with screen-local coordinates and compositor `transition={slide}` (switching to `instant` during pointer drags/resizes), so mode transitions never unmount/remount windows or drift.

### 2.1 Floating (`floating`)
- Classic GNOME-style floating placement centered within `output.workArea` with gentle cascade offsets.
- **Manual edge-snapping:** Dragging any normal top-level window to the left, right, or top screen edge previews and snaps to left half, right half, or maximized on drop.
- **Exact geometry backup (`floatingBackup`):** Switching from Floating into Columns or Sliding Tiles snapshots each window's floating box and maximized state (without overwriting that backup when cycling Columns → Sliding Tiles). Returning to Floating restores every window's exact pre-tiling geometry and maximized state, and seeds deterministic floating boxes for windows launched while tiled.

### 2.2 Columns (`columns`)
- Two-column auto-tiling (Tiling Shell heritage) with configurable inner/outer gaps, split ratio presets (`[0.33, 0.67, 0.205]`), shared divider drag-resize, and edge snapping.
- Auxiliary windows (dialogs, XDG portal file choosers, fixed-size prompts, wide-short HUD bars) and overflow windows remain floating cleanly (overflow windows inherit their `floatingBackup` box instead of drifting).

### 2.3 Sliding Tiles (`sliding` — Omarchy / Niri Style)
- Windows live on an **infinite horizontal strip of columns** per workspace and monitor.
- **Column widths:** Independent fractional width per column with presets (`33%`, `50%`, `67%`, `100%`) plus free border drag-resize. Default new-column width is configurable via `tiling.defaultWidth` (default `"half"`).
- **Vertical stacking:** Multiple windows can be stacked vertically inside a single column (`Super+[` consume / `Super+]` expel), sharing column height.
- **Compositor-driven camera glide:** Panning shifts every strip column's screen-local `x` together via compositor transitions without forcing client redraws.
  - Default pan policy: **minimal scroll** (shifts camera just enough to keep the focused column fully visible inside `workArea`).
  - Optional `tiling.centerActive`: centers the focused column horizontally.
  - **Overview & Switcher auto-reveal:** Selecting any off-screen window (or its transient dialog) from Altscape Overview, built-in Overview, Switchboard, Panel, or Keystroke clears any manual pan override, persists the target `camera` via `scrollStripToWindow`, and smoothly glides the strip to reveal that column on frame 0 — keeping the scrolled camera even when focus later moves to another monitor or a docked window.
- **Zero-conflict scrolling:**
  - `Super + Wheel` switches workspaces everywhere.
  - `Super + Shift + Wheel` pans the Sliding Tiles strip on the monitor under the pointer.
- **Window Session coordination:** Switching to Columns or Sliding Tiles never overwrites a window's remembered floating box in `window-session`; newly opened remembered apps on tiled monitors join the active tiled layout while stashing their floating restore geometry in `floatingBackup`.

### 2.4 Edge-Hold Workspace Switch Confirmation
- Dragging a window to the left, right, or top screen edge immediately highlights the snap target with an explicit action badge (`Release to Snap Left/Right`, `Release to Tile Left/Right`, or `Release to Maximize`) so a quick drop snaps cleanly without accidental workspace switches.
- Holding the dragged window inside the left or right edge band arms a **1500 ms** (`EDGE_HOLD_MS`) confirmation countdown: an animated 5 px vertical charge rail and edge pill (`← Workspace N`, `Workspace N →`, or `New Workspace →`) fill along the screen edge while the snap badge notes `Or hold for WS N…` (respecting `reduceMotion`).
- Releasing before `1500 ms` cancels the switch and performs the snap; holding until completion moves the window to the target workspace and flashes a confirmation HUD.

### Phase 1 Shortcuts

| Shortcut | Behavior |
| --- | --- |
| `Super+Shift+L` | Cycle layout on the monitor under the pointer (`Floating` → `Columns` → `Sliding Tiles`) |
| `Super+Left` / `Super+Right` | **Sliding:** focus previous/next column · **Floating/Columns:** snap left/right |
| `Super+Up` / `Super+Down` | **Sliding:** focus up/down in stacked column (or maximize/unmaximize) |
| `Super+Ctrl+Left` / `Super+Ctrl+Right` | **Sliding:** reorder focused column left/right |
| `Super+Shift+Wheel` | **Sliding:** pan column strip horizontally on pointer monitor |
| `Super+R` | **Sliding:** cycle focused column width (`33%` → `50%` → `67%` → `100%`) |
| `Super+[` / `Super+]` | **Sliding:** stack window into left column / unstack to new column |
| `Super+T` | Toggle float / tile on focused window |
| `Super+Shift+T` | **Columns:** cycle split ratio · **Sliding:** cycle column width |

---

## 3. Window Action Menu & Stacked Dock Areas (Phase 2)

### 3.1 Window Action Menu (`Super + Right-Click`)
- Short `Super + Right-Click` (`≤ 6 px` movement) on any window—floating, tiled, sliding, maximized, fullscreen, or docked—opens a Smoked Glass context menu at the pointer, while `Super + Right-Drag` preserves native resizing without detaching tiled windows:
  - **Drag Handlebar** at the top of the menu — grabbing and pulling past `6 px` smoothly fades in all **Dock Zones** across monitors with a live floating `<Mirror>` so you can drop the window directly into any zone without conflicting modifier keys.
  - **Take Window Screenshot** — captures that exact window (`screenshot({ window })`) to `~/Pictures/Screenshots/Smoothium-Window-*.png` and copies `image/png` to the clipboard.
  - **Maximize / Restore**, **Fullscreen**, **Tile / Float**, **Dock On Top**, **Dock to Desktop**, **Undock / Switch Layer**, **Move to Workspace**, **Move to Monitor**, and **Close**.

### 3.2 Stacked Dock Zones & Header Controls
- **Default non-overlapping 3×2 grid** (customizable per monitor via `tiling.dockZones` in `desktop.json`):
  - **Desktop Layer 1 (Sage accent):** `Top-Left`, `Bottom-Left`, `Center Widget`
  - **On-Top Layer 3 (Amber accent):** `Top Scratchpad`, `Top-Right`, `Bottom-Right`
- **Slim 28 px Smoked Glass Zone Header Bar (`DockZoneHeader`):**
  - **Stacked Window Tabs:** Dropping multiple windows into the same zone stacks them with clickable tabs. Clicking any tab switches the active window silently within a **16 px click deadzone** (never flashing other dock zones); grabbing and pulling even an inactive tab past `16 px` drags that specific window out of the stack.
  - **Distance-Driven Progressive Reveal:** Past `16 px` (`16 → 112 px` smoothstep), other dock zones fade in (`0 → 1`) and subtly bloom (`0.96 → 1.0`) while the source zone stays muted (`Current zone`). Pressing `Escape` or clicking an orphaned overlay always cancels cleanly.
  - **Per-Window Opacity Dial:** Compact slider (`25%–100%`) right beside the pin button dims or restores the docked `<Window>` while keeping the header bar crisp: click/drag the track, scroll the mouse wheel (`±5%`), or click the `%` badge to quick-toggle `100% ↔ 65%`.
  - **Layer Flip (`📌`), Undock (`×`), & Tear-Off:** Flip a window between Desktop and On-Top in one click, undock directly to the active workspace, or drag past `48 px` into open space to tear it off onto the active workspace at the pointer.
- **Session Memory:** `window-session` persists `{ zoneId, layer, opacity? }` alongside the underlying floating `restoreBox`, re-docking remembered apps automatically on reopen/relaunch.

### Phase 2 Shortcuts

| Shortcut | Behavior |
| --- | --- |
| `Super+D` | Show / Peek Desktop on the active monitor (hide/restore Layer 2 windows to expose Desktop Docks) |
| ``Super+` `` *(Super+Grave)* | Hide / Reveal On-Top Docks (Layer 3) on the active monitor |
| `Super+P` | Toggle Dock On Top on focused window (or undock if already On-Top) |
| `Super+Shift+P` | Toggle Dock to Desktop on focused window (or undock if already on Desktop) |
| `Super+Right-Click` | Open Window Action Menu (with Window Screenshot & Handlebar Drag-to-Dock) |

---

## 4. Monitor Power-Off & Hotplug Resilience

Multi-monitor setups routinely experience brief DPMS standby, HDMI/DisplayPort re-negotiation, or prolonged monitor power-offs. Smoothium preserves window ownership, dock assignments, and layout preferences across both transient bounces and extended disconnects:

- **2-second physical disconnect grace hold (`graceOutputs`):** When an enabled output disappears from both active (`outputs`) and connected (`all`) topologies, `desktop.tsx` keeps it in a 2000 ms grace set (`OUTPUT_DISCONNECT_GRACE_MS = 2000`) passed into the workspace reducer via `sync`. Existing windows and docked apps stay parked on their home output during brief bounces rather than dumping onto another monitor, while brand-new windows still open on connected outputs. Manually disabling an output in **Displays** (where the connector remains in `all`) bypasses the grace timer and relocates windows immediately.
- **Automatic return of docked windows (`homeOutput`):** Every docked entry stores `homeOutput` alongside its active `output`. If a monitor stays disconnected past the 2-second grace window, its docked windows rescue cleanly onto a connected monitor; the moment `homeOutput` reconnects, they automatically return to their original monitor and dock zone.
- **Temporary layout mode & sliding strip inheritance (`effectiveWorkspaceLayoutMode`):** When a connected monitor temporarily hosts rescued windows from a disconnected home monitor and has no explicit layout override of its own for that workspace, it inherits the home monitor's explicit layout mode (and Sliding Tiles strip) without mutating its own stored mode preference. Once the home monitor returns, both monitors resume their independent layouts.
- **`window-session` rescue guards:** During background snapshots, `captureWindow` in `desktop/policy/windowSession.ts` detects rescued windows (`home !== monitor`) and preserves their remembered `home` monitor, floating restore box, and tiled/pinned state so prolonged disconnects never clobber saved session geometry.

---

## 5. Module & Test Map

| File | Responsibility |
| --- | --- |
| `desktop/policy/slidingTiles.ts` + `.test.mjs` | Pure Sliding Tiles column/stack/camera engine |
| `desktop/policy/dockZones.ts` + `.test.mjs` | Pure dock zone geometry, stacking, hit-testing, tear-off & distance-reveal curve |
| `desktop/policy/workspaces.ts` + `.test.mjs` | Unified per-monitor layout, `floatingBackup`, `graceOutputs`, `homeOutput`, `effectiveWorkspaceLayoutMode`, single-owner `docked` & opacity reducer |
| `desktop/shell/WindowMenu.tsx` | `Super+Right-Click` Smoked Glass Window Action Menu with drag handlebar |
| `desktop/shell/DockOverlay.tsx` | `DockZoneHeader` (stacked tabs + opacity dial) & progressive `DockDropOverlay` |
| `desktop/desktop.tsx` | 4-layer `<Screen>` composition, 1500 ms edge-hold confirmation, disconnect grace timer, input bindings, window screenshot, transitions |
| `desktop/shell/Settings.tsx` | **Tiling** profile configuration |
| `desktop/plugins/keystroke/index.tsx` | Command palette actions for layouts, width cycling, stacking, docking, window screenshot & Smoothium Help |
| `desktop/plugins/window-session/` | Persisting floating restore geometry, dock zone/layer & opacity with hotplug rescue guards |
| `desktop/plugins/smoothium-help/` | Interactive visual guide & Keystroke Dojo (`Super+F1` / `Super+/`) |
| `tests/layouts-smoke.sh` + `tests/layouts.drive` | 2-monitor headless compositor test for independent Floating ↔ Columns ↔ Sliding Tiles |
| `tests/docks-smoke.sh` + `tests/docks.drive` | Headless compositor test for On-Top/Desktop docks, Show Desktop, `Super+Right-Click`, undock |
| `tests/edge-workspace-smoke.sh` + `tests/edge-workspace.drive` | Headless compositor test for 1500 ms edge-hold workspace switching |
