# Memory Meter (`memory-meter`)

Example **declarative** Smoothium plugin (data-only JSON, no native code required) that displays current system memory usage in the panel and lets you copy it to the clipboard.

## Overview

- **ID:** `memory-meter`
- **Entry:** `widget.json` (declarative widget — safe to enable without `--trust-native`)
- **Contributes:** `panel`, `quick-settings`, `actions`
- **Permissions:** `system.metrics`, `clipboard.write`

## Try It

```sh
smoothium plugin install memory-meter
smoothium plugin enable memory-meter
smoothium plugin set memory-meter label "RAM in use"
```

Or open **Desktop Settings → Plugins → Install from folder** and select `examples/plugins/memory-meter`.

## Settings

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `label` | `string` | `"Memory in use"` | Prefix shown in the sheet and copied by the `copy` action |

## Files

- `plugin.json` — Manifest declaring contributions, permissions, and the `label` setting.
- `widget.json` — Declarative face (`{memory}`), sheet (`{label}: {memory}`), and `copy` action.
