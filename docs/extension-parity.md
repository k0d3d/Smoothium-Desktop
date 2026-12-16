# GNOME extension coverage

The original capture listed 20 extensions. GNOME's enabled list changed more than once during the port (Theme Studio alone at first, then other subsets). The port uses the original workflow and reads saved settings even for extensions that are inactive now. It never enables extensions in GNOME. The private snapshot includes schema defaults and overrides; it omits device inventories, paired-device details and saved window histories. Session-specific data such as clipboard contents is not imported.

| Original extension | Smoothium behavior and limits |
|---|---|
| Tiling Shell | Auto-tiling, inner/outer gaps, snap distance and ordered two-column fractions. Other layout shapes are deferred. |
| Switchboard | Super+W strip, all workspaces, weekly usage ranking, preview and visit timings. History begins locally. |
| Dash to Dock | Fixed right dock, visibility, icon size, opacity, app-grid position and Trash. The first enabled output is used rather than binding to a connector name. |
| Theme Studio and User Themes | Compact mode maps the `theme-studio-compact` shell layout to a 26px panel, 8px quick-toggle row gaps and 24px menu radius. The regular panel is 32px. Accent, panel/dock background, window rounding and slide timing are adjustable. GTK styling and fonts remain app-owned. |
| User Accent Colors | GNOME interface yellow mapped to a hex accent for the focus border, snap preview, calendar and dock. The inactive extension's saved orange is recorded separately. |
| Just Perfection | Activities visibility, workspace dots and notification position. Shell-specific overview tweaks are deferred. |
| Unite | Close and restore at the left when a primary window is focused and maximized; right-aligned banners. Client-drawn title bars remain app-owned. |
| Transparent Top Bar | 33% opacity, opaque with a maximized window. Floating-window proximity is deferred. |
| Vitals | Linux memory and CPU usage sampled every five seconds on panels at least 900px wide. Other sensors deferred. |
| Caffeine | Stay Awake inhibits compositor idle; manual and suspend locks remain independent. Timer presets and app rules deferred. |
| Bluetooth Battery Meter | Quick Settings shows connected devices reporting a BlueZ battery percentage; needs hardware verification. |
| Clipboard History | Dedicated `clipboard` built-in plugin with searchable text + PNG/JPEG/WebP image history, thumbnails, `Super+Shift+V` overlay, and direct paste (`Ctrl+Enter` via `wtype`) inside Keystroke. |
| AppIndicator Support | StatusNotifierItem watcher/host with live named and pixmap icons, tooltips, attention state, activation, secondary/scroll requests, and an in-shell DBusMenu renderer for tray menus. |
| Ubuntu AppIndicators | Shares the same watcher to avoid competing bus owners. |
| GSConnect / KDE Connect | Native KDE Connect panel face and sheet reuse the installed GSConnect D-Bus service: paired device list, battery state, pair, ring, ping, share clipboard and a link to GSConnect preferences for pairing/SMS. Phone **Remote Input** works through GSConnect's mousepad plugin: `~/.local/bin/ydotool` and `wtype` link to `smoothium-input`, which drives the compositor's trusted virtual pointer/keyboard helper for motion, clicks, drag, scroll, keys and UTF-8 text. No device keys are migrated. |
| Magic Lamp | Deferred: minimize/restore animation requires a compositor effect and minimize policy. |
| Desktop Icons NG | Deferred: needs a managed desktop surface and file operations. |
| Snap prompting | Deferred to the distribution service; no custom grant UI. |
| Snap search | Installed desktop entries are searchable. Store search provider deferred. |
| Web search | Supported in the built-in **Keystroke** composable launcher (`Super+Space`) via quicklinks (`gh `, `yt `, `g `, `ddg `, `wiki `, `npm `, `mdn `, `r `, `? `) and configurable fallback search engine. |

The profile also contains Smoothium defaults where GNOME has no direct equivalent, including a 9px window radius, 220ms workspace slide, 400ms switcher preview and 2s minimum visit. Reset applies the translated profile, not every setting in the snapshot.

## Initial performance sample

One headless 1920×1080 output, GNOME profile loaded, before compact panel sizing. `pidstat` sampled the compositor and Node director for five seconds each after settling. Full-redraw verification was disabled for timing.

| Scenario | Compositor RSS | Director RSS | Combined CPU |
|---|---:|---:|---:|
| Empty desktop | 129 MiB | 116 MiB | 0.0% |
| Two tiled terminals | 138 MiB | 116 MiB | 0.2% |
| Overview | 139 MiB | 117 MiB | 0.2% |

These short samples exclude applications and helpers. They measure settled windows, not animation throughput, physical display scanout, GPU activity or input latency. The standalone launcher passed its local dependency check; testing an actual seat requires logging in separately.
