# GNOME to Smoothium: desktop implementation roadmap

**Goal:** Make the floating, GNOME-like desktop reliable before bringing back personal extensions. Preserve the original profile as a separate option.

**Current priority — baseline stabilization (14 December 2026).** This supersedes the extension priorities below. `~/.config/smoothium/baseline` selects the floating policy at shell startup. Keep the approved glass theme, synchronized dynamic workspaces, per-display Activities previews, app switching, notifications, capture and session controls. Leave automatic and manual tiling, edge holds, dock, Vitals, added panel buttons, clipboard UI, indicators, Stay Awake and usage ranking disabled.

### Acceptance before restoring extras

1. **Window ownership:** verify GTK title-bar and Super drags in both directions, including maximized windows and dialogs. Keep positions local to the owning monitor; convert through layout coordinates only during transfer. No stale previews on release, workspace changes, cancellation or unplug.
2. **Activities:** each monitor shows its own windows. Test local and remote thumbnail drops, monitor-only drops, keyboard navigation, focus, empty workspace pruning and repeated back-and-forth moves.
3. **Capture:** Super+Shift+S runs `enquadre --screen` (the monitor under the
   pointer to the clipboard at once); Super+Shift+R runs `enquadre --capture`
   (its frozen selector, then the editor). Print keeps Smoothium's native
   capture. Enquadre's selector is a layer-shell overlay now, so it lands on
   the requested output above the panel. Verify both on the two physical
   displays. The session exports ScreenCast, not a general Screenshot portal;
   Enquadre captures through wlr-screencopy.
4. **Motion and theme:** check interrupted transitions, reduced motion, text clarity, preview sizing and glass contrast with light and dark content. Measure frame pacing on both monitors.
5. **Exit:** repeat the above in daily use. Restore optional features individually only after owner confirmation.

`sh tests/baseline-smoke.sh` in the Smoothium checkout exercises a real GTK header bar, Super drag, a reverse Activities transfer and a remote workspace drop on two virtual outputs. A stand-in `enquadre` records the commands the two capture shortcuts run. Physical validation is still required.

## Physical-seat backlog

The headless suites cannot cover these. Each item needs the real seat; close it
by recording the result here and in the changelog, not by a successful look.
Test in baseline mode first, then repeat where the personal profile changes the
behavior.

Priority from the 14 December review: fix the hotplug regression, then PAM,
suspend/resume/lid and XWayland; PolicyKit and PipeWire sharing follow. Gestures
and the remaining accessibility work are deferred.

**Seat progress (2026-12-14):** fractional scaling at 125%, 150% and 200% with
the other output at 100% was verified, including pointer movement across the
seam, cross-output window drags, bar/rail/dock geometry, cursor size, text and
frame pacing. A hotplug while windows were running restored the layout and the
windows. PAM unlock was verified with repeated wrong passwords and then the
correct one. Still open: `LockedHint=yes` captured with the session left
locked, mixed refresh (both outputs are 60 Hz), the rest of the hotplug matrix,
suspend/resume, XWayland and a real GlobalShortcuts client.

### P0 — monitor hotplug regression

Observed on the seat: after DP-3 was unplugged and replugged, the outputs were
auto-placed at the end of the row instead of their saved positions, and windows
from the removed output stayed on HDMI with their local boxes reinterpreted.
The fix keeps `home` separate from the rescue monitor in
`desktop/policy/workspaces.ts`, and reapplies the saved layout when the output
set changes in `desktop/desktop.tsx`. It is unit-tested but not yet accepted.

- [ ] **Monitor hotplug.** Unplug and replug each display; switch between
  mirror and extend; make another output primary; remove the output that owns
  the focused or a maximized window. Expect windows rescued to a remaining
  output, their home monitor and local box restored on reconnect, the saved
  arrangement restored on reconnect, no stale overview card or drag preview,
  and workspace/pointer state following the new layout. A replug while windows
  were running was verified on 2026-12-14; mirror/extend, primary changes and a
  removed output owning the focused or maximized window remain to check.
  Headless stand-ins: `tests/displays.drive`, `tests/desktop.drive`; the real
  connector event and physical layout are the gap.
- [ ] **Fractional scaling and mixed refresh.** Exercise 1.25, 1.5 and 2.0
  scale on one output while the other stays at 1.0 and at a different refresh
  (60/120/144 Hz). Check pointer mapping, drag and drop across differently
  scaled outputs, window restore boxes, bar/rail/dock geometry, cursor size,
  text crispness and frame pacing. The Displays panel offers 100, 125, 150,
  175 and 200%, and `tests/displays-smoke.sh` applies 125, 150 and 200% in turn
  on one virtual output, checking the saved scale and a clean damage check. The
  seat verified 125%, 150% and 200% with the other output at 100%, cross-output
  pointer and drags, chrome geometry, cursor, text and pacing; mixed refresh
  remains the gap because both outputs are 60 Hz.

### P1 — next

- [ ] **PAM unlock.** Lock the real session and unlock with PAM
  (`desktop/shell/Session.tsx` and `desktop/system/helpers/pamcheck.py`). Cover
  a wrong password, cancel, timeout, repeated failures and the transition back
  to the previous session. Confirm no credential is logged, and that
  notifications are delivered again after unlock. The helper's usage,
  missing-service, rejection and permitting-stack success paths run in
  `tests/pam-helper-smoke.sh`; the real account password still needs the seat.
  Repeated wrong passwords then the correct one were verified on 2026-12-14,
  and the `LockedHint` watcher captured `yes` while the session was left
  locked. Send a notification after unlocking to confirm notifications return.
- [ ] **Suspend and resume.** Quick Settings suspend and a keyboard wake were
  owner-verified on 2026-12-14: the lock screen was up before sleep, the kernel
  logged suspend entry/exit, the logind delay inhibitor was held, and windows,
  outputs, pointer and focus were in place after resume; the `LockedHint`
  watcher captured `yes`. `systemctl suspend` follows the same logind path. This
  seat is a GMKtec NucBox M7 desktop with no lid switch and no battery, so the
  lid half cannot be exercised; logind is configured with
  `HandleLidSwitchDocked=ignore`. `tests/logind-smoke.sh` covers the bridge
  ordering, including when the director fails to lock.
- [ ] **XWayland on the physical seat.** Start an X11 client, check focus,
  scaling, drag and drop, clipboard, screen capture and output hotplug. The
  headless `tests/xwayland-smoke.sh` covers startup and a client window only.
- [ ] **Global shortcuts.** Bind a trigger through
  `org.freedesktop.portal.GlobalShortcuts` and check it fires from a focused
  client, repeats once, emits `Deactivated`, does not fire while the session is
  locked, and disappears when the application exits. `tests/test-screencast.c`
  covers the backend against a stand-in frontend. The real portal frontend and
  Enquadre's `--portal-shortcuts` client now bind and launch both capture keys
  against a headless Smoothium backend on a private bus; check the same on the
  physical seat after logging into the updated compositor. Enquadre's capture
  keys are portal bindings, not desktop command bindings.
- [ ] **Layer surfaces.** Run Enquadre, slurp and Flameshot on the seat: the
  selector should cover the requested output, sit above the panel, take pointer
  and keyboard input, and disappear while locked. `tests/layer-shell-smoke.sh`
  covers slurp on a headless output. Exclusive zones now shrink the world's work
  area and layer popups are kept on their output, both covered by
  `tests/layer-panel-smoke.sh`; a real panel and menu on the seat remain.

### P2 — necessary, after P1

- [x] **PolicyKit (owner-verified).** `pkexec true` showed the native prompt
  and authenticated successfully (exit 0) on 2026-12-14. A wrong password,
  cancel, timeout, two concurrent requests and the lock-screen interaction
  remain to check, along with confirming no credential is logged or left in the
  scene tree.
- [x] **Live PipeWire sharing (owner-verified).** Firefox shared HDMI-A-1
  through the ScreenCast portal and the SharePicker on 2026-12-14; PipeWire
  listed a `Video/Source`, the page received the stream, and the stop bar ended
  it. A restore token after a client restart, stopping from the client side and
  a second simultaneous share remain. `grim` failed once while the stream was
  active and worked on retry.
- [x] **Microphone selection (owner-verified).** Quick Settings listed the
  Ryzen source and muted/unmuted it; the call page then listed the microphone,
  its monitors and labels after permission and recorded from it. Bluetooth
  arrival/removal and reconnect persistence remain.
- [ ] **Microphone selection.** Quick Settings lists `wpctl` sources, makes the
  chosen one the default source and can mute it. Verify a call app follows the
  change, that a Bluetooth headset appears and disappears with the source
  list, and that the selection survives a reconnect.
- [x] **VNC (owner-verified server).** `wayvnc` served DP-3 and HDMI-A-1 at
  1920×1080 to `vncdotool`, sent the desktop after the first update, and
  accepted a key through the virtual input allowlist. A real remote viewer and
  input from another machine remain, and a native RDP server is not part of the
  compositor: decide whether to add gnome-remote-desktop and the RemoteDesktop
  portal. An RDP or VNC client connecting out is ordinary application testing.

### Deferred

- [ ] **Physical gestures.** Three-finger swipe up/down for the overview,
  horizontal swipes between workspaces, interruption mid-swipe, cancellation
  and a gesture that starts over a client. The current seat is mouse-only, so
  this cannot be judged yet. Re-decide the edge-hold workspace transfer at the
  same time: it works headlessly but has been unreliable on the live seat —
  either fix it or retire it in favor of thumbnail drops.
- [ ] **Input methods and accessibility.** Input method switching, Orca,
  keyboard navigation and focus rings. Revisit after P2.

Done items keep their evidence (date, outputs, result) and move to the
changelog's verification notes.

## 1. Captured GNOME profile (reference)

The original GNOME environment included the following extensions and personal preferences.

| Feature | Current configuration |
|---|---|
| Desktop | GNOME Shell 50.1 on Wayland |
| Workspaces | Dynamic, horizontal, synchronized across monitors |
| Focus | Click to focus; auto-raise disabled |
| Tiling | Tiling Shell with auto-tiling enabled; Mutter edge tiling disabled |
| Selected layout | Layout 3: 33% / 67%; outer gaps 16px |
| Application switching | Alt+Tab and Super+Tab across workspaces |
| Custom switcher | Switchboard: hold Super, tap W, release Super to commit |
| Dock | Fixed right side, one monitor, applications from all workspaces |
| Dock actions | Click for previews, middle-click to launch, Shift-click to cycle |
| Window buttons | Close only on the right |

Key settings observed:

```ini
[org.gnome.mutter]
dynamic-workspaces=true
workspaces-only-on-primary=false
edge-tiling=false
overlay-key='Super'

[org.gnome.desktop.wm.preferences]
focus-mode='click'
auto-raise=false
button-layout='appmenu:close'

[org.gnome.shell.app-switcher]
current-workspace-only=false
```

Twenty extensions were enabled, including `switchboard@tohju.dev` and `theme-studio@tohju.dev`. Capture effective behavior as well as settings: extensions can override Mutter shortcuts and defaults.

## 2. Architecture

Smoothium is a standalone Wayland compositor built in C on wlroots 0.20. Its Node director runs a React/TSX scene called a **world**. Build the desktop as a separate world, with GNOME behavior as a profile. Reimplement behavior against Smoothium's APIs; GNOME Shell extensions depend on Mutter, Clutter and GJS and cannot run directly in this world.

```text
Custom features and extensions
Desktop shell                      React / TSX
Window management policy           TypeScript
Desktop services                   TypeScript / D-Bus
Smoothium SDK
Smoothium compositor              C
wlroots / Wayland
```

- Keep workspace, focus, placement, tiling and shortcut policy in TypeScript. Use pure reducers for state transitions.
- Keep Wayland clients, rendering, native manipulation, input routing and frame-by-frame animation in the compositor. Add C support where the SDK cannot express the required behavior.
- Import GNOME settings into an independent, versioned settings model. Keep the captured profile available as a reset point.
- Share one application registry across the dock, overview, launcher and Switchboard.
- Keep persistent preferences separate from live window state. Reset window-ID mappings when the compositor instance changes.

Actual source layout after the standalone migration:

```text
desktop/
├── desktop.tsx              world entry; state persists as smoothium/desktop.json
├── design.tsx               design board; one page per token and primitive
├── settings.ts              profile merge, baseline gate, dock reserve
├── policy/                  pure reducers and their node:test suites
│   ├── workspaces.ts        window and workspace state, monitor transfer
│   ├── activities.ts        overview, search and drag targets
│   ├── displayLayout.ts     saved monitor arrangements
│   ├── dockModel.ts         dock ordering
│   ├── sessionPolicy.ts     idle and lock timing
│   ├── shareSources.ts      screencast source list
│   └── switching.ts         Alt+Tab and Super+Tab ordering
├── shell/                   the surfaces: Panel, Dock, Overview, Switchboard,
│                            Session, Services, Displays, SharePicker, Authorization
├── system/                  vendored platform modules: applications, notifications,
│                            polkit, network, bluetooth, power, displays, media
│   └── helpers/             Python daemons and helpers
└── ui/                      tokens, primitives, motion and the token contract test
scripts/                     session, profile editor, measurement and existing tooling
tests/                       headless drive files and smoke suites
docs/                        this roadmap, the design language and measurements
```

### Existing code to reuse

| Path in `~/Projects/smoothium` | Starting point |
|---|---|
| `examples/hypr/` | Reducer/provider pattern, workspace strip, swipes, native move and resize |
| `examples/meta/`, `examples/cube.tsx` | Cameras, groups and scene transforms |
| `desktop/system/` | App grid, dock, settings, notifications, lock/PAM, polkit, idle, displays and effects |
| `examples/components/` | Desktop chrome, launcher, media keys, screenshots and share chooser |
| `desktop/system/applications.ts` | Desktop entry discovery, icons and launching |
| `docs/GUIDE.md`, `docs/PROTOCOL.md`, `docs/DESIGN.md` | SDK, compositor boundary, performance and test harness |

Reuse mechanisms selectively. The Hypr example's numbered per-output workspaces and tiling defaults differ from the target.

## 3. Implementation phases

### Phase 0 — Capture the current GNOME environment

**Priority: Critical**

- Export GNOME preferences, application favorites, extension settings, effective shortcuts and custom scripts.
- Capture monitor arrangements, scaling, Tiling Shell layout definitions and per-workspace selections.
- Record overview, workspace, window and gesture behavior, including interrupted animations.
- Document expected interactions and classify each as **native**, **reuse**, **port**, **core change** or **defer**.
- Identify early blockers for display layout, input methods, accessibility, authentication and portals.

**Exit:** A behavioral specification and settings snapshot provide a reproducible reference for the remaining phases.

### Phase 1 — Desktop foundation

**Priority: Critical**

- Create `desktop/desktop.tsx`, its provider, settings loader and GNOME profile.
- Add wallpaper, basic top bar, window rendering, keyboard and pointer input.
- Support launching, closing, moving and resizing real applications.
- Verify hot reload, preference persistence and recovery from director failure.
- Add a headless smoke scenario in `tests/desktop.drive`. Keep GNOME available as a fallback.

Once the entry point exists, develop nested inside GNOME:

```sh
cd ~/Projects/smoothium
build/meson/smoothium --script desktop/desktop.tsx
```

**Exit:** Real applications open and respond to input inside the nested desktop. The basic session also runs headless.

### Phase 2 — Workspace and monitor engine

**Priority: Critical**

- Maintain one ordered, horizontal workspace list shared by all monitors.
- Create a trailing empty workspace as needed. Retire unused workspaces while preserving the active workspace and in-progress moves.
- Support moving windows between workspaces and monitors, sticky windows, per-workspace focus history and parent/dialog relationships.
- Add keyboard navigation, workspace indicators, horizontal three-finger swipes and interruptible switching animations.
- Test monitor removal and reconnection. The inspected compositor arranges outputs in a horizontal row in arrival order; track arbitrary physical layout support separately from synchronized workspace policy.

Use stable IDs, not list positions, for workspace identity:

```typescript
interface Workspace {
  id: string;
  windows: number[];
  lastFocused: number | null;
}
```

**Exit:** Creating, removing and switching workspaces preserves window ownership and focus across monitors. Removing an empty workspace does not reset the remaining workspaces' layouts.

### Phase 3 — Window management and Tiling Shell

**Priority: Critical**

#### 3A. Floating windows

- Implement click-to-focus, raising, stacking, placement and focus-stealing prevention.
- Handle maximize, restore, minimize, fullscreen, modal dialogs and activation requests.
- Support Super+drag, native resizing, client size constraints and work areas reserved for the bar and dock.
- Check map-time focus in `src/compositor/window.c`; the compositor currently focuses eligible new windows. Verify whether stricter policy needs a compositor change.

#### 3B. Tiling

Import the existing percentage-based layouts into a TypeScript layout engine. Start with the selected layout and its inverse:

```text
Layout 3                  Layout 4
┌────────┬─────────────┐  ┌─────────────┬────────┐
│  33%   │     67%     │  │     67%     │  33%   │
└────────┴─────────────┘  └─────────────┴────────┘
```

- Support automatic placement, configurable gaps, per-monitor and per-workspace selections.
- Add snap assistance, drag previews, shared-edge resizing, layout switching and floating exceptions.
- Preserve restore geometry when moving between floating, tiled, maximized and fullscreen states.

**Exit:** Daily window arrangements and shortcuts match the captured workflow, including 16px outer gaps and the 33/67 split.

### Phase 4 — Application management and Switchboard

**Priority: High**

Build one registry for installed applications, running windows, desktop IDs, icons, favorites, launches, activation and usage history. Distinguish application identity from individual window identity.

- Implement Alt+Tab and Super+Tab application switching, same-app window switching, live previews and cross-workspace activation.
- Port Switchboard's frecency ranking, which combines frequency and recency. Preserve local history controls and the option to disable recording.
- Support Super+W, repeated navigation, release-to-commit, cancellation and on-demand previews across monitors and workspaces.
- Use `Mirror` for live previews without reconfiguring the original client.

**Exit:** Standard switching and Switchboard both reach the intended application, workspace, monitor and window. Cancelling restores previous focus.

### Phase 5 — Activities overview, launcher and search

**Priority: High**

```text
            Desktop
               │ Super
            Overview
           /        \
       Type          Super+A
        │               │
      Search         App grid
```

1. **Overview:** Arrange live windows, show workspace thumbnails and neighbors, support close buttons, keyboard navigation, click-to-activate, Escape and drag between workspaces.
2. **App grid:** Show installed applications, favorites, pagination, folders and drag-to-rearrange.
3. **Search:** Start with applications and windows. Extend to files, settings, calculator and compatible D-Bus search providers.
4. **Gestures:** Swipe up into overview, continue into the grid, swipe down to return and swipe horizontally between workspaces. Support cancellation and interruption.

Use `Window` for actual surfaces, `Mirror` for secondary previews, `Group` for independent workspace transforms, `Screen` for shell UI and `Camera` where global transforms help. Use `useKeyboardGrab` while the overview owns keyboard input. Ensure tapping Super is distinguishable from using Super in a chord.

**Exit:** Super opens the overview, typing searches, Enter activates or launches, and gestures navigate without losing focus or changing client geometry.

### Phase 6 — Dock and desktop chrome

**Priority: High**

- Reproduce the fixed right-hand dock on one monitor. Include favorites, running indicators and applications from every workspace.
- Match click-to-preview, middle-click-to-launch and Shift-click-to-cycle behavior.
- Implement the top bar with Activities, workspace indicator, clock/calendar, application and system indicators, quick settings, notification center and dynamic transparency.
- Use `Reserve` for work areas. Verify maximized windows respect the dock and panel while fullscreen windows use the intended output.

**Exit:** The desktop's arrangement and pointer interactions match the captured GNOME environment.

### Phase 7 — Desktop services and session integration

**Priority: Required before daily use**

Adapt existing Omarchy services where practical. Start testing display handling, lock, authentication and portals during earlier phases.

- NetworkManager, Bluetooth, audio, media controls, brightness, battery and power profiles.
- Notifications, clipboard, idle inhibition, screen locking, suspend and resume.
- PAM authentication, polkit, keyring, autostart and D-Bus activation environment.
- Screenshots, recording, screen sharing and XDG portal routing. Verify the existing Smoothium ScreenCast backend and GTK fallback before adding backends. GlobalShortcuts now serves applications that bind triggers through the portal; verify it with a real client on the seat. Layer surfaces (`zwlr_layer_shell_v1`) now carry screenshot selectors and panels; exclusive zones reserve work area and popups stay on their output, covered headlessly by `tests/layer-panel-smoke.sh`.
- Validate input methods, accessibility, XWayland and monitor layout requirements on hardware.
- Test an independent GDM session with the new world and retain the GNOME fallback.

**Exit:** Log in, use applications for a working day, authenticate, share the screen, lock and unlock, suspend and resume, and log out successfully.

### Phase 8 — Remaining GNOME extension features

The priority list spans the entire roadmap. P0 features belong in earlier phases; Phase 8 completes the remaining integrations.

| Feature | Priority | Implementation |
|---|---|---|
| Tiling Shell | P0 | Native window management policy |
| Switchboard | P0 | Native application switcher |
| Dash to Dock | P0 | Native dock |
| Theme Studio | P1 | Theme engine |
| Clipboard History | P1 | Clipboard service |
| AppIndicators, including Ubuntu variant | P1 | Shared StatusNotifierItem integration |
| Just Perfection | P1 | Shell configuration |
| Unite | P1 | Window decoration policy |
| Vitals | P2 | System monitoring widgets |
| Caffeine | P2 | Idle inhibition |
| GSConnect | P2 | Compatible background services |
| Bluetooth Battery Meter | P2 | Bluetooth widget |
| Transparent Top Bar | P2 | Dynamic bar styling |
| User Accent Colors | P2 | Theme tokens |
| Magic Lamp Effect | P3 | Compositor shader |
| Desktop Icons NG | P3 | Desktop surface |
| Snap prompting, Snap search and web search | P3 | Service integrations |

**Exit:** Each enabled extension has a native equivalent, compatible integration or explicit deferral recorded in the parity matrix.

### Design system pass (personal profile, historical)

The owner asked for a real design language other agents can implement, then a feature-complete pass before a full review. The contract is [design-language.md](design-language.md); the audit that drove it is [ui-audit-phase8.md](ui-audit-phase8.md).

**Implemented**

- Tokens at `desktop/ui/tokens.ts`: semantic colors, 4px space scale, radii (panel 20, control 8, rail 14), type roles, icon sizes, spring/tween tokens, elevation, glass 68% (`#12151CAD`) with a light-catching rim. `theme.glass`, `theme.uiFont`, `theme.monoFont`, `theme.reduceMotion` and `dock.iconSize` are profile knobs.
- Primitives at `desktop/ui/primitives.tsx`: `Surface`, `IconButton`, `Workspaces`, `Divider`; `popupReveal()` in `ui/motion.ts` for anchored spring entrances with no row stagger.
- Right floating glass rail: 56px wide, 16px screen margin (`x = W − 72`), `y = bar + 16`, `H − bar − 32`, 32px icons in 44px cells, 48px step, 32px icons, 4px running dots at y=39, hover lift and tooltips, Apps top / Trash bottom, 72px reserve.
- Top bar and popovers on every output; the clipboard/bell tray and the open popover follow the output you clicked. Overview opens on the pointer output.
- Glass Quick Settings, calendar, notifications, clipboard, Displays, Share picker, dock previews and Switchboard surfaces with radius 20 / padding 12 / inner 8; iconography on every Quick Settings row and media transport; accent rationed to active rims, focus, the workspace thumb and the running dot.
- Inter for UI and JetBrains Mono for telemetry, with Cantarell/FiraCode fallbacks; window controls use symbolic close/restore; the bar shows the installed app name, not the raw app id.
- Design board at `desktop/design.tsx` (`sh tests/design-smoke.sh`), headless capture via `DESKTOP_SHOT`, and screenshots via Print or Quick Settings → Screenshot (saved to `~/Pictures/Screenshots`, copied to the clipboard). Super+Shift+S and Super+Shift+R run Enquadre's screen and selector captures instead.
- 54 unit tests, TypeScript and the full headless suite pass, including the two-monitor overview, edge workspace, lock, recovery and design-board smokes.

**Review findings**

- The edge-hold workspace gesture works in the headless test but not reliably on the live seat. GNOME's overview thumbnail drop is the primary path; decide whether to fix or retire the edge version.
- The owner approved the glass treatment. Keep it in baseline mode.
- Remaining icon optical work (app launcher/trash weight, native app icon consistency) and overview/switchboard motion.
- Full review of every surface and interaction, then the next phase.

**Verification**

```sh
node --experimental-strip-types --test "desktop/**/*.test.mjs"
sdk/node_modules/.bin/tsc -p desktop
sh tests/desktop-smoke.sh && sh tests/activities-smoke.sh && sh tests/activities-two-smoke.sh
sh tests/edge-workspace-smoke.sh && sh tests/chrome-smoke.sh && sh tests/preferences-smoke.sh
sh tests/services-smoke.sh && sh tests/displays-smoke.sh && sh tests/xwayland-smoke.sh
sh tests/recovery-smoke.sh && sh tests/design-smoke.sh
sh tests/lock-smoke.sh && sh tests/lock-smoke.sh idle && sh tests/lock-smoke.sh auth && sh tests/lock-smoke.sh restart
sh tests/pam-helper-smoke.sh && sh tests/logind-smoke.sh
```

### Phase 9 — Performance and stability

Run checks continuously, with a final daily-driver review:

- Test hotplug, fractional scaling, mixed refresh rates, XWayland, input methods and accessibility.
- Measure idle CPU, GPU utilization, memory, frame pacing and input latency with normal windows, hidden workspaces and overview previews.
- Exercise session recovery, director restart and lock-screen reliability.
- Use pure reducer tests for workspace, focus and tiling invariants. Add headless drive scenarios for interactions and compare behavior with Phase 0 recordings.

From the Smoothium Desktop checkout:

```sh
SMOOTHIUM_CHECK=1 tests/headless.sh desktop/desktop.tsx tests/desktop.drive
```

Damage checks validate rendering consistency. Verify behavioral outcomes separately, including focus, workspace membership and geometry.

**Status at review:** Director restart, XWayland management, settled CPU and memory, frame cost during a slide and the overview, and the damage-checked suites are in place; see [performance and stability](performance.md). The physical-seat backlog above is the remaining gate: hotplug, fractional scaling, mixed refresh, gestures, PolicyKit, live sharing, input methods, accessibility, PAM unlock and suspend/resume. The exit criterion is not yet claimed. The design pass added full-height glass/blur surfaces and a wider rail after the performance numbers were taken, so those samples predate the current chrome; remeasure after the owner review.

**Exit:** Normal work no longer requires regularly switching back to GNOME.

### Phase 10 — Customization

Keep the GNOME profile available while exploring alternative overviews, spatial workspaces, window animations, per-workspace themes and docks, advanced tiling, interactive widgets, shaders, contextual switching, infinite canvases and a TSX module system.

**Exit:** Experimental features can be disabled to return to the known baseline.

## 4. Sequence and effort

| Phase | Deliverable | Estimated solo effort |
|---|---|---:|
| 0 | GNOME baseline | 1–2 days |
| 1 | Desktop foundation | 2–4 days |
| 2 | Workspace engine | 4–7 days |
| 3 | Window management and tiling | 7–12 days |
| 4 | Applications and Switchboard | 4–7 days |
| 5 | Overview and launcher | 7–14 days |
| 6 | Dock and shell chrome | 5–8 days |
| 7 | Desktop services | 7–14 days |
| 8 | Remaining extension features | 7–14 days |
| 9 | Hardening | Ongoing |
| 10 | Customization | Open-ended |

These are rough estimates assuming substantial reuse of Smoothium examples. Treat 8–12 weeks as a possible usable baseline, not a full-parity commitment. Compositor-level compatibility work may extend the schedule.

## 5. Installation snapshot at review

| Component | Observed status |
|---|---|
| Source | `~/Projects/smoothium` |
| Branch and commit | `main`; standalone import tagged `v0.1-floating-baseline` |
| SDK build artifacts | Present |
| GDM entry | `/usr/share/wayland-sessions/smoothium.desktop`, `root:root`, mode `0644` |
| Session launcher | `~/.local/bin/smoothium-session` → `scripts/desktop-session` |
| Portal configuration | Present |
| Default world | Upstream `examples/deck.tsx`; the desktop launcher selects `desktop/desktop.tsx` |
| Actual GDM login | Unverified |

The screenshot's `0600` login-entry warning was no longer reflected in the installed file. Verify the session itself before changing the default world.
