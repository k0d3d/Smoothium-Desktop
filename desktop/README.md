# Smoothium Desktop

The desktop shell that runs at login: a GNOME-like floating window manager,
overview, floating panel, notifications, lock and session controls, written as a
Smoothium world in React/TSX.

The world entry is `desktop.tsx`. Because the SDK names persistent state after
the entry file, the session state lands in
`$XDG_STATE_HOME/smoothium/desktop.json` — the same file the shell has always
used, so the migration into this directory did not reset any windows or
preferences.

## Layout

| Path | What lives there |
| --- | --- |
| `desktop.tsx` | World entry: input, window policy wiring, screen chrome, capture, shims |
| `plugins/screenshot/` | Bundled native region selector, local OCR, clipboard and PNG export |
| `plugins/recorder/` | Native screen recorder: ScreenCast source, H.264/AAC MP4, Quick controls sheet |
| `plugins/altscape/` | Native window switcher and Desktop Overview layout composable |
| `plugins/keystroke/` | Raycast/Vicinae-inspired composable command palette and app launcher (`Super+Space`) |
| `plugins/clipboard/` | Searchable text & image clipboard history service, panel sheet and `Super+Shift+V` overlay |
| `plugins/window-session/` | Background geometry memory and optional login session relaunch service |
| `plugins/kdeconnect/` | Native KDE Connect panel face and GSConnect-backed device sheet |
| `plugins/smoothium-help/` | Interactive visual guide, shortcut reference & Keystroke Dojo (`Super+F1` / `Super+/`) |
| `plugins/workspaces/` | Optional workspace indicator panel plugin (disabled by default) |
| `settings.ts` | Profile merge, baseline gate, built-in defaults and dock reserve |
| `shell/Settings.tsx` | Native Desktop Settings sheet: profile sections and plugin management |
| `policy/settingsForm.ts` | Pure form schema types, panel fitting and field parsing |
| `system/profile.ts` | CLI bridge to the profile validator and plugin registry |
| `policy/` | Pure reducers and their tests: workspaces, sliding tiles, dock zones, overview/search, displays, dock order, audio/network prefs, idle, sharing, switching |
| `shell/` | Surfaces: Panel, Dock, Overview, WindowMenu, DockOverlay, Switchboard, Session, Services, Displays, SharePicker, Authorization, Vitals |
| `system/` | Vendored platform modules (applications, notifications, polkit, network, sound, power, media) and Python helpers |
| `ui/` | Design tokens, primitives, motion and the token contract test |
| `design.tsx` | Design board: every token, type role and primitive on one page |

### Window Layouts & Stacked Dock Areas

Smoothium supports per-monitor, per-workspace **Floating**, **Columns**, and
Omarchy-style **Sliding Tiles** layouts (`Super+Shift+L` cycles the monitor
under the pointer while preserving floating geometry across switches), a
four-layer **Desktop Dock** (per-monitor `Super+D` Show Desktop / `Super+Shift+P`) and
**On-Top Dock** (per-monitor ``Super+` `` / `Super+P`) system with stacked zone tabs,
per-window opacity dials, and distance-driven drag-to-dock, a **1500 ms**
edge-hold workspace switch confirmation rail, **monitor power-off & hotplug
resilience** (2 s disconnect grace hold + automatic return via `homeOutput`),
and a `Super+Right-Click` **Window Action Menu** with single-window screenshots
and a drag handlebar. See [docs/layouts-and-docks.md](../docs/layouts-and-docks.md)
for the full specification and shortcut table.

### Per-Device Sound, Brightness & Network Memory

Smoothium remembers hardware preferences per physical device in `$XDG_DATA_HOME/smoothium/` (default `~/.local/share/smoothium/`):

- **Audio devices (`audio-devices.json`):** Remembers volume and mute per output sink and input microphone keyed by stable PipeWire `node.name` (surviving reboots, Bluetooth reconnects, and USB/HDMI hotplugs), plus the default output and input device. Reconnecting a headset or switching devices in the **Sound Mixer** immediately restores that device's saved level, and inactive Mixer rows show their remembered percentage or `Muted` badge.
- **Display backlight (`brightness.json`):** Remembers per-backlight brightness percentage and restores it on session start when `/sys/class/backlight` is present.
- **Wi-Fi adapters (`network-adapters.json`):** Remembers which USB/PCI Wi-Fi NICs are enabled or disabled and the preferred scanning adapter across sessions.

### System tray and KDE Connect

The panel’s tray face opens **System tray**: live StatusNotifierItem/AppIndicator
icons with tooltips, process-name resolution for generic Electron `*_status_icon_*`
entries, and attention marks. Left-click activates an item (automatically falling
back to its DBusMenu when an app does not implement `Activate`, such as Electron
tray icons); right-click or the menu button opens its DBusMenu-backed tray menu
in the sheet, including checkmarks, separators and submenus, safe across
multi-monitor panels. Scroll and secondary actions are forwarded on the bus.

### KDE Connect

Pair and configure devices in the installed **GSConnect** preferences (also
reachable from the panel’s **KDE Connect** sheet). The built-in KDE Connect
plugin reuses GSConnect’s session D-Bus service to list paired devices with
connection and battery status, pair new devices, open **Remote Input**, share
the text clipboard, and ring or ping a phone via compact icon buttons. Each paired device's controls also include
**File / URL**, which opens an inline field for a local file path, `~/…` path,
`file://` URI or `http(s)://` link and sends it with GSConnect's `shareFile` or
`shareUri` action. The folder icon beside the field opens the desktop's default
file chooser through the `org.freedesktop.portal.FileChooser` portal and fills
the field with the selected file. It starts GSConnect automatically when needed; when
GSConnect is unavailable the sheet says so instead of showing an empty device
list.

KDE Connect's **Remote Input** screen on the phone works through GSConnect's
mousepad plugin: pointer motion, left/right/middle clicks, drag hold/release,
two-finger scroll and remote keyboard text/modifiers are delivered to
Smoothium. `scripts/desktop-env` links `ydotool` and `wtype` in
`~/.local/bin` to the built `smoothium-input` helper; it forwards them to the
compositor's trusted `smoothium-drive` virtual pointer and keyboard. No uinput
device or root daemon is needed. GSConnect only shares control when its
**Share control** preference is enabled (it is by default).

### Plugins

Plugins are components mounted into declared slots by `PluginHost` —
`panel`, `quick-settings`, `actions`, `shortcuts`, `overlay`, `overview`,
`launcher`, `help` and `service`.
Built-ins are fallback components rather than shell branches, so the Super
Overview is the last enabled `overview` component (Altscape when active,
otherwise the built-in Overview), the `Super+Space` / `Super+A` app launcher
is the last enabled `launcher` component (Keystroke when active, otherwise the
built-in app grid), and the `Super+F1` / `Super+/` guide is the last enabled
`help` component (**Smoothium Help** when active, otherwise the built-in Help
fallback). See [docs/plugin-system.md](../docs/plugin-system.md) for the
composition rules.

Open **Desktop Settings → Plugins** to install a folder, inspect permissions,
enable or disable a plugin, change its settings or update it from its local
source. Switches take effect without saving the profile or restarting the
world. Use the refresh button to see changes made outside the window.
Baseline mode pauses user plugins. See the [plugin guide](../docs/plugins.md)
for the CLI, examples and permission model.

### Screenshot plugin

Press **Super+Shift+R** and drag on one display. Release to keep the selection
and toolbar open. Drag again to replace it, or **Esc** to cancel.

- **Copy** (`C` or Enter) puts the selected PNG on the Wayland clipboard.
- **Save** (`S`) writes a private PNG in `Pictures/Screenshots` (honors `XDG_PICTURES_DIR`).
- **OCR** (`O`) copies recognized text. Recognition runs locally using Tesseract;
  install `tesseract-ocr` and `tesseract-ocr-eng` for English. Set
  `SMOOTHIUM_OCR_LANG` to an installed language or combination such as `eng+deu`.

**Super+Shift+S** copies the current output. Print and Quick Settings still save
and copy the full output. The bundled plugin registers both chords through
GlobalShortcuts. Set `SMOOTHIUM_SCREENSHOT=0` before login to disable it and
allow `enquadre.desktop` to autostart instead. Screenshot is enabled by default
through the plugin registry, including in baseline mode. Set **OCR language**
under Plugins and press Enter; `SMOOTHIUM_OCR_LANG` overrides it if set.

`policy/` modules are plain TypeScript with no Smoothium imports, so they run
under `node --test` and can be reasoned about without a compositor.

## Key shortcuts

| Shortcut | Action |
| --- | --- |
| `Super` (tap) | Toggle Desktop Overview (**Altscape** when enabled, else built-in) |
| `Super+Space` / `Super+A` | Toggle **Keystroke** command palette & app launcher |
| `Super+F1` / `Super+/` | Open **Smoothium Help** interactive guide & Keystroke Dojo |
| `Super+Alt+Tab` | Open **Altscape** modal window switcher |
| `Alt+Tab` / `Super+Tab` / `Super+W` | Open **Switchboard** window switcher |
| `Super+S` | Open Quick controls (remembered per-device Sound Mixer, multi-NIC Wi-Fi, Bluetooth, Power, Settings) |
| `Super+V` / `Super+M` | Open Notifications & Calendar |
| `Super+F10` | Keyboard-focus the floating panel |
| `Super+Return` / `Super+L` | Open default terminal / Lock screen |
| `Super+Shift+L` | Cycle layout on the pointer monitor (`Floating` → `Columns` → `Sliding Tiles`) |
| `Super+Left` / `Right` / `Up` / `Down` | Sliding: navigate columns/stack · Floating/Columns: snap or maximize/restore |
| `Super+R` / `Super+[` / `Super+]` | Sliding: cycle column width / stack into column / unstack to new column |
| `Super+Ctrl+Left` / `Super+Ctrl+Right` | Sliding: reorder focused column left/right |
| `Super+T` / `Super+Shift+T` / `Super+F` | Toggle float/tile · cycle split ratio or column width · fullscreen |
| `Super+D` / ``Super+` `` | Per-monitor Show Desktop (reveal Layer 1) / Toggle On-Top Docks (Layer 3) |
| `Super+P` / `Super+Shift+P` | Toggle Dock On Top / Toggle Dock to Desktop for focused window |
| `Super+Right-Click` | Open Window Action Menu (drag handlebar to dock, Window Screenshot, move, close) |
| `Super+PageUp` / `PageDown` (`+Shift` / `+Ctrl`) | Switch workspace · move window to workspace · reorder workspace |
| `Super+Wheel` / `Super+Shift+Wheel` | Switch workspace · pan Sliding Tiles strip on pointer monitor |
| `Super+Shift+V` | Toggle **Clipboard History** overlay (text + images, auto-paste) |
| `Super+Shift+R` / `Super+Shift+S` / `Print` | Region capture (Copy/Save/OCR) / Copy active monitor / Save & copy monitor |

## Documentation

- [docs/layouts-and-docks.md](../docs/layouts-and-docks.md) — Multi-mode layouts, 4-layer docks, edge-hold confirmation & monitor hotplug resilience
- [docs/plugin-system.md](../docs/plugin-system.md) — Composable slot architecture and contribution contracts
- [docs/plugins.md](../docs/plugins.md) — Built-in plugin catalog, CLI, declarative widgets and native module API
- [docs/extension-parity.md](../docs/extension-parity.md) — GNOME extension coverage and Smoothium-native feature matrix
- [docs/design-language.md](../docs/design-language.md) — Floating Glass Modules visual and interaction contract
- [plugins/smoothium-help/README.md](plugins/smoothium-help/README.md) — Smoothium Help interactive visual guide & Keystroke Dojo

## Baseline mode

The GNOME-like baseline is a policy layer, not a second shell. It is selected
when `~/.config/smoothium/baseline` exists or `DESKTOP_BASELINE=1` is set.
It turns off tiling, snapping, edge-hold transfer, the custom switchboard ranking and Stay
Awake; it keeps Activities, Alt+Tab/Super+Tab, search, previews, workspaces,
notifications, session controls, capture and the glass theme.

The personal profile is `~/.config/smoothium/desktop.json`, managed by
`scripts/desktop-config`. Removing the baseline marker restores it on the next
reload.

## Floating panel

The application dock lives between navigation and the tray on the primary
output (matching installed `.desktop`, Flatpak, and Snap app IDs to pinned
entries). `Super+F10` focuses the panel; Tab moves between actions, Return
activates and Escape dismisses. `Super+Space` (and `Super+A` or the dock Apps
button) opens the composable app launcher (**Keystroke** by default). Holding
Super while scrolling switches workspaces anywhere; in Altscape Overview, mouse
wheel behavior is configurable (`edge-switch` cycles windows to the first/last
window then spills into the adjacent workspace on sequence layouts, or
`ctrl-windows` binds `Ctrl+Scroll` to windows and plain scroll to workspaces),
and clicking empty space enters the active workspace focusing the selected or
most-recently-used window. Reorder workspaces by dragging workspace tiles in
Overview or pressing `Super+Ctrl+PageUp` / `Super+Ctrl+PageDown`. Click a
running app to focus it or choose a window. Right-click for open window
previews (with per-window close), `.desktop` app actions (such as New Window or
New Incognito Window), pinning and quitting; Shift-click to cycle, middle-click
to launch. Clicking the clock opens
grouped notifications above the calendar; clicking a notification attends to
and clears it. `Super+S` opens Quick controls (including multi-NIC Wi-Fi
adapter switching & persistence and an icon-driven Power menu). Floating
dialogs, XDG portal file choosers, fixed-size prompts and compact HUD toolbars
automatically stay floating at their natural bounds and are excluded from
auto-tiling and maximized session restores.

Open Desktop Settings from the gear in Quick controls (`Super+S`). Choose Lens
or Form under Appearance. Set the edge, alignment and offset under Panel & Dock. Free placement uses X, Y and
Horizontal. Panel geometry is configurable under `panel`: `size` is the island
thickness (default 48), `iconSize` the app artwork size (default 32),
`paddingStart` and `paddingEnd` are independent left/right inner spacing
(top/bottom when the panel is horizontal), and `margin` is the gap from the
output edge (default 4). **Window gap** (`windowGap`, default 4) leaves space
between the panel and maximized windows, on whichever edge the panel occupies.

Region capture keeps Settings visible. Escape cancels selection and returns
to the same section, with unsaved changes intact.

Settings is a native Smoothium sheet: glass or matte from the profile, the
20/12/8 concentric radii, grid spacing, mono numerals, hover/press/focus states
and accent only as a rim, thumb or small icon. The GTK editor in
`scripts/desktop-config edit` remains as a CLI fallback.

Increasing icon size or spacing grows the panel only when needed. Reducing panel
size shrinks the icon first, then scales both spacings proportionally once the
icon reaches 12px. The screen-edge gap is independent.

Saving writes the validated profile atomically; the running world watches that
file and reloads in place, so panel, theme and placement changes apply without
restarting the compositor or logging out. Edge panels reserve `size + margin + windowGap`
logical pixels (56px by default); free placement reserves none. Glass and
Reduce motion are independent.

## Run

From a running Wayland session:

```sh
scripts/run-nested
```

As the seat's session (the GDM entry calls this through
`~/.local/bin/smoothium-session`):

```sh
scripts/desktop-session
scripts/desktop-session --check    # validate Node, PAM, dbus and the profile
```

GDM checks the entry's `TryExec` as its own user and caches the session list.
Keep `~` and `~/.local` traversable (`chmod o+x ~ ~/.local`), or install the
launcher under `/usr/local/bin` and point the entry there, then restart
`gdm.service` after installing or editing
`packaging/smoothium-desktop.desktop`.

`SMOOTHIUM_WORLD` selects another world. When no profile file exists,
`DESKTOP_OPTIONS` supplies the profile JSON for a run.

## Test

```sh
node --experimental-strip-types --test "desktop/**/*.test.mjs"
sdk/node_modules/.bin/tsc -p desktop
tests/baseline-smoke.sh
tests/layouts-smoke.sh
tests/docks-smoke.sh
tests/screenshot-smoke.sh
tests/pam-helper-smoke.sh
tests/logind-smoke.sh
```

The headless suite drives real GTK clients through `tests/headless.sh`; see
`tests/baseline.drive` for the baseline acceptance scenario. The other desktop
suites (`desktop`, `activities`, `activities-two`, `edge-workspace`, `chrome`,
`preferences`, `services`, `displays`, `recovery`, `xwayland`, `lock`,
`design`) cover the personal profile and still apply when features are
re-enabled.

## Vendored modules

`system/` contains copies of modules that upstream keeps under
`examples/lib/system/` and `examples/omarchy/system/`, including their Python
daemons. They are vendored rather than imported so the desktop has no
dependency on the examples tree and can be moved or packaged as one unit.
Upstream copies remain in place for the example worlds.

`system/notifications.ts` deliberately does not import the Omarchy icon type;
notifications accept any icon name string. This keeps the dependency closure
free of the whole `omarchy/ui.tsx` theme stack.

## Migration

`examples/desktop.tsx` is a temporary re-export shim for the compositor that
was running when the app moved. A new login starts `desktop/desktop.tsx`; after
that the shim can be deleted.
