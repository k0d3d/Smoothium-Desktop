# Smoothium plugins · API 1

Open **Desktop Settings → Plugins**. Pick **Install from folder** and select
the directory containing `plugin.json`. Review its permissions, then turn it
on. Switches and number fields apply immediately. For a text field, press
Enter or click its apply button. The refresh button reads new diagnostics and
changes made by the CLI. **Update from source** copies the local folder again.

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

The host removes a plugin on import, render or dispatched action errors.
Correct the source and update it, or disable and re-enable to retry.
React error boundaries cannot isolate a blocking native loop or a process exit.
