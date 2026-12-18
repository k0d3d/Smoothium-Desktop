# Smoothium plugins · API 1

Open **Desktop Settings → Plugins** from the gear in Quick controls. Pick
**Install from folder**, enter the directory containing `plugin.json` and press Enter. Review its permissions, then turn it
on. Switches apply immediately. For a text field, press Enter. The sheet shows
bound shortcuts and diagnostics; Refresh reads changes made by the CLI. The
CLI update action copies the local folder again.

## Composition model

The desktop is assembled from components, not special cases. Built-in
surfaces are default components and plugins mount into declared slots through
`PluginHost`; a contribution is chosen by slot, not by checking a plugin ID in
`desktop.tsx`. The implemented slots are `panel` (face + sheet),
`quick-settings`, `actions`, `shortcuts`, `overlay` (ordered by `overlayLayer`),
`overview`, `launcher`, `help` and `service`. For example, Super only sets the desktop's `view` state; the
host mounts the last enabled `overview` provider for windows mode (Altscape), the last enabled
`launcher` provider for apps mode (`Super+Space`, Keystroke), and the last enabled
`help` provider for the interactive desktop guide (`Super+F1` / `Super+/`, Smoothium Help), falling back to the built-in
components when disabled. The same
rule applies to KDE Connect as a `panel` component and to the tray as a host
service consumed by the panel. See
[Components and composition](plugin-system.md) for the full rules and how to
add a slot.

The floating baseline profile leaves Screenshot available and pauses all user
plugins, including ones enabled before switching profiles. For recovery, set
`DESKTOP_BASELINE=1` before starting the desktop or create the
`~/.config/smoothium/baseline` marker before login. Disable a broken plugin
before returning to the personal profile.

## CLI

The executable is `sdk/bin/smoothium.mjs`. After building the SDK, link it
to `~/.local/bin/smoothium` or use its checkout path directly.

```sh
smoothium plugin list
smoothium plugin doctor
smoothium plugin install memory-meter
smoothium plugin enable memory-meter
smoothium plugin set memory-meter label "RAM in use"
smoothium plugin update memory-meter
smoothium plugin disable memory-meter
smoothium plugin set screenshot language eng
smoothium plugin panel altscape hide
smoothium plugin panel altscape show
```

`install` accepts a local directory or an example ID from `examples/plugins`.
Nothing is fetched. `list --json` includes settings, grants requested by the
manifest, active state and diagnostic reasons. `doctor` reports invalid
manifests, unsupported APIs, permission changes and errors from the running
host. The runtime report lives in `$XDG_RUNTIME_DIR/smoothium-plugins.json`.

The registry reads built-ins from `desktop/plugins` and user plugins from
`$XDG_DATA_HOME/smoothium/plugins` (default `~/.local/share/smoothium/plugins`).
The ordered enabled IDs, approved permissions, settings and update sources
are stored in `$XDG_CONFIG_HOME/smoothium/plugins.json` (default
`~/.config/smoothium/plugins.json`). An atomic replacement reloads the
registry. Install, update or toggle to pick up a new version of an entry.
The desktop stays mounted and keeps unchanged plugins running.

## Declarative widgets

See [memory-meter](../examples/plugins/memory-meter). An entry ending in
`.json` is data only. The host renders a single panel cell, a standard sheet
and an optional Quick Settings row using the current Lens or Form theme.

`plugin.json`:

```json
{
  "id": "project-note",
  "name": "Project note",
  "version": "1.0.0",
  "api": 1,
  "entry": "widget.json",
  "contributes": ["panel", "quick-settings", "actions", "shortcuts"],
  "permissions": ["clipboard.write", "input.shortcuts"],
  "settings": {"note": {"type": "string", "label": "Note", "default": "Review today"}},
  "shortcuts": {"copy": ["Copy project note", "LOGO+SHIFT+n"]}
}
```

`widget.json`:

```json
{
  "face": "N",
  "sheet": "{note}",
  "actions": {"copy": {"type": "copy", "text": "{note}"}}
}
```

Use a lowercase ID beginning with a letter and containing letters, digits,
hyphens or dots. Place the entry alongside the manifest. Settings are
`string` (up to 256 characters), `boolean` or `integer` (`min` and `max`
default to 0 and 100). Each field requires a matching `default`. Optional
`requires` lists feature names from `sdk/src/protocol.ts`. All must be
available for the host to mount the plugin.

| Permission | Grants a declarative widget |
| --- | --- |
| `clipboard.write` | `copy` action with the expanded `text` |
| `notifications` | `notify` action with the expanded `text` |
| `system.metrics` | `{memory}` as a percentage of system memory in use |
| `input.shortcuts` | Named actions through the GlobalShortcuts portal |

`open` opens the plugin sheet. The shell supplies the presentation, handles
overflow via More, and releases shortcut sessions on disable and lock.
Grant new permissions after an update by enabling the plugin again.

## Trusted native modules

Native TypeScript/JSX or JavaScript entries run **with the director's full
user access**. They are not sandboxed. User modules must declare `native`
and require explicit trust in Desktop Settings or `smoothium plugin enable
ID --trust-native`. Trust is tied to the installed directory's content digest.
Re-enable changed code after review. Built-ins are trusted as part of the
checkout. User directories cannot replace built-in IDs.

Export a default object matching `DesktopPlugin` in
[`desktop/shell/Plugins.tsx`](../desktop/shell/Plugins.tsx). The host bundles
each entry independently with the SDK's React and Smoothium instances. A
`panel` contribution exports `face.render`; `sheet.render` and `sheet.height`
customize its content. Components receive `size`, `settings`, `invoke`,
`form`, `tokens`, `Action` and `notify`. `actions` maps names to functions
receiving settings. An `overlay` exports `render` and can subscribe to
portal actions, as in [Screenshot](../desktop/plugins/screenshot/index.tsx).
Return effect cleanups for any resources the plugin owns.

Scene order is depth: plugins never set a numeric z-index. Overlays render
above the shell in declared layer order. `overlayLayer` is `"modal"` by
default; `"capture"` is reserved for built-in capture plugins, so the
screenshot selector always sits above open sheets, Switchboard, Altscape
switchers and Altscape/built-in Overviews (blocked only by the lock screen,
polkit prompts and ScreenCast picker). An overlay is not handed shell popup
state or a dismiss callback: it cannot close the surface underneath. Each
overlay owns its keyboard grab while open, so Escape cancels only the topmost
overlay and leaves the surface below intact.

Native overlays also receive `reduceMotion`, `setSetting(key, value)` (validated
by the registry) and `workspaces`. The latter exposes stable workspace IDs in
`order`, `active`, the back-to-front window `stack`, `visit(workspaceId)` and
`activate(windowId)`. Call `windows()` while visible for `clients` with workspace
IDs and normalized frames, and the aspect ratio of the complete monitor map.
`nativeShortcuts: true` dispatches the manifest chords through SDK `Shortcut`
instead of the portal for native modules that need synchronous key handling.

An `overview` contribution exports `overview.render`, a composable replacement
for the windows-mode Desktop Overview. The host selects the last enabled
provider and keeps the built-in Overview as the fallback for the apps view and
when no provider is mounted. The component receives the resolved `outputs`,
`workspaces` session, `output`, `keyboard`, `view`, `close()`, `toggle()`,
`settings`, tokens, `Action`, `notify` and the same `setSetting` helper as an
overlay. It owns its selection while mounted and can switch workspaces through
`workspaces.visit()` or focus a window with `workspaces.activate()`. The
built-in Overview and capture overlay remain independent composables.

A `launcher` contribution exports `launcher.render` (receiving `LauncherProps`,
including `shell` callbacks) to replace the apps-mode launcher (`Super+Space` /
`Super+A`). A `help` contribution exports `help.render` (receiving `HelpProps`:
`output`, `close`, `initialSection`, `plugins`, plus shared session/tokens) to
replace the built-in Help fallback (`Super+F1` / `Super+/`). A `service`
contribution exports `service.render` (receiving `ServiceProps`) to run a
headless background observer/restorer inside `PluginHost` with no scene footprint.

The host removes a plugin on import, render or dispatched action errors.
Correct the source and update it, or disable and re-enable to retry.
React error boundaries cannot isolate a blocking native loop or a process exit.

## Built-in plugins

Every built-in plugin lives under `desktop/plugins/<id>` with its own `README.md`
and `plugin.json`. Any plugin that contributes `panel` can also hide its panel
icon in **Desktop Settings → Plugins → Show icon in panel** (or via
`smoothium plugin panel <id> hide`) without disabling its shortcuts, overview or
background service.

| Plugin | ID | Default | Contributes | Docs |
| --- | --- | --- | --- | --- |
| **Screenshot** | `screenshot` | Enabled | `overlay` (`capture`), `actions`, `shortcuts` | [README](../desktop/plugins/screenshot/README.md) |
| **Altscape** | `altscape` | Enabled | `panel`, `overview`, `overlay` (`modal`), `actions`, `shortcuts` | [README](../desktop/plugins/altscape/README.md) |
| **KDE Connect** | `kdeconnect` | Enabled | `panel` | [README](../desktop/plugins/kdeconnect/README.md) |
| **Window Session** | `window-session` | Enabled | `panel`, `service`, `actions` | [README](../desktop/plugins/window-session/README.md) |
| **Clipboard History** | `clipboard` | Enabled | `panel`, `service`, `overlay` (`modal`), `actions`, `shortcuts` | [README](../desktop/plugins/clipboard/README.md) |
| **Keystroke** | `keystroke` | Enabled | `launcher` | [README](../desktop/plugins/keystroke/README.md) |
| **Smoothium Help** | `smoothium-help` | Enabled | `panel`, `help` | [README](../desktop/plugins/smoothium-help/README.md) |
| **Workspace Indicator** | `workspaces` | Disabled | `panel` | [README](../desktop/plugins/workspaces/README.md) |

## Screenshot

The built-in **Screenshot** plugin ([README](../desktop/plugins/screenshot/README.md))
provides interactive region capture, full-output copy and Tesseract OCR. It runs
in the reserved `capture` overlay layer, so it opens directly on top of panel
sheets, Quick Settings, Switchboard, Altscape switchers and Altscape/built-in
Overviews—freezing the live presented scene across all outputs before drawing
its selection HUD. Cancelling with `Escape` closes only the capture overlay and
leaves the overview or sheet underneath intact.

- **Shortcuts:** `Super+Shift+R` (drag region to **Copy**, **Save** or **OCR**),
  `Super+Shift+S` (copy active monitor), plus the shell's `Print` key (save full
  monitor to `~/Pictures/Screenshots/` and copy).
- **In-selection keys:** `Enter`/`C` copies PNG to clipboard (transient toast,
  excluded from Notifications history), `S` saves PNG to
  `$XDG_PICTURES_DIR/Screenshots/` (recorded in Notifications), `O` runs
  Tesseract OCR and copies the text, `Escape` cancels.
- **Setting:** `language` (default `"eng"`, overridden by `SMOOTHIUM_OCR_LANG`).
  Set `SMOOTHIUM_SCREENSHOT=0` in the environment to disable it.

## Altscape

Altscape ([README](../desktop/plugins/altscape/README.md)) is a built-in native
plugin: a filterable window switcher with live previews, ported from
[omarchy-altscape](https://github.com/qempexe/omarchy-altscape) as an SDK world
component, not by hosting Quickshell or emulating Hyprland plugins. It is enabled
by default and stays available in baseline mode; disable it in **Desktop
Settings → Plugins** if you prefer the built-in switcher alone, or turn off
**Show icon in panel** to keep `Super` Overview and `Super+Alt+Tab` without a
panel button.

**Open it with Super+Alt+Tab.** Hold Super+Alt and tap Tab to advance,
Shift+Tab to reverse. Release Alt to switch when *Switch on release* is on.
Plain Alt+Tab still opens Switchboard.

**Super opens the Desktop Overview in the selected Altscape layout.** The
Altscape plugin contributes the windows Overview composable; with it enabled,
pressing Super shows the live window layout chosen in the plugin (Overview,
Fan, Grid, Columns and the rest) instead of the built-in grid. The plugin
Overview pins to the monitor where it was opened (moving the mouse across
monitors never pulls it away); other outputs keep showing the desktop.
Workspace scope (`scope`), monitor scope (`monitor`) and mouse wheel behavior
(`scroll-mode`: `edge-switch` or `ctrl-windows`) are configured in **Desktop
Settings → Plugins → Altscape**. Docked windows display amber **On-Top** or
sage **Desktop** layer badges on cards and list rows. From there the workspace
strip, search capsule, cards and concentric control dock work as an overview:
click a window to focus it, click empty space to enter the active workspace,
click a workspace to switch, use `[` / `]` or click the layout pill to change
the overview layout (saved to Altscape), or Escape/Super to return to the
desktop. **Apps**, `Super+Space`, or `Super+A` opens the composable app launcher
(**Keystroke** by default, or the built-in app grid). Disable Altscape to
restore the built-in windows Overview as fallback.

The panel face (two-panel glyph, between the apps and the tray) opens a
gallery. Choose a layout to save it and open the live switcher, or use
**Open window switcher** for the saved layout. **Motion & settings** controls
opening, closing, selection, duration, workspace scope, monitor scope, blur,
release and titles. The desktop's reduced-motion setting overrides animations.
Window cards support dragging onto workspace strip pills or between workspace
previews in `overview` to move windows across workspaces, and hovering a card
shows a close badge (`×`). Screenshot capture (`Super+Shift+R`, `Super+Shift+S`,
`Print`) works directly on top of Altscape Overviews.

**Overview** (default) maps windows onto miniature desktops using their real
floating, tiled, maximized or fullscreen frames. **Columns** groups by workspace.
The numbered strip remains visible in every layout: click once to filter,
again to visit. The `+` enters Smoothium's trailing empty workspace.

| Key | Does |
| --- | --- |
| Arrows / Tab / Shift+Tab | Move between windows |
| Home / End | First / last window |
| Type / Backspace | Filter by window title or application |
| Enter / click | Switch to the selected window |
| Delete / middle click | Close a window |
| `[` / `]` | Cycle Grid, Strip, Carousel, Ring, List, Overview, Stack, Dock, Compact, Spread, Columns and Fan |
| F2 / workspaces button | Cycle workspace scope; the switcher and Overview headers show the active scope |
| F3 / monitors button | Toggle all monitors and this monitor |
| Mouse wheel in Overview | Configurable via `scroll-mode`: `edge-switch` (cycle windows to edge then switch workspace on sequence layouts; `Ctrl+Scroll` flips) or `ctrl-windows` (scroll switches workspaces, `Ctrl+Scroll` cycles windows) |
| Super + mouse wheel | Switch workspaces from any surface |
| 1–9 with no query | Visit a numbered workspace |
| Escape | Clear the filter, then cancel |

Windows follow the desktop stack, frontmost first. Workspace scope supports
all workspaces, the current workspace and other workspaces (`other` excludes
the entire active workspace). Monitor scope supports all monitors or only the
monitor where the switcher/overview opened. Both filters combine and persist
to the plugin settings, and the Super Overview respects both. Live `Mirror`
previews require no saved screen capture. Set `preview` (120–520 px) and `gap`
(0–48 px) in plugin settings.
`motion` accepts lift, grow, bounce, glow, spotlight, outline or none.
`opening` and `closing` accept zoom, fade, slide, rise, drop, unfold or none.
`speed` is in milliseconds (40–600). The panel's layout gallery animates all
twelve previews with the selected motion and speed. Compact shows the selected
title underneath its shared panel; List shows titles alongside previews and
expands the selected window on the right.

The geometry and ordering are pure functions in
[`desktop/policy/altscape.ts`](../desktop/policy/altscape.ts), covered by
`desktop/policy/altscape.test.mjs`. The plugin directory is
[`desktop/plugins/altscape`](../desktop/plugins/altscape) with the manifest,
the overlay and no QML or external service.

## KDE Connect (GSConnect backend)

The built-in **KDE Connect** plugin ([README](../desktop/plugins/kdeconnect/README.md))
adds a phone face to the panel and a native
device sheet for KDE Connect devices. It avoids bundling a second KDE Connect
implementation: it reuses the installed **GSConnect** extension's existing
session service (`org.gnome.Shell.Extensions.GSConnect`) over D-Bus, so paired
devices, certificates and preferences stay in one backend. The helper
`desktop/system/helpers/gsconnect.py` activates or starts GSConnect when needed,
lists devices from its ObjectManager, reads the battery GAction state, and
invokes device actions (`pair`, `ring`, `ping`, and `shareText`/clipboard) plus
opens the installed GSConnect preferences window for pairing, SMS and plugin
configuration.

Device rows show connection state and battery level; paired connected devices
offer primary buttons for **Remote Input** (opens GSConnect's remote
keyboard/touchpad dialog), **Clipboard** (pushes the current Wayland text
clipboard to the phone), and **File / URL** (with portal file picker), plus
compact **Ring** and **Ping** icon buttons. When
GSConnect is missing the sheet explains the dependency and keeps a preferences
link; it never pretends a device is connected. The plugin is enabled by
default with the other built-ins and stays available in baseline mode. It
declares only the `panel` contribution and `native` permission.

KDE Connect's phone-side **Remote Input** uses GSConnect's mousepad plugin.
Outside GNOME Shell, GSConnect injects through the `ydotool` and `wtype`
commands. `scripts/desktop-env` and `scripts/setup-desktop-session` link those
names in `~/.local/bin` to the built `smoothium-input` helper. It parses the
subset GSConnect uses and forwards relative motion, buttons, drag hold/release,
scroll, key codes and UTF-8 text to the compositor's trusted `smoothium-drive`
virtual input client. This needs no `/dev/uinput`, root daemon or extra
permissions, and the login-service activation environment carries
`~/.local/bin` on `PATH` so D-Bus-activated GSConnect finds the links. Only
enable GSConnect's **Share control** for trusted paired phones, and turn the
Remote Input plugin off to revoke access.

The plugin consists of [`desktop/plugins/kdeconnect`](../desktop/plugins/kdeconnect)
(`plugin.json`, `index.tsx`) and the GSConnect bridge helper. It has no
Quickshell, KDE Plasma or Hyprland dependency.

## Window Session

The built-in **Window Session** plugin (`window-session`,
[README](../desktop/plugins/window-session/README.md)) remembers per-app window
geometry (size, position, monitor, tiled/pinned side, maximized and fullscreen
states, plus Desktop/On-Top dock `zoneId`, `layer` and `opacity`) and snapshots
the open session to `$XDG_DATA_HOME/smoothium/window-session.json` so apps can
be restored and optionally relaunched on login. It coordinates with Columns and
Sliding Tiles so tiled layouts never overwrite remembered floating boxes, and
guards rescued windows during monitor power-off/hotplug events so temporary
relocation never clobbers home-monitor geometry.

It contributes `service` (headless background observer/restorer), `panel` (face
and scrollable session sheet) and `actions` (`save`, `relaunch`). When a new
top-level window opens, it applies the matching queued session slot or the
remembered geometry through `workspaces.restore()`. Enabling **Relaunch apps on
login** (in the panel sheet or **Desktop Settings → Plugins → Window Session**)
re-launches included saved `.desktop` applications once per fresh standalone
login session (tracked by compositor instance ID in `$XDG_RUNTIME_DIR` so hot
reloads never re-launch apps), skips apps that are already running, and lets you
mark individual apps as **Login** or **Skip** right from the sheet. The panel
icon can be hidden in **Desktop Settings → Plugins** while the background
service keeps running.

| Setting | Default | Does |
| --- | --- | --- |
| `remember-geometry` | `true` | Restore remembered size, position, tiled/pinned side, maximized and fullscreen states |
| `remember-monitor` | `true` | Restore remembered monitor (and home monitor on reconnect) |
| `remember-workspace` | `false` | Restore remembered workspace when manually opening an app |
| `relaunch-on-login` | `false` | Automatically relaunch included saved apps on fresh standalone login |
| `auto-save-session` | `true` | Continuously snapshot open windows (protected against empty logout cascades) |
| `relaunch-delay` | `2` (0–30 s) | Delay after login before launching saved apps |

Pure matching, snapshot and relaunch logic lives in
[`desktop/policy/windowSession.ts`](../desktop/policy/windowSession.ts), covered
by `desktop/policy/windowSession.test.mjs`.

## Clipboard History

The built-in **Clipboard History** plugin (`clipboard`,
[README](../desktop/plugins/clipboard/README.md)) provides searchable text and
image clipboard history with live thumbnail previews and `Super+Shift+V` quick
access. It contributes `service` (tracks text from Smoothium's clipboard stream
and watches Wayland clipboard selections via `wl-paste --watch` to capture
copied PNG, JPEG and WebP images), `overlay` (`Super+Shift+V` with **All / Text
/ Images** tabs, live search, keyboard navigation, and `Delete` removal),
`panel` (face + compact recent-items sheet), `actions` and `shortcuts`.

Images are cached under `$XDG_DATA_HOME/smoothium/clipboard/` with SHA-256
deduplication and automatic cleanup on eviction or clear. Clicking or pressing
`Enter` copies and auto-pastes into the last focused window via `ydotool`
(`Ctrl+V`, or `Ctrl+Shift+V` in terminals; `Shift+Enter` copies without
pasting). Settings: `max-items` (`10`–`200`, default `40`), `capture-images`
(default `true`), `max-image-mb` (`1`–`50`, default `10`), and `auto-paste`
(default `true`). Pure deduplication, PNG header parsing and filtering live in
[`desktop/policy/clipboardHistory.ts`](../desktop/policy/clipboardHistory.ts),
covered by `desktop/policy/clipboardHistory.test.mjs`.

## Workspace Indicator

The built-in **Workspace Indicator** plugin (`workspaces`,
[README](../desktop/plugins/workspaces/README.md)) is **disabled by default** so
the panel stays minimal unless you want an explicit workspace indicator. Enable
it in **Desktop Settings → Plugins → Workspace Indicator** or with
`smoothium plugin enable workspaces`.

- **Panel face:** Shows compact workspace dots (with an accent active pill) or a
  monospace `index/count` ratio; scrolling the mouse wheel over it steps between
  workspaces.
- **Popover sheet:** Lists all workspaces with live window counts and clicks to
  switch directly.
- **Setting:** `style` (`"dots"` default, or `"number"`).

## Keystroke (Command Palette & App Launcher)

The built-in **Keystroke** plugin (`keystroke`,
[README](../desktop/plugins/keystroke/README.md)) contributes the composable
`launcher` slot (`Super+Space`, `Super+A`, or Dock Show Apps), replacing the
built-in app grid with a Raycast / Vicinae-inspired command palette. Disabling
Keystroke falls back cleanly to the built-in app grid.

- **Root search:** Fuzzy search with acronym matching, verb stripping, frecency
  ranking, running windows, installed apps, system/media/workspace/layout/dock
  commands (including `openHelp` for Smoothium Help), and web quicklinks
  (`gh `, `yt `, `g `, `ddg `, `wiki `, `npm `, `mdn `, `r `, `? `).
- **Inline tools:** Safe math calculator (`15% of 240`, `2^10`, `sqrt(144)`),
  unit/base converter (`100 km to mi`, `72 f to c`, `255 to hex`), and live
  color swatch inspector (`#E5A50A`, `rgb(...)`, `hsl(...)`).
- **Built-in modes:** `:emoji`, `f files` / `~/path`, `cb clipboard`,
  `sn snippets`, `> shell`, and `learn`/`guide`.
- **Ergonomics:** `Ctrl+K` Context Action Panel, `Ctrl+Enter` direct paste via
  `ydotool` (`Ctrl+V` / `Ctrl+Shift+V`), and confirmation guards on destructive
  power commands.
- **Policy & tests:** [`desktop/policy/keystroke.ts`](../desktop/policy/keystroke.ts)
  and `desktop/policy/keystroke.test.mjs`.

## Smoothium Help

The built-in **Smoothium Help** plugin (`smoothium-help`,
[README](../desktop/plugins/smoothium-help/README.md)) contributes the
composable `help` slot and a `panel` face, providing an interactive visual
guide, shortcut reference, layout & dock explainer, plugin catalog, and
**Keystroke Dojo** practice mode.

- **Entry points:** `Super+F1` or `Super+/`, the panel help face, Quick
  Settings, or Keystroke's `openHelp` command.
- **Composability:** Mounted through `PluginHost` as the last enabled `help`
  provider (`help.render` receiving `HelpProps`). Disabling `smoothium-help`
  falls back cleanly to the built-in Help sheet with no shell edits, and the
  panel icon can be hidden independently in **Desktop Settings → Plugins**.
