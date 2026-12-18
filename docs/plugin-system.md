# Smoothium components and composition

**Status:** Architecture principle and current contract, 18 December 2026.
This explains how the desktop is assembled and why plugins extend it. The
authoritative manifest and API details are in [plugins.md](plugins.md);
[extension parity](extension-parity.md) tracks what is covered today.

## 1. Everything is a component first

Smoothium's desktop is a composition of small components. A component owns one
piece of behaviour or one surface and receives its state and actions through
explicit props. Built-in components and plugin components follow the same rule:
the shell must not test a plugin ID to give it a behaviour that other plugins
cannot have.

Two consequences follow:

- **Built-ins are defaults, not privileged branches.** The built-in Overview
  is the fallback implementation of the overview component. A plugin that
  contributes an `overview` replaces it through the slot — the desktop does
  not add `if (plugin === "altscape")`.
- **Plugins compose into slots.** A plugin manifest declares which contribution
  points its native module fills. The host validates the declaration, resolves
  the slot, supplies shared services and renders the component. Enabling,
  disabling or changing a plugin changes the composition without editing the
  desktop entry.

Components communicate through shared contracts, not by reaching into each
other's internals. A component that needs state asks the host session for it;
it does not import another plugin or dispatch shell-private actions. A
component that needs a visual primitive uses the shared tokens and primitives
so Lens and Form behave consistently (see the Floating Glass Modules design
language).

## 2. Composition points

The plugin host in [`desktop/shell/Plugins.tsx`](../desktop/shell/Plugins.tsx)
is the composition root. It loads enabled modules, publishes them through a
React context, validates their declared contributions and mounts them into
these slots:

| Contribution | Component shape | Selection and composition |
| --- | --- | --- |
| `panel` | `face.render` and optional `sheet.render` | Every enabled panel provider contributes one face to the panel's plugin island. The face is wrapped in the shell-owned `Action`; the sheet uses the shared sheet frame and declares a height. |
| `quick-settings` | Plugin entry with optional sheet/settings | Appears as a row in Quick controls. Selecting it opens the plugin's own sheet through the same panel sheet host. |
| `actions` | Named functions receiving current settings | Invoked by the CLI/UI/shortcut dispatcher after the host checks the contribution. |
| `shortcuts` | Manifest action IDs and chords | Native modules with `nativeShortcuts: true` bind chords through SDK `Shortcut`; declarative/portal modules use the GlobalShortcuts backend. |
| `overlay` | `render` component receiving `OverlayProps` | Every enabled overlay mounts in paint order. `overlayLayer` orders layers: `modal` below `capture`; within a layer order follows enablement. `modal` overlays are blocked during Overview/Switchboard, whereas `capture` overlays remain active over Overview, Altscape Overview and Switchboard (blocked only by lock/share prompts). The host isolates render failures in a boundary. |
| `overview` | `overview.render` component receiving `OverviewProps` | The last enabled provider is selected for the windows-mode Desktop Overview. The built-in `Overview` remains the fallback when no provider is mounted. |
| `launcher` | `launcher.render` component receiving `LauncherProps` | The last enabled provider replaces the apps-mode launcher (`Super+Space`, `Super+A`, or Dock Show Apps). Receives `outputs`, `output`, `workspaces`, `shell` callbacks, `close()` and `toggleOverview()`; the built-in `Overview` apps grid remains the fallback when no provider is enabled. |
| `help` | `help.render` component receiving `HelpProps` (`output`, `close`, `initialSection`, `plugins`, plus shared session/tokens) | The last enabled provider replaces the built-in Help fallback when launched via `Super+F1` / `Super+/`, the panel help face, Quick Settings, or Keystroke's `openHelp` action. Disabling the provider restores the built-in fallback with no shell edits. |
| `service` | `service.render` headless component receiving `ServiceProps` | Every enabled background service mounts inside `PluginHost` with access to `outputs`, `workspaces` (including window snapshots and `restore()`), `settings`, `setSetting`, `subscribe` and `notify`, isolated in an error boundary with no scene/z-order footprint. |

The slot is the contract. A contribution point has one value shape, one host
resolver, one fallback where appropriate and tests for dispatch. Adding a new
capability to one plugin means adding a contribution contract and a host slot,
never a direct import or a special-case condition in the shell.

### The Overview example

Pressing Super only changes the desktop's `view` state to `windows`; it does
not know which layout will appear. The desktop renders:

```tsx
<PluginOverview
  session={{ outputs, workspaces }}
  overview={{ view, output, keyboard, close, toggle }}
  fallback={<Overview {...builtInProps} />}
/>
```

`PluginOverview` reads the plugin context and selects the last enabled component
that contributes `overview`. A provider is mounted only on the output under
the pointer; the built-in fallback can still span outputs. `Altscape`
contributes its `OverviewProvider`; the built-in `Overview` is still a
component and still owns `view === "apps"`.
The provider receives the resolved workspace session and overview actions:

- `workspaces.order`, `workspaces.active`, `workspaces.stack`
- `workspaces.windows()` returning each window's workspace ID, normalized frame
  on the complete monitor map, and the map aspect ratio
- `workspaces.visit(id)` and `workspaces.activate(id)`
- `output`, `keyboard`, `view`, `close()`, `toggle()`
- shared settings/tokens/primitives and `setSetting(key, value)`

Altscape's Overview reads its own layout setting, renders that layout with live
`Mirror`s, and persists layout changes through `setSetting`. It switches
workspaces through `workspaces.visit()` and focuses a window through
`workspaces.activate()`. It does not inspect the built-in Overview's state, and
the desktop does not know what layouts Altscape supports. Disabling the plugin
leaves the built-in component active with no shell edits.

The same model guides the other integrations:

- **Keystroke** (`keystroke`) is a `launcher` component (`Super+Space`, `Super+A`, or Dock Show Apps), replacing the built-in apps grid while keeping it as the fallback.
- **Smoothium Help** (`smoothium-help`) is a `help` and `panel` component (`Super+F1` / `Super+/`, panel face, Quick Settings, or Keystroke's `openHelp`), replacing the built-in Help fallback with an interactive visual guide and Keystroke Dojo.
- **Clipboard History** (`clipboard`) combines `service`, `panel`, `overlay` (`modal`), `actions` and `shortcuts` (`Super+Shift+V`) through the same host contracts.
- **Window Session** (`window-session`) combines a headless `service` (observing and restoring geometry and dock assignments via `workspaces.restore()`) with a `panel` sheet and `actions`.
- **Workspace Indicator** (`workspaces`) is an optional `panel` component (disabled by default) that reads `workspaces` from host context.
- **KDE Connect** (`kdeconnect`) is a `panel` plugin component (`face` + GSConnect-backed sheet), not a desktop branch. Its helper adapts the GSConnect D-Bus service.
- **System tray** is a host service in `Services.tsx` plus the panel sheet: the StatusNotifier watcher/DBusMenu adapter publishes tray data and the panel component renders it. Tray applications are providers on D-Bus, not code in the desktop.
- **Screenshot** (`screenshot`) is an `overlay` component at the `capture` layer; Altscape's switcher is an `overlay` component at the `modal` layer. Both use the same overlay host and failure isolation.

## 3. What the host supplies

A component receives shared building blocks rather than creating its own
shell services:

- `tokens`, `Action`, `notify`, `form` and `reduceMotion` for Lens/Form-compliant
  visuals and feedback.
- `settings` from the validated manifest defaults plus the user's saved values.
- `setSetting(key, value)` to persist a setting through the plugin registry.
- `subscribe(handler)` for plugin actions routed by the host/shortcut backend.
- `workspaces` and the Overview controls for the structured desktop session.
- Error boundaries: an import or render failure is isolated to that plugin and
  reported through plugin diagnostics; other plugins and the desktop continue.

Native modules run with user access and require explicit trust when installed
by a user, as documented in [plugins.md](plugins.md). The host validates the API
version, contribution declarations, settings and permissions before mounting
anything.

## 4. State, events and boundaries

- State lives with the component that owns the interaction, or in a shared
  service when it must survive reloads (desktop state, settings, notifications,
  session services). Shared state is exposed through hooks or session props, not
  module-level globals imported across plugins.
- Parent components pass callbacks downward (`close`, `toggle`,
  `workspaces.visit`, `workspaces.activate`) so a provider never reaches up to
  mutate a parent's local state directly.
- Events enter through the host's action/shortcut dispatch or the shared
  session helpers. A plugin declares the action names it accepts in its
  manifest and handles only those names.
- Persistent settings are declared in `plugin.json` and written by the registry.
  A component does not create side-channel preference files; its backend helper
  may read external service state (for example GSConnect) without making that
  state a Smoothium setting.
- Service adapters are separate processes or modules with JSON/event boundaries
  where needed (for example tray indicators, notifications, portals, GSConnect).
  A component consumes their compact event stream; it does not parse foreign
  D-Bus object graphs inline.

## 5. How to add or change a composition point

1. Define the component value: its props, what session actions it may call and
   what it must not own.
2. Add the contribution name to the registry's allowed contributions and to
   the manifest validator; native-only contributions reject declarative
   widgets that cannot supply a render function.
3. Add slot resolution to `PluginHost` (with a deterministic selection rule,
   such as last enabled provider) and a built-in fallback component where the
   desktop should remain usable without any plugin.
4. Implement the built-in default as a component in the same shape. Do not add
   an `if (pluginId)` branch to `desktop.tsx` or another shell surface.
5. Export the contract type from `Plugins.tsx`, document the slot in
   [plugins.md](plugins.md) and this document, and add tests for selection,
   fallback and failure isolation.
6. Verify in Lens and Form with the plugin enabled, disabled, and with a broken
   plugin provider.

If a feature needs to alter shell behaviour, first ask which component owns
that behaviour. Add a composable slot for that component instead of a
one-off hook in the host.
