# GNOME extension coverage

The original capture listed 20 extensions. GNOME's enabled list changed more than once during the port (Theme Studio alone at first, then other subsets). The port uses the original workflow and reads saved settings even for extensions that are inactive now. It never enables extensions in GNOME. The private snapshot includes schema defaults and overrides; it omits device inventories, paired-device details and saved window histories. Session-specific data such as clipboard contents is not imported.

| Original extension | Smoothium behavior and limits |
|---|---|
| Tiling Shell | Full multi-mode layout engine per monitor and workspace: **Floating** (edge snap + exact `floatingBackup`), **Columns** (auto-tiling, inner/outer gaps, snap distance, ordered split ratios, shared divider resize), and **Omarchy-style Sliding Tiles** (infinite column strip, vertical stacking, camera pan), plus **4-Layer Stacked Dock Areas** with per-window opacity dials and **Monitor Hotplug Resilience**. See [layouts-and-docks.md](layouts-and-docks.md). |
| Switchboard | `Super+W` strip, all workspaces, weekly usage ranking, preview and visit timings (`Alt+Tab` / `Super+Tab` also supported). History begins locally. Complemented by the **Altscape** (`altscape`) 12-layout switcher & Overview plugin. |
| Dash to Dock | Integrated dock inside the floating panel (edge, alignment, free placement, icon size, opacity, Trash, running-window previews, `.desktop` app actions, Flatpak/Snap app-ID matching, Show Apps launching Keystroke). |
| Theme Studio and User Themes | Lens (glass) and Form (matte) themes. Compact mode maps `theme-studio-compact` to a 26 px panel, 8 px quick-toggle row gaps and 24 px menu radius (regular panel 32–48 px). Accent, panel/dock background, window rounding, and slide timing are adjustable. GTK styling and fonts remain app-owned. |
| User Accent Colors | GNOME interface yellow mapped to a hex accent for the focus border, snap preview, calendar, and dock. The inactive extension's saved orange is recorded separately. |
| Just Perfection | Activities visibility, optional Workspace Indicator (`workspaces` plugin), and notification position. Shell-specific GNOME overview tweaks are replaced by Altscape settings. |
| Unite | Close and restore at the left when a primary window is focused and maximized; right-aligned banners. Client-drawn title bars remain app-owned. |
| Transparent Top Bar | 33% opacity, opaque with a maximized window. Floating-window proximity is deferred. |
| Vitals | Linux memory and CPU usage sampled every five seconds on panels at least 900 px wide. Other sensors deferred. |
| Caffeine | Stay Awake inhibits compositor idle; manual and suspend locks remain independent. Timer presets and app rules deferred. |
| Bluetooth Battery Meter | Quick Settings shows connected devices reporting a BlueZ battery percentage; needs hardware verification. |
| Clipboard History | Built-in [`clipboard`](../desktop/plugins/clipboard/README.md) plugin with searchable text + PNG/JPEG/WebP image history, live thumbnails, `Super+Shift+V` overlay, and auto-paste into the last focused window via `ydotool` (`Ctrl+V` / `Ctrl+Shift+V`; `Shift+Enter` copies only). Also searchable via `cb ` in Keystroke. |
| AppIndicator Support | Native StatusNotifierItem watcher/host with live named and pixmap icons, process-name resolution for generic Electron tray IDs, tooltips, attention marks, activation (with DBusMenu fallback), secondary/scroll requests, and an in-shell **DBusMenu** renderer safe across multi-monitor panels. |
| Ubuntu AppIndicators | Shares the same StatusNotifier watcher to avoid competing bus owners. |
| GSConnect / KDE Connect | Built-in [`kdeconnect`](../desktop/plugins/kdeconnect/README.md) panel face and sheet reusing GSConnect's session D-Bus service: paired device list, battery state, **Remote Input** primary action (plus phone mousepad/keyboard injection via `smoothium-input` → `smoothium-drive`), **Clipboard** share, **File / URL** share with portal file picker, compact **Ring** / **Ping** icon buttons, and GSConnect preferences link. |
| Magic Lamp | Deferred: minimize/restore animation requires a compositor effect and minimize policy. |
| Desktop Icons NG | Partially addressed by **Layer 1 Desktop Dock Areas** (live interactive windows pinned above the wallpaper, revealed via per-monitor `Super+D`). Traditional desktop file icons remain deferred. |
| Snap prompting | Deferred to the distribution service; no custom grant UI. |
| Snap search | Installed `.desktop`, Flatpak, and Snap entries are searchable in **Keystroke** (`Super+Space`). Store search provider deferred. |
| Web search | Built-in [**Keystroke**](../desktop/plugins/keystroke/README.md) composable launcher (`Super+Space`) with web quicklinks (`gh `, `yt `, `g `, `ddg `, `wiki `, `npm `, `mdn `, `r `, `? `) and configurable fallback search engine. |

## Smoothium-native desktop features

Beyond the original 20 GNOME extensions, Smoothium implements a composable desktop surface built on [`PluginHost`](../desktop/shell/Plugins.tsx) ([plugin-system.md](plugin-system.md)):

| Feature | Status | Details & Docs |
|---|---|---|
| **Altscape Overview & Switcher** | Implemented | 12 live-preview layouts (`overview`, `grid`, `strip`, `carousel`, `ring`, `list`, `stack`, `dock`, `compact`, `spread`, `columns`, `fan`), launch-monitor pinning, configurable wheel `scroll-mode` (`edge-switch` / `ctrl-windows`), drag-to-workspace & workspace reorder, and amber **On-Top** / sage **Desktop** dock badges. [`altscape`](../desktop/plugins/altscape/README.md) |
| **Keystroke Command Palette** | Implemented | Composable `launcher` (`Super+Space` / `Super+A`): fuzzy search with frecency, running windows, calculator/unit/base/color tools, `:emoji`, `f` files, `cb` clipboard, `sn` snippets, `>` shell, web quicklinks, layout/dock/help commands, `Ctrl+K` Action Panel, `Ctrl+Enter` direct paste. [`keystroke`](../desktop/plugins/keystroke/README.md) |
| **Sliding Tiles & 4-Layer Stacked Docks** | Implemented | Per-monitor `Floating` / `Columns` / `Sliding Tiles` (`Super+Shift+L`) with automatic strip scroll-to-window from Overview/Switcher, Desktop (Layer 1, `Super+D`) & On-Top (Layer 3, ``Super+` ``) stacked dock zones with per-window opacity dials, `Super+Right-Click` Window Action Menu, 1500 ms edge-hold workspace confirmation, and 2 s monitor hotplug resilience. [layouts-and-docks.md](layouts-and-docks.md) |
| **Clipboard History (Text & Images)** | Implemented | `wl-paste --watch` image capture (PNG/JPEG/WebP, SHA-256 deduplicated), thumbnails, `Super+Shift+V` overlay, and auto-paste to last focused window via `ydotool`. [`clipboard`](../desktop/plugins/clipboard/README.md) |
| **Window Sessions & Dock Persistence** | Implemented | Per-app geometry, monitor, tiled/pinned side, maximized/fullscreen, and dock zone/layer/opacity memory, optional fresh-login relaunch, dialog/HUD exclusion, and monitor hotplug rescue guards. [`window-session`](../desktop/plugins/window-session/README.md) |
| **KDE Connect & Remote Input** | Implemented | GSConnect D-Bus bridge with **Remote Input**, **Clipboard**, **File / URL** (portal picker), compact **Ring**/**Ping** icons, and rootless `smoothium-input` virtual pointer/keyboard injection. [`kdeconnect`](../desktop/plugins/kdeconnect/README.md) |
| **Quick Settings, Multi-NIC Wi-Fi & Audio Memory** | Implemented | Per-adapter Wi-Fi card switching & persistence across USB/PCI NICs (`network-adapters.json`), per-device PipeWire audio volume/mute/default memory across reboots & Bluetooth/HDMI/USB reconnects (`audio-devices.json`) with remembered level badges in the Sound Mixer, backlight brightness memory (`brightness.json`), Bluetooth battery, Stay Awake, Power profiles, and icon-driven Power menu (`Super+S`). [`Controls.tsx`](../desktop/shell/Controls.tsx), [`Mixer.tsx`](../desktop/shell/Mixer.tsx), [`audioPrefs.ts`](../desktop/policy/audioPrefs.ts) |
| **System Tray (Native DBusMenu)** | Implemented | In-shell StatusNotifierItem host with native DBusMenu submenus/checkmarks/separators, Electron fallback activation, and multi-monitor panel safety. [`desktop/shell/Services.tsx`](../desktop/shell/Services.tsx) |
| **Screen Recording, Capture & OCR** | Implemented | PipeWire ScreenCast portal + SharePicker (with multi-monitor recording pill), native [`recorder`](../desktop/plugins/recorder/README.md) plugin (H.264/AAC MP4 with system/mic audio, `Super+Alt+R`), [`screenshot`](../desktop/plugins/screenshot/README.md) capture-layer overlay (`Super+Shift+R` Copy/Save/Tesseract OCR, `Super+Shift+S`, `Print`), and single-window screenshot in `Super+Right-Click`. |
| **Notifications & Hardware OSD** | Implemented | Grouped notifications above the calendar (`Super+V` / `Super+M`), Do Not Disturb / Quiet toggle, and live OSD for volume, mic mute, brightness, and MPRIS media keys. [`desktop/shell/Osd.tsx`](../desktop/shell/Osd.tsx) |
| **Smoothium Help & Keystroke Dojo** | Implemented | Composable `help` slot (`Super+F1` / `Super+/`, panel face, Quick Settings, Keystroke `openHelp`) providing an interactive visual guide, shortcut reference, layout/dock walkthrough, and Keystroke Dojo practice mode. [`smoothium-help`](../desktop/plugins/smoothium-help/README.md) |

The profile also contains Smoothium defaults where GNOME has no direct equivalent, including a 9px window radius, 220ms workspace slide, 400ms switcher preview and 2s minimum visit. Reset applies the translated profile, not every setting in the snapshot.

## Initial performance sample

One headless 1920×1080 output, GNOME profile loaded, before compact panel sizing. `pidstat` sampled the compositor and Node director for five seconds each after settling. Full-redraw verification was disabled for timing.

| Scenario | Compositor RSS | Director RSS | Combined CPU |
|---|---:|---:|---:|
| Empty desktop | 129 MiB | 116 MiB | 0.0% |
| Two tiled terminals | 138 MiB | 116 MiB | 0.2% |
| Overview | 139 MiB | 117 MiB | 0.2% |

These short samples exclude applications and helpers. They measure settled windows, not animation throughput, physical display scanout, GPU activity or input latency. The standalone launcher passed its local dependency check; testing an actual seat requires logging in separately.
