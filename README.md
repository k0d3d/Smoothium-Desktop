# Smoothium

> **Personal fork.** This checkout carries a complete desktop shell in
> [`desktop/`](desktop/README.md), built on the Smoothium compositor and SDK.
> The upstream example worlds are untouched and still build. The fork is
> independent of upstream; see [`NOTICE`](NOTICE) for the attribution and
> [`docs/roadmap.md`](docs/roadmap.md).

A Wayland compositor whose scene is a React program. A TSX "world" declares
windows, text, images, web pages, shaders, cameras and input bindings; the
compositor animates and renders them itself and routes input to them, so
motion stays smooth whatever the director is doing. It grew from the Stage idea
of [Ataxia](../ataxia/docs/STAGE-WORLD.md), built directly in C on wlroots 0.20
with nothing between the Wayland objects and the scene. Everything a node shows
beyond its content, from fills and shadows to whole-screen effects, is a shader
the world defines. It implements `zwlr_layer_shell_v1` for screenshot selectors
and panels, and serves the ScreenCast and GlobalShortcuts desktop portals.

```tsx
import { Background, Window, useWindows } from "smoothium";

export default function World() {
  const windows = useWindows();
  return (
    <>
      <Background fill="#1f2328" grid={{ kind: "dots" }} pan />
      {windows.map((window, index) => (
        <Window key={window.id} window={window.id} x={80 + index * 40} y={80 + index * 40}
                movable resizable />
      ))}
    </>
  );
}
```

## Desktop shell

[`desktop/`](desktop/README.md) is a composable Wayland desktop shell built on
Smoothium: per-monitor **Floating**, **Columns**, and Omarchy-style **Sliding
Tiles** layouts (`Super+Shift+L`), four-layer **Desktop** (`Super+D`) and
**On-Top** (``Super+` ``) stacked dock areas with per-window opacity dials and
monitor hotplug resilience, horizontal workspaces shared across monitors with
1500 ms edge-hold confirmation, a floating glass panel with integrated dock and
native DBusMenu system tray, multi-NIC Quick Settings, notifications/OSD, lock,
capture/OCR, and a composable plugin host.

Built-in plugins (`desktop/plugins/`): **Altscape** (`altscape`, 12-layout
Overview & switcher), **Keystroke** (`keystroke`, `Super+Space` command
palette), **Smoothium Help** (`smoothium-help`, `Super+F1` / `Super+/`
interactive visual guide & Keystroke Dojo), **Clipboard History** (`clipboard`,
`Super+Shift+V` text & image history with auto-paste), **Window Session**
(`window-session`, geometry & dock persistence), **Screenshot** (`screenshot`,
`Super+Shift+R` region capture & OCR), **KDE Connect** (`kdeconnect`, GSConnect
bridge & Remote Input), and optional **Workspace Indicator** (`workspaces`,
disabled by default).

Key shortcuts: `Super` (Overview), `Super+Space` (Keystroke), `Super+F1` /
`Super+/` (Smoothium Help), `Super+Shift+L` (cycle layout on pointer monitor),
`Super+D` (per-monitor Show Desktop), ``Super+` `` (per-monitor On-Top Docks),
`Super+P` / `Super+Shift+P` (dock On-Top / Desktop), `Super+Right-Click`
(Window Action Menu & Window Screenshot), `Super+Shift+R` (region capture/OCR),
`Super+Shift+V` (Clipboard History). See [`desktop/README.md`](desktop/README.md#key-shortcuts)
for the complete table.

```sh
scripts/run-nested                # preview inside a Wayland session
scripts/desktop-session           # the seat's session (GDM entry target)
scripts/desktop-session --check   # validate local pieces without starting
scripts/desktop-config            # edit the imported profile
```

The default state is the tested **baseline**: tiling, snapping and
the personal extras are off. Remove `~/.config/smoothium/baseline`, or unset
`DESKTOP_BASELINE`, to run the personal profile.

## Build

wlroots 0.20 with Xwayland and the GLES2 renderer, plus pixman, xkbcommon,
libinput, Pango/Cairo, gdk-pixbuf, PipeWire and GLib. `scripts/fetch-deps`
unpacks development headers a system lacks under `build/deps` without
installing anything.

```sh
meson setup build/meson          # PKG_CONFIG_PATH must find wlroots-0.20
ninja -C build/meson
(cd sdk && npm ci && npm run build)
(cd examples && npm ci)          # packages the examples' pages bundle: Excalidraw
```

Web nodes need the Chromium helper, built with CMake against CEF:
`scripts/fetch-cef` downloads the pinned distribution, `meson configure
build/meson -Dweb=enabled` builds the helper with the compositor, and
`sudo scripts/install-web-sandbox` lets Chromium sandbox its renderers on
Ubuntu (without it the helper cannot start its sandbox).

## Run

```sh
build/meson/smoothium --script examples/deck.tsx             # nested in a session, or on a tty
build/meson/smoothium --headless --size 1280x720 --script examples/hypr.tsx
scripts/run-session examples/meta.tsx                         # as the desktop, a systemd user unit
```

The compositor starts the director (`node sdk/bin/smoothium.mjs WORLD.tsx`),
which reloads the world whenever its sources change; a crashing or missing
director leaves windows in a fallback cascade rather than hiding them. Options:
`--socket PATH`, `--no-xwayland`, `--no-screen-sharing`, `--run-for SECONDS`,
`--once` (no hot reload), `--dev` (React's development build and DevTools),
`--damage-debug`, `--remote [ADDRESS:]PORT` (stream the session to browsers as
low-latency H.264, hardware-encoded where the GPU can, with their input driving
it; see [Remote access](docs/GUIDE.md#remote-access)). On a seat it owns, the compositor points the desktop portals at
itself (`scripts/setup-desktop-session`), so screen sharing reaches the world's
share picker.

Examples: `hypr` (tiling workspaces), `niri` (niri's scrollable tiling),
`deck` (windows as playing cards), `shelf` (windows as books), `cube`
(workspaces on a turning cube), `meta` (rooms on an infinite canvas, each
tiling as hypr, niri or the deck does), `canvas` (a zoomable canvas with a
minimap, and paper to draw on with
[Excalidraw](https://github.com/excalidraw/excalidraw), MIT), `herdr` ([herdr](https://herdr.dev)'s
sessions, workspaces, tabs and agent panes as tree tabs; each pane shows its
live terminal beside its project in
[CodeMirror](https://codemirror.net) (MIT) in
[Modus Operandi](https://protesilaos.com/emacs/modus-themes)'s colours, with diffs against HEAD, markdown
rendered with [Mermaid](https://mermaid.js.org) (MIT),
[Graphviz](https://github.com/mdaines/viz-js) (MIT) and
[KaTeX](https://katex.org) (MIT) diagrams and math, a Projectile-style finder
over files and ripgrep, windows such as a browser attached to a pane, and a
notification center for agents that need you or finish), `persona` (a
Persona 3 Reload shell after Persona-Quickshell; `scripts/fetch-persona`
fetches its art first).

## Documentation

- [desktop/README.md](desktop/README.md): the desktop shell, built-in plugins,
  key shortcuts, baseline mode, test suites and vendored platform modules.
- [docs/layouts-and-docks.md](docs/layouts-and-docks.md): Floating, Columns and
  Sliding Tiles layouts, 4-layer Stacked Dock Areas, edge-hold confirmation and
  monitor hotplug resilience.
- [docs/plugin-system.md](docs/plugin-system.md): composable slot architecture
  (`panel`, `overview`, `launcher`, `help`, `overlay`, `service`, `actions`,
  `shortcuts`).
- [docs/plugins.md](docs/plugins.md): built-in plugin catalog, CLI, declarative
  widgets and native module API.
- [docs/extension-parity.md](docs/extension-parity.md): GNOME extension
  coverage and Smoothium-native desktop feature matrix.
- [desktop/plugins/smoothium-help/README.md](desktop/plugins/smoothium-help/README.md):
  Smoothium Help interactive visual guide and Keystroke Dojo (`Super+F1` /
  `Super+/`).
- [docs/design-language.md](docs/design-language.md): the shell's visual and
  interaction contract.
- [docs/roadmap.md](docs/roadmap.md): GNOME-to-desktop migration status and
  baseline acceptance criteria.
- [docs/GUIDE.md](docs/GUIDE.md): writing worlds, the SDK, animation, shaders,
  input, web pages, rendering and energy.
- [docs/PROTOCOL.md](docs/PROTOCOL.md): the director protocol.
- [docs/GENUI.md](docs/GENUI.md): generated interfaces, the UI socket programs use, apps, and the assistant;
  [docs/GENUI-DESIGN.md](docs/GENUI-DESIGN.md) goes over their design.
- [docs/SHADERS.md](docs/SHADERS.md): shaders as the only decoration (design under review).
- [docs/MOTION.md](docs/MOTION.md): every motion as two response curves (proposed, not implemented).
- [docs/DESIGN.md](docs/DESIGN.md): threads, modules, style and performance rules.

## Testing

`(cd sdk && npm test)` runs the SDK's tests; `meson test -C build/meson` the
renderer's and media worker's. The desktop adds `node --experimental-strip-types
--test "desktop/**/*.test.mjs"` for its pure policy modules and
`tests/baseline-smoke.sh` for the end-to-end baseline. Whole sessions run
headless: with `--headless`
the compositor offers virtual pointers and keyboards, and
`build/meson/smoothium-drive` plays scripted input through them (see
`tests/drive.c`), so a session can be driven like a desktop. With
`SMOOTHIUM_CHECK=1` every frame is compared with a full redraw, which damage
tracking must reproduce pixel for pixel; mismatches are logged.
`tests/headless.sh examples/hypr.tsx tests/hypr.drive` runs such a session on a
private bus and scratch directories and reports the check.
