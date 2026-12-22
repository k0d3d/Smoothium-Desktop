# System Monitor (`system-monitor`)

Built-in native plugin for at-a-glance CPU, Memory, and GPU telemetry in Smoothium's Smoked Glass & Precision Steel design language.

## Overview

- **ID:** `system-monitor` (enabled by default; toggle in **Desktop Settings → Plugins → System Monitor** or `smoothium plugin disable|enable system-monitor`)
- **Contributes:** `panel` (live 3-bar CPU/RAM/GPU micro-gauge), `quick-settings`, `service`, `overlay` (optional draggable floating HUD pill), `actions` (`toggle-hud`), `shortcuts` (`LOGO+ALT+m`)
- **Permissions:** `native`, `input.shortcuts`, `notifications`

## Features

- **At-a-Glance Panel Face:** Renders three live vertical micro-bars (CPU, Memory, GPU) right inside the panel cell with semantic threshold coloring (`success` → `warning` → `danger`).
- **Zero-Overhead Native Telemetry:** Reads `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/proc/uptime`, `/sys/class/drm/card*/device/gpu_busy_percent` & VRAM (`mem_info_vram_used` / `mem_info_vram_total`), and `/sys/class/hwmon/` temperatures directly in-process without spawning background subprocesses.
- **Overview Tab:** Live CPU, Memory, and GPU cards with 28-sample sparkline history charts, temperatures, VRAM usage, swap/cache readout, load averages, and system uptime.
- **Processes Tab:** Scrollable top 12 processes sortable by **Top CPU** or **Top Memory** (polled only while the tab is open) with a two-step **End Process** (`SIGTERM`) button.
- **Draggable Floating Mini-HUD (`Super+Alt+M`):** Optional frosted glass pill (`CPU · RAM · GPU`) you can drag anywhere on screen or enable automatically on startup.

## Shortcuts

| Key | Action |
| --- | --- |
| `Super+Alt+M` | Toggle the draggable floating telemetry HUD pill |

## Settings

| Key | Type | Default | Range | Description |
| --- | --- | --- | --- | --- |
| `refresh-ms` | `integer` | `1500` | `500`–`5000` | Telemetry sampling interval in milliseconds |
| `show-hud` | `boolean` | `false` | — | Show the floating CPU/RAM/GPU pill automatically on startup |
| `warn-threshold` | `integer` | `85` | `50`–`95` | Percentage at which indicators shift to critical (`danger`) |

## Files

- `plugin.json` — Manifest, settings schema, permissions, and `Super+Alt+M` shortcut.
- `index.tsx` — Plugin entry, background `SystemMonitorService`, and live 3-bar `SystemMonitorFace`.
- `SystemMonitorSheet.tsx` — Segmented `Overview | Processes` sheet with sparklines and process list.
- `SystemMonitorHUD.tsx` — Optional draggable floating telemetry pill.
- `store.ts` — In-process `/proc`, `/sys/class/drm`, and `hwmon` sampler + process fetcher.
- `metrics.ts` & `metrics.test.mjs` — Pure parsers, CPU delta math, sorting, formatting, and unit tests.
