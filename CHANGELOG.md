# Changelog

## Unreleased

### Added

- GSConnect/KDE Connect **Remote Input** support: `smoothium-input` implements
  the `ydotool`/`wtype` commands GSConnect uses outside GNOME and forwards
  pointer motion, clicks, drag, scroll, key codes and UTF-8 typing to the
  compositor's trusted `smoothium-drive` virtual input client. Login links
  them into `~/.local/bin`; no `/dev/uinput` or root daemon is needed.

- Desktop Settings is now a native Smoothium sheet in the desktop design
  language: token colours, 20/12/8 radii, grid spacing, Lens and Form states,
  hover/press/focus feedback and a live Plugins tab. `scripts/desktop-config`
  keeps the authoritative schema, validation and a GTK CLI fallback.

- Desktop plugin host and **Desktop Settings → Plugins**. Install local plugins,
  toggle them live, edit typed settings and diagnose problems with `smoothium
  plugin doctor`. The panel and Quick Settings host plugin contributions, and
  the portal registers shortcuts for enabled plugins. Screenshot now loads
  through the host. Baseline mode pauses user plugins.

- Native screenshot plugin: Super+Shift+R opens a region selector with Copy,
  Save and local OCR-to-clipboard actions. Super+Shift+S copies the current
  display. Both use GlobalShortcuts; the Smoothium session skips Enquadre
  autostart while the bundled plugin is enabled.

- A floating panel replaces the desktop top bar and full-height dock. Navigation,
  applications, tray and controls share a centred stack with Lens and Form
  treatments. The new Sound sheet selects PipeWire input and output routes,
  adjusts levels, mutes devices and controls playback streams.
- `wayvnc` may use the virtual pointer and keyboard, so a VNC viewer can drive
  the seat; `tests/wayvnc-smoke.sh` starts it on a headless output and checks
  the listener.
- The compositor implements `zwlr_layer_shell_v1` version 4. Background and
  bottom surfaces draw below the scene, top and overlay above it; a surface is
  arranged on its requested output from anchors, margins and size, takes pointer
  input before the windows, and gets exclusive or on-demand keyboard focus.
  Positive exclusive zones shrink the work area the world sees, and a layer
  surface's popups (menus) are kept on its output. Layer surfaces are hidden and
  inert while the session is locked. This lets screenshot tools place a
  fullscreen selector on the right output above the panel.
- The desktop portal bridge now serves `GlobalShortcuts` beside `ScreenCast`.
  Applications can bind triggers such as `CTRL+SHIFT+F9` through
  `org.freedesktop.portal.GlobalShortcuts`; the compositor matches them in the
  seat's input path and emits `Activated` and `Deactivated`. Text-typing
  triggers without Ctrl, Alt or Super, Num Lock triggers, conflicting triggers
  and triggers bound while the session is locked are refused, and bindings end
  with their session or application. `data/smoothium.portal` and
  `smoothium-portals.conf` route the interface, and
  `scripts/setup-desktop-session` adds the routing to an existing config.
  `BindShortcuts` and `ListShortcuts` take the portal request handle before the
  session handle, as the frontend requires.

### Changed

- The floating panel is slimmer: 48px islands with equal 4px inner margins and
  a 4px gap from the output edge. A separate Window gap leaves 4px between
  maximized windows and the panel by default. The total reserve is 56px, and
  anchored sheets follow the closer rail. Desktop Settings exposes panel size,
  icon size, independent left/right spacing (top/bottom when horizontal) and
  the screen-edge gap; saving reloads the running world in place without a
  logout, applying theme, placement and panel geometry changes immediately.
- The desktop no longer binds `Super+Shift+S`/`R` to Enquadre commands:
  applications use the `GlobalShortcuts` portal for their own triggers. Print
  keeps Smoothium's native capture.
- The running-share stop bar sits below the panel instead of on the clock.

### Fixed

- Reconnecting a monitor no longer leaves the outputs auto-placed at the end of
  the layout row. The saved arrangement is reapplied whenever the connected
  output set changes.
- Windows rescued from a removed output now keep their home monitor and
  home-local box, and return to them when that output reconnects.
- `desktop/tsconfig.json` now includes `desktop/desktop.tsx`; the inherited
  include still named the old `main.tsx`, so the entry was not type-checked.
- Locking no longer leaves notifications suppressed after unlock.
- If the lock cannot start, a suspend request releases its logind delay
  inhibitor instead of waiting forever for a lock that will never arrive.
- The PAM helper reports a missing service as unavailable (exit 2) instead of a
  wrong password (exit 1), and clears the password buffer after `pam_end`.
- A suspend request now waits for the director to acknowledge a fresh lock.
  The cached lock state previously released logind's delay inhibitor early if a
  lock/unlock pair had been missed, allowing the seat to suspend unlocked.
- The logind bridge drains every queued line per wakeup instead of one, so
  coalesced lock/unlock messages can no longer strand `LockedHint` or the
  inhibitor. An unlock racing a pending sleep asks for the lock again.
- A sleep request that arrives while the lock is already on screen is
  acknowledged immediately instead of waiting for an unchanged lock state.
- The Displays panel now offers 125%, 150% and 175% as well as 100% and 200%,
  so fractional scaling can be selected without editing the profile.

### Tests

- `tests/wayvnc-smoke.sh` starts wayvnc against a headless output with screen
  sharing enabled and checks that it listens on 5900.
- `desktop/policy/microphones.test.mjs` parses `wpctl status` sources, default
  order and mute.
- `tests/layer-shell-smoke.sh` runs slurp under a headless session; the layer
  surface takes the pointer and returns the selected rectangle, with no
  layer-shell error and a clean damage check.
- `tests/layer-panel-smoke.sh` runs a layer-shell panel with an 80px top
  exclusive zone and a popup at x=900 on a 1024-wide output; the world's work
  area shrinks from y=0 to y=80 and back, and the popup is configured at x=824.
- `tests/baseline-smoke.sh` no longer stands in an `enquadre` command: the
  desktop's capture keys are gone in favour of the portal.
- 2026-12-14, GMKtec NucBox M7 seat, DP-3 and HDMI-A-1: a local Firefox call
  test shared HDMI-A-1 through the ScreenCast portal and the SharePicker, with a
  PipeWire `Video/Source` and the page receiving the stream; the red stop bar
  ended it. The same page recorded the Ryzen microphone, its monitors and the
  labels after permission. A transient `grim` failure while a media stream was
  active cleared on retry. Fractional scaling at
  125%, 150% and 200% on one output with the other at 100% (the display log
  shows 1.25x, 1.5x and the return to 1x), pointer and window drags across the
  seam, bar/rail/dock geometry, cursor, text and frame pacing. A hotplug while
  windows were running restored the layout and the windows. PAM unlock was
  exercised with repeated wrong passwords then the correct one. Suspend and
  resume were verified with the lock screen before sleep, a keyboard wake, the
  delay inhibitor held and `LockedHint=yes`. PolicyKit's native prompt
  authenticated `pkexec true` (exit 0). `wayvnc` served both outputs to a VNC
  client and accepted a key; the desktop arrives after the first update.
  the notification-after-unlock check, the PolicyKit refusal matrix, live call
  sharing and mixed refresh remain open.
- `tests/baseline-smoke.sh` puts a stand-in `enquadre` on `PATH` and checks that
  Super+Shift+S and Super+Shift+R launch `--screen` and `--capture`.
- On 2026-12-15, saving a new panel size, edge and spacing in the profile
  reloaded the running world (`loaded desktop.tsx (reload 1)`) and redrew the
  panel from a right rail to a top panel without restarting the compositor.
  The live session shortcut fix also required clearing a stale Enquadre tray
  process from the previous session that held `tray.lock`.
- `tests/test-screencast.c` binds a global shortcut with the portal's request
  and session handles, matches a simulated key press, checks `Activated` and
  `Deactivated`, and checks that typing keys, Num Lock triggers, unknown keys
  and a trigger held by another session are refused, that `ListShortcuts`
  returns the binding and that closing the session removes it. On 2026-12-14,
  on a private session bus with the real `xdg-desktop-portal` frontend, a
  headless Smoothium backend and Enquadre's `--portal-shortcuts` client bound
  `Super+Shift+S`/`R`; a simulated `Super+Shift+R` launched Enquadre's region
  capture from the `Activated` signal.
- `tests/pam-helper-smoke.sh` checks usage, missing-service, wrong-password and
  permitting-stack paths without touching a real account.
- `tests/logind-smoke.sh` drives the sleep/lock bridge against a stand-in
  login1 service: sleep waits for the lock, resume reinhibits, release and
  shutdown close the inhibitor.
- `tests/displays-smoke.sh` applies 125%, 150% and 200% through the panel in
  turn and checks the saved scale, the unchanged mode and that the compositor
  applied each configuration.

## v0.1-floating-baseline — 2026-12-14

The first standalone import of the desktop shell, moved out of `examples/`
and frozen at the tested GNOME-like floating baseline.

### Desktop

- Floating workspaces shared across outputs, one trailing empty workspace,
  stable window identities and monitor-local persisted boxes.
- Cross-monitor and cross-workspace drag and drop, including drags from the
  overview to another output's workspace thumbnails, without preferring the
  source output.
- Per-output overview, window previews, search across windows, applications
  and GNOME settings panels.
- Top bar, notification and quick-settings popovers, lock, session controls,
  capture and the Enquadre handoff.
- Glass theme with a profile imported from GNOME; design tokens, primitives,
  motion and the design board under `desktop/ui/` and `desktop/design.tsx`.

### Baseline mode

- New policy gate selected by `~/.config/smoothium/baseline` or
  `DESKTOP_BASELINE=1`.
- Baseline disables tiling, snapping, edge-hold transfer, the dock, Vitals,
  clipboard history, indicators, window buttons, custom switchboard ranking
  and Stay Awake.
- Baseline keeps Activities, Alt+Tab/Super+Tab, search, previews, workspace
  navigation, notifications, session controls, capture and the glass theme.
- The personal profile remains in `~/.config/smoothium/desktop.json`;
  removing the marker restores it on the next reload.

### Layout and tooling

- The application moved from `examples/desktop*` to `desktop/`; the vendor
  closure for its platform modules lives in `desktop/system/`.
- The entry keeps the basename `desktop.tsx`, so persistent state remains
  `$XDG_STATE_HOME/smoothium/desktop.json` with no migration.
- `scripts/desktop-session` launches the seat, `scripts/run-nested` previews
  inside a Wayland session, `scripts/desktop-config` edits the profile, and
  the measurement scripts now resolve the repository from their own path.
- The captured GNOME snapshot moved to
  `$XDG_DATA_HOME/smoothium/baseline/` (default
  `~/.local/share/smoothium/baseline/`), outside version control.

### Tests

- 52 unit tests over the pure policy modules and the token contract.
- Headless smoke suites: baseline, desktop, activities, activities-two,
  edge-workspace, design, chrome, preferences, services, displays, recovery,
  xwayland, layer-shell, wayvnc and lock.
- `tsc -p desktop` is clean.

### Known limits

- Real monitor hotplug, mixed refresh and fractional scaling, physical
  gestures, PolicyKit authorization and live PipeWire sharing still need the
  physical seat. They are tracked as checkboxes in
  [the physical-seat backlog](docs/roadmap.md#physical-seat-backlog).
- GNOME Control Center crashes in the headless test bus in this environment;
  the activities suite launches a terminal to exercise search-to-launch, and
  the settings-panel command is covered by unit tests.
- The baseline still uses client-side title bars; shell-side window chrome is
  a later design decision.
