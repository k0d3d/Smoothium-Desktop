# Smoothium Desktop Design Language

**Status:** This is the authoritative target contract. The desktop is mid-migration from an opaque GNOME-imported chrome to this language. Code that disagrees with this document is a bug, not an alternative style. Where a value here is not yet implemented, Section 10 says so; do not treat "it is not in the code" as permission to invent something else.

**Audience:** future AI agents and the owner. Read this before touching `desktop/`. It assumes you have never seen the codebase.

## 1. Purpose, aesthetic and non-goals

**Purpose.** Define the visual and interaction contract for the Smoothium desktop shell, so every rule maps to a real Smoothium prop and an agent can change the UI without inventing a parallel style.

**Aesthetic.** Smoked Glass & Precision Steel: dark, quiet chrome; real backdrop blur; 1px rim light; keyboard-first structure.

**Non-goals.** No change to the GNOME workflow baseline (dynamic horizontal workspaces across all outputs, full-width top bar, right dock); no new tiling or window-management model; no theme marketplace; no animation showcase; no DOM/CSS chrome; no per-application theming; no new icon set.

**Native chrome.** Preferences and management that change the shell are shell surfaces: native Smoothium TSX in the same scene, tokens, focus order and input model as the panel. Desktop Settings is the reference implementation. Do not build the primary settings UI as a GTK/libadwaita app, a browser page or another companion window. A second toolkit brings a second theme, font stack, scale and focus model, and its window sits outside the compositor's shell scene, so the shell cannot keep it present for capture, lock or modal layering. Toolkit helpers may remain CLI or headless fallbacks; they have no visual authority.

### 1.1 What the shell is made of

Smoothium is a C/wlroots Wayland compositor. The shell is React/TSX, rendered by a custom scene engine into scene nodes. There is no DOM, no CSS, no cascade, and no stylesheet. Every visual rule below is a prop on a host node or a value from a TypeScript token module.

Host nodes used by the desktop:

| Node | Role |
| --- | --- |
| `Screen` | Chrome in an output's logical pixels, unaffected by any camera. Has no layout: children are placed by `x`/`y`. |
| `Box` | Flexbox container (Yoga), draws a rounded box like `Rect`. |
| `Rect` | Rounded box: fill, radius, border, shadow, backdrop blur. No child layout. |
| `Group` | Transform/clip container. No fill, border, shadow or blur of its own. |
| `Text` | Pango text: font, size, weight, color, width, align, lineHeight, maxLines, markup. |
| `Image` | Decoded raster or SVG: src, fit, radius, border, shadow, blur. |
| `Icon` | SDK component (`smoothium/ui`), an `Image` plus a tint shader. Props: src, size, tint. |
| `Window`, `Mirror` | A client window, and a live non-interactive copy for previews. |
| `Slider` | SDK component (`smoothium/ui`). |
| `Reserve` | Screen space that window work areas leave free. |
| `Shortcut`, `GestureBinding`, `PointerBinding` | Input. |

---

## 2. Smoothium implementation contract

### 2.1 Concept → prop

| Design concept | Real API | Rule |
| --- | --- | --- |
| panel | `Box` / `Rect` | `fill`, `radius`, `border`, `shadow`, `blur`. |
| glass | `blur={24}` + translucent `fill` | 68% `#12151CAD` over content. Only on `Box`, `Rect`, `Image`, `Window`, `Mirror`. Never on `Group` or `Text`. |
| matte fallback | opaque `fill`, no `blur` | Same geometry, same rim. |
| rim light | `border={{ width: 1, color: { from, to, angle } }}` | The gradient edge token: bright top, dark bottom. Decorative: no layout inset. |
| elevation | `shadow={{ color, blur, y }}` | Objects, never CSS strings. |
| flex layout | `Box` `flexDirection`, `gap`, `padding`, `justifyContent`, `alignItems`, `flexGrow` | Web flex defaults: row, `alignItems: stretch`, `flexShrink: 1`. Set `alignItems="center"` explicitly on rows. |
| absolute placement | `position="absolute"` + `x`/`y` | Only for the workspace indicator and similar overlays inside a sized Box. |
| stacking | sibling order | Later children paint on top. There is no `z-index`. |
| text style | `Text` props or a `TextProps` object spread through `style` | No stylesheet, no class names. |
| icon | `<Icon src size tint>` or `<Image>` for full-colour app icons | The host `Image` has no `tint`; `Icon` is the composed component that adds one. App icons are never clipped or masked. |
| hover / press | `onPointerEnter`, `onPointerLeave`, `onPointerDown`, `onPointerUp` + React state | There are no pseudo-classes. Press applies on pointer down; only the release eases. |
| keyboard focus | `useFocusable()` (`smoothium/ui`) + a 1px accent `border` | Show the ring only when `focusVisible` is true. |
| transition | `transition={tween(seconds, easing)}` or `spring({ duration, bounce })` | One motion for all props, or per prop: `{ default, transform, opacity }`. |
| entrance / exit | `initial`, `exit` | `initial` applies on mount only; `exit` on removal. |
| anchored scale | `originX`, `originY` (fractions of the node's size) | 1 = right/bottom edge. |
| output-safe area | `<Reserve output={name} top={bar} right={72} />` | Windows use `output.workArea`. |
| per-output chrome | one `<Screen output={name}>` per output | Never draw chrome in world space. |
| responsive | `useOutputs()` width/height, profile `theme.compact` | No media queries. |
| scroll | `onWheel` + offset state, or the SDK `ScrollView` | No `overflow: auto`. |
| modal scrim | full-output `Rect`, `fill={color.base}`, `opacity={0.48}` for a working modal; `0.7` for a consent or destructive confirmation | Two depths, one token. A working modal keeps the desktop legible through glass; a confirmation separates crisp content from the sheet underneath. |
| tooltip | SDK `<Tooltip>` (top/bottom only) or the rail's left-side tooltip primitive | Dock tooltips need `placement="left"`, which the SDK tooltip does not offer. |
| window chrome | `Window` `radius`, `border`, `shadow` | A window's border is drawn outside its box; it does not cut content. |

### 2.2 Not available here

Do not write any of these. The replacement is in the right column.

| Web/CSS idea | Status in Smoothium |
| --- | --- |
| CSS, stylesheets, `className`, specificity, `!important`, cascade | None. Props and `style` objects only. |
| CSS custom properties `var(--token)` | Import constants from `desktop/ui/tokens.ts`. |
| Pseudo-classes `:hover`, `:focus`, `:active`, `:disabled` | Pointer handlers + React state; `useFocusable().focusVisible`. |
| DOM: `document`, `querySelector`, `getBoundingClientRect`, ARIA attributes | No DOM and no accessibility tree. `ref` exposes `id`, `type`, `layout`; `onLayout` reports a box. |
| `backdrop-filter: blur(24px)` | `blur={24}` on a `Box`/`Rect`. |
| `box-shadow: 0 8px 24px #000a` | `shadow={{ color: "#000000A0", blur: 24, y: 8 }}`. |
| `border: 1px solid …` shorthand; `outline` | `border={{ width: 1, color }}`. |
| CSS gradients, `linear-gradient(...)` | `fill={{ from, to, angle }}` / `border={{ color: { from, to, angle } }}`. |
| `transform-origin: top right` | `originX={1} originY={0}`. |
| `z-index` | Render order. |
| `@media` queries | Measured `useOutputs()` size and `theme.compact`. |
| CSS grid, floats, inline flow of boxes | Flex only. |
| `overflow: auto`, native scrollbars | `onWheel` + offset, or `ScrollView`. |
| Animating `margin`, `padding` or `gap`; animating a container's `width`/`height` | Margin, padding and gap are not transitionable at all. `width`/`height` are, but Yoga reflows children only on commit, so a box that grows in the compositor leaves its children behind. Animate `transform`, `opacity` and paint colours; the workspace indicator's `x` is the single exception. |
| `layoutId` for every animation | The prop exists on nodes (shared-element handover), but this contract does not use it. The workspace pill is one rect moving in `x`. Use `layoutId` only for a genuine node replacement, with owner sign-off. |
| `filter: blur()` / CSS filter strings | `dim={0..1}` on `Window`/`Mirror`, or a filter shader. |
| HTML elements as chrome | `<Web>` renders a Chromium page inside a node; it is not a shell primitive. |

### 2.3 Verified API notes (do not relearn these the hard way)

- `border` on `Box`/`Rect` is a paint. It does **not** inset children. `borderWidth` is a separate Yoga layout prop; the desktop does not use it.
- A window's `border` is a frame drawn **outside** the box. With the 16px window gap this is safe; do not add padding to compensate.
- `originX`/`originY` are fractions of the node (0..1), and `popupReveal(originX, originY)` takes the same fractions. A 364px panel anchored at its right edge passes `1`, not `364`; `popupReveal(1, 0)` is the right-anchored panel.
- `fill`, `border.color` and `shadow.color` accept `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `"transparent"`, or `[r, g, b, a?]` in 0..1. An 8-digit hex is the normal way to set alpha.
- `Text.weight` accepts numbers (`400`, `500`, `600`) and `"normal"`/`"bold"`. `lineHeight` is a multiple of the font's own line height, not of the font size; tune the multiple, not the size, if lines measure loose.
- `maxLines` only ellipsizes when the text has a `width` (or when a Box gives it one). A `Text` on one line inside a row needs `width`/`maxWidth` and `flexShrink` set deliberately.
- Child nodes are transparent to input unless they or an ancestor have a handler or a `cursor`. Decorative children of a pressable do not block it, but a tooltip or hover badge must still be `interactive={false}` so it cannot re-enter its own parent.
- `Box`/`Rect`/`Image`/`Window`/`Mirror` take `blur`; `Group` and `Text` do not. A coloured panel that must blur is a `Box` or `Rect`.
- `Text` has no fill, border or shadow. Put a button's surface and focus ring on a `Box` (or `Rect`) and the label inside it.
- `transition` applies to `x`, `y`, `width`, `height`, `transform`, `opacity`, `radius`, `color` and to shader uniforms. Paint changes (fills, borders) follow the node's default motion; `transition.shaders` targets uniforms specifically.
- The desktop does **not** currently wrap its tree in `ThemeProvider`, so SDK `Slider` draws the SDK's light theme. The target supplies a dark theme built from the tokens (Section 10).

---

## 3. Tokens

All values live in **`desktop/ui/tokens.ts`**. Widgets import tokens; they never hardcode a hex, a radius, a duration or an off-grid number. The only value that arrives from outside is the accent from the profile. `tokens.ts` exports `color`, `space`, `radius`, `type`, `icons`, `motion`, `elevation`, `border` (the gradient rim), `blur`, `glassFill` and `dock`; `motion.ts` exports the named motions and `popupReveal()`.

```ts
// Shape of tokens.ts; names are the contract, not this snippet verbatim.
export const color = { base: "#0B0D12", glass: "#12151CAD", matte: "#12151C", … };
export const space = { hairline: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { micro: 6, control: 8, container: 12, panel: 20, rail: 14, pill: 999 };
export const type = { micro: { size: 11, weight: 500, lineHeight: 1.2 }, … };
```

### 3.1 Colour

| Token | Value | Use |
| --- | --- | --- |
| `base` | `#0B0D12` | Output ground; modal scrim at 48% behind a working sheet and 70% behind a consent or destructive confirmation. |
| `glass` | `#12151CAD` | Bar, dock rail, popovers (68% opaque). |
| `matte` | `#12151C` | Performance fallback, Switchboard, tooltips, banners over live content. |
| `surface` | `#FFFFFF0D` | Cards, rows, tracks inside a surface. |
| `surfaceHover` | `#FFFFFF1A` | Hover fill. |
| `surfacePressed` | `#FFFFFF26` | Pressed fill and the neutral body of an active toggle. |
| `border` | `#FFFFFF1F` | Flat 1px edge for non-floating controls and fallbacks. |
| `borderSubtle` | `#FFFFFF12` | Hairlines, dividers, separators, input edges. |
| `text` | `#FFFFFFEB` | Primary text and icons. Never pure white. |
| `textSecondary` | `#FFFFFF9E` | Secondary labels, inactive titles, metadata. |
| `textMuted` | `#FFFFFF61` | Non-essential hints, disabled glyphs, dividers. Not body text. |
| `onAccent` | `#14161C` | Text/icons on a solid semantic fill (danger, rare accent). |
| `danger` | `#F7768E` | Destructive, recording, stop sharing. |
| `success` | `#9ECE6A` | Connected, on. |
| `warning` | `#E0AF68` | Degraded, low battery. |
| `accent` | profile, currently `#E5A50A` | Focus and selection rims, the workspace thumb, the running dot, a small active icon. |
| `edge` | `{ width: 1, color: { from: "#FFFFFF33", to: "#FFFFFF0A", angle: 90 } }` | The gradient rim on floating glass, bar, rail and popovers. Exported by `tokens.ts` as `border`; the flat colour is `color.border`. |

Accent is not a token literal; `tokens.ts` derives it from the profile at startup and exposes `color.accent`. Do not use a second accent hue anywhere.

Angle convention for paints and the rim: `0` runs left to right, `90` runs top to bottom. With `from` bright and `to` dark at `90`, the top edge catches the light and the bottom falls away. If the gradient reads too flat, add a 1px top highlight line inset by the panel radius (`20`) in `#FFFFFF33`; do not square off the corners. In code the rim is `tokens.border`; the flat colour is `tokens.color.border`.

Chrome never hardcodes a colour. The only non-token paints allowed are **content previews**: the actual accent swatch beside an editable `#RRGGBB` value, a wallpaper or theme preview, or a user-supplied colour shown as data. A preview never becomes the fill, rim or label colour of its row or control.

### 3.2 Spacing

`2, 4, 8, 12, 16, 24, 32` px. The grid is 4px, and the outer margin is always 16. `2` is allowed only for a hairline or a 2px optical inset, never for padding or a gap. Do not choose 5, 10, 13, 20 or 28 for padding or gaps. Values such as 6 (dot, rail inset), 14 (workspace hit width), 18 (workspace pitch), 20 (panel radius), 28 (workspace track height) and 44 (dock cell) are fixed dimensions, not spacing; use them only where the component spec names them.

### 3.3 Radii

| Token | Value | Use |
| --- | --- | --- |
| `micro` | 6 | Tooltips, shortcut badges, micro rows. |
| `control` | 8 | Buttons, rows, inputs, grid tiles, inner controls of a panel. |
| `container` | 12 | Cards, overview cards, window frames. |
| `panel` | 20 | Popovers, dialogs, dock previews, notification banners, Switchboard. |
| `rail` | 14 | The dock rail only. |
| `pill` | 999 | Pills, toggles, workspace track and thumb, circular hit areas. |

Concentric rule for every popover: outer radius 20, padding 12, inner controls radius 8. Use `inner = outer − padding`; clamp to 6 only for a child that is inset by more than the inner radius (a preview inside an 8px-padded row is 6). Do not choose a 12 or 14 for a popover because a child looked too round.

### 3.4 Type

Fonts are configurable (Section 3.8). Current candidate defaults: **Inter** for interface, **JetBrains Mono** for telemetry and numbers. Both were installed as user fonts; the choice is not final.

| Role | Size / weight | Line height | Use |
| --- | --- | --- | --- |
| micro | 11 / 500 | 1.2 | Shortcut badges, weekday headers, counts, battery percent. |
| caption | 12 / 500 | 1.2 | Bar modules, timestamps, dense metadata, workspace labels. |
| body | 13 / 400 | 1.2 | Notification bodies, list rows, dialog copy. |
| label | 13 / 500 | 1.2 | Buttons, menu items, tray labels. |
| title | 15 / 600 | 1.2 | Popover headers, notification titles, card headers. |
| header | 18 / 600 | 1.2 | Dialog titles, Displays heading. |

Rules:

- Interface text uses `theme.uiFont`; the clock, telemetry, timestamps, counts, percentages and shortcut hints use `theme.monoFont`.
- Numeric readouts are monospace, which is how this stack gets tabular figures. There is no `font-variant-numeric` prop; do not claim `tnum` support.
- Never pure `#FFFFFF`. Primary text is `text`.
- Body text is 13px minimum. 11px is for non-essential micro-labels only.

### 3.5 Icons

| Token | Size | Use |
| --- | --- | --- |
| `tray` | 16 | Bar status icons, Quick Settings trigger, inline badges. |
| `control` | 18 | Popover rows, notification controls, clipboard actions. |
| `action` | 20 | Destructive actions, larger row affordances, Trash. |
| `dock` | 32 | Dock app icons (24 when `dock.iconSize = 24`). |
| `launcher` | 24 | Show Apps, launcher tiles, Overview fallback glyphs. |

Use one icon family per surface: Adwaita symbolic SVGs tinted with `text` for controls, full-colour application icons for apps. Never mix filled cartoon icons with outline glyphs in one surface.

**Never mask an app icon.** Do not clip it with a radius, add a coloured plate behind it, or recolour it with a tint shader. The silhouette is the identity. `fit="contain"` scales it inside the cell; nothing else touches it. Launcher and action symbols may use the symbolic set; application icons may not.

### 3.6 Elevation

| Token | Value | Use |
| --- | --- | --- |
| `shadow.popup` | `{ color: "#000000A0", blur: 24, y: 8 }` | Popovers, dialogs, dock previews. |
| `shadow.rail` | `{ color: "#00000066", blur: 24, y: 6 }` | Dock rail. |
| `shadow.window` | `{ color: "#00000059", blur: 25, y: 6 }` | Windows and large cards. |

The top bar has no shadow. A tooltip has no shadow (matte fill + 1px border is enough).

### 3.7 Motion and blur

| Token | Value | Use |
| --- | --- | --- |
| `motion.instant` | `tween(0.08, snappy)` | Hover fills, release after press, focus ring. |
| `motion.fast` | `tween(0.15, snappy)` | Tooltips, dock hover, hover fills at the slower end. |
| `motion.normal` | `tween(0.22, snappy)` | Workspace strip slide, banner entrance. |
| `motion.pill` | `spring({ duration: 0.26, bounce: 0.12 })` | Workspace thumb. |
| `motion.pop` | `spring({ duration: 0.30, bounce: 0.18 })` | Popover/dialog reveal. |
| `motion.exit` | `tween(0.15, exitCurve)` | Anything leaving. |
| `snappy` | `[0.22, 1, 0.36, 1]` | Default cubic-bezier. |
| `exitCurve` | `[0.4, 0, 1, 1]` | Exits. |
| `blur` | `24` | Glass radius. `0` when matte. |

All durations are seconds because `tween`/`spring` take seconds. `tokens.ts` is the source of these numbers; `motion.ts` names them and adds `popupReveal(originX, originY)`: a 6px lift, a 3% scale from the anchor, opacity 0 → 1, on `motion.pop`. There is deliberately no stagger in it.

### 3.8 Configurable knobs

These are profile values in `~/.config/smoothium/desktop.json`, surfaced by `desktop-config` and read in `desktop/settings.ts`.

| Key | Default | Meaning |
| --- | --- | --- |
| `theme.accent` | current GNOME accent, `#E5A50A` yellow | The single accent hue. |
| `theme.glass` | `true` | Real backdrop blur on bar, rail and popovers. `false` switches them to `matte` and `blur = 0`. |
| `theme.uiFont` | `"Inter"` (fallback `Cantarell`) | Interface family; the token builds the fallback chain. |
| `theme.monoFont` | `"JetBrains Mono"` (fallback `FiraCode Nerd Font Mono`) | Telemetry family. |
| `theme.reduceMotion` | `false` | Collapses every motion to a jump (or an 80ms opacity where a cut would lose context). |
| `dock.iconSize` | `32` (range 16–48) | Rendered app-icon size. `24` is the GNOME-imported alternative. It does **not** change the rail, cell, pitch or reserve. |
| `theme.compact` | `false` | Bar height 32 → 28. |

`desktop-config` now carries `theme.glass`, `theme.uiFont`, `theme.monoFont` and `theme.reduceMotion`. `theme.radius` and `theme.slideMs` are legacy: radius is pinned to 12 by this contract, slideMs remains the workspace-switch duration and `0` is the reduced-motion signal. The old opacity keys (`dock.opacity`, `panel.opacity`, `panel.indicatorOpacity`) and `panel.opaqueMaximized` are migration debt: they do not alter the frozen glass/matte values. If `panel.opaqueMaximized` survives, it switches the bar to `matte`, never to a new colour.

### 3.9 Final finesse rules (material)

Glass is 68% (`#12151CAD`). Verify text against a white wallpaper, not only against `base`: `text` over glass-on-white is about 5.6:1 and passes, but `textSecondary` is about 3.5:1 and fails. On a bright wallpaper raise secondary body text to `text`, or switch that surface to `matte`. The token test must composite the glass over `#FFFFFF` as well as over `base`.

The rim is a paint, not a CSS border: the edge is 1px `#FFFFFF33 → #FFFFFF0A` at 90° (top to bottom), exported as `tokens.border`. Floating surfaces, the bar, popovers and windows use it; a focused window replaces it with the accent. If the renderer's gradient is too subtle, add a 1px top highlight inset by the panel radius, as described in 3.1; never thicken the rim.

| | Do | Don't |
| --- | --- | --- |
| Accent | 1px accent rim on focus, selection and the focused window; the 3×16 navigation marker; the 16×6 workspace thumb; the 4px running dot; an active toggle's thumb; an accent icon on an active control; Form's 25% active-item wash; a swatch previewing user data. | A solid or opaque accent fill on a tile, row, tab, primary button or panel; accent as a hover fill; accent body, label, section-heading or navigation text; a second accent hue. A Lens primary action is `surfacePressed` + 1px accent rim + `text` label; a Form primary action uses the same rim over a 25% accent wash on the neutral surface. Never raise that wash above 25% — it is a tint, not a plate. |
| Icons | Full-colour application icons with their own silhouette; `fit="contain"`; symbolic Adwaita only for launchers, actions and status. | Any radius/clip mask on an app icon; a coloured plate behind it; a tint shader over it; substituting a symbolic glyph for an application icon. |

Never describe glass as free. Profile it on the integrated GPU before making the claim: `SMOOTHIUM_FRAME_LOG=1`, glass on and off, p95 frame time and compositor CPU. Matte is the fallback, at the same geometry.

---

## 4. Layout grammar

### 4.1 Order of preference

1. `Box` with flex: `flexDirection`, `gap`, `padding`, `justifyContent`, `alignItems`, `flexGrow`, `width`, `height`, `minWidth`, `maxWidth`.
2. `Group` for a transform or a clip around a subtree.
3. `x`/`y` for `Screen` children. `Screen` has no layout, so chrome geometry is explicit.
4. `position="absolute"` + `x`/`y` inside a Box **only** for the workspace indicator and similar overlays. Never for ordinary composition.
5. Percentages (`"100%"`) inside a Box where they remove a magic number; otherwise explicit pixel sizes from tokens.

### 4.2 Screen zones

```
0                                                         width
┌──────────────────────────────────────────────────────────────┐
│ top bar: 32 (28 compact), paddingX 12, 3 slots               │  y 0
├──────────────────────────────────────────────────────────────┤  16px margin
│                                                              │
│ work area: windows, 16px outer and inner gaps          ┌────┐│
│                                                        │rail││  56 wide
│                                                        │56  ││  16 from right edge
│                                                        └────┘│
└──────────────────────────────────────────────────────────────┘
```

- Bar: full output width, height `theme.compact ? 28 : 32`, `paddingX={12}`, `radius={0}`.
- Rail: width 56, `x = output.width − 72`, `y = bar + 16`, `height = output.height − bar − 32`, `radius={14}`. That is a 56px rail with 16px from the screen edge on the right, top and bottom.
- Reserve: `top={bar}` on every output that draws the bar; `right={72}` (16 edge margin + 56 rail) on the primary output while the rail is shown, otherwise `right={0}`.
- Windows: `output.workArea`, with the 16px outer gap kept inside it. The work area ends at the rail's left edge, so the visible gap between a window edge and the rail is exactly one 16px margin.
- One margin everywhere: 16 from the bar to the rail, 16 from the bar to a window, 16 from a window to the rail, 16 from a window to the screen edge, 16 from the rail to the screen edge, 16 from a popover to the rail, 16 from a popover to the bar.
- Fullscreen: omit the `Reserve` and hide the bar and rail so the window covers the output. Maximized keeps the reserve and the chrome.
- No window may be placed under the rail. Clamp a dragged window's box to the work area on drop.

### 4.3 Bar slots

Three regions in one `Box flexDirection="row" alignItems="center" paddingX={12}`:

- Left: `Box` `flexGrow={1} flexBasis={0} minWidth={0} gap={8}` — Activities, workspace pill, active app name.
- Center: `Box` `flexGrow={0}` — clock, centred by the equal side boxes.
- Right: `Box` `flexGrow={1} flexBasis={0} minWidth={0} justifyContent="flex-end" gap={8}` — tray icons, Quick Settings trigger.

`flexBasis={0}` on both side boxes keeps the clock optically centred even when tray content is wider than the left group. Do not absolutely position the clock.

### 4.4 Popup anchoring

- Popups are children of the output's `Screen`, painted above the bar and windows.
- Vertical: popups anchored to the bar use `y = bar + 16`; dock previews are clamped to the rail's vertical span instead.
- Quick Settings: its right edge is the rail's left edge minus 16 on the primary output (`x = output.width − 72 − 16 − 364 = output.width − 452`); on a secondary output, or with the rail hidden, it keeps a 16px screen margin (`x = output.width − 16 − 364 = output.width − 380`). It never zero-gaps the rail.
- Calendar: centred on the clock; `x = output.width / 2 − 160` (clock is centred by 4.3).
- Centred popups (notifications, clipboard, Displays, Share): `x = (output.width − width) / 2`, `y = bar + 16`. Switchboard centres on both axes because it is a switcher, not a bar popup.
- Dock previews: right edge at the rail's left edge minus 16; `x = output.width − 72 − 16 − 300 = output.width − 388`; `y` clamped to `[bar + 16, output.height − height − 16]`.
- Tooltips: right edge at the rail's left edge minus 16, vertically centred on the cell.
- Widths are contract; heights come from flex content. Do not hardcode a popover height. A scrolling region gets `maxHeight` and wheel handling.
- Clamp `x` to `[16, output.width − 16 − width]` so a popup never runs off-screen. When that range is empty, pin `x = 16` and let the popup shrink to the available width.
- Record a trigger's box with `onLayout` only when its position is not derivable from the bar geometry; prefer the formulas above.

### 4.5 Multi-monitor

- Every enabled output draws a full top bar with the same slots. The bar and its popovers are rendered per output; the clipboard/bell tray is a single Services layer that follows the chrome output (the output whose popover is open), falling back to the active output.
- The dock rail exists on the primary output only.
- Windows, workspaces and the active workspace are shared across outputs; workspace switching moves all outputs together (GNOME baseline).
- A popup opens on the output whose trigger was used: a click records that output as the chrome output, and the popup never opens on another one. Quick Settings and Calendar therefore follow the bar they were clicked on.
- Overview opens on the output under the pointer (the last output the pointer entered), falling back to the focused output. Switchboard opens on the focused output. The clipboard/bell tray, notification popups and Displays follow the chrome output; the Share picker opens on the primary output until a share request carries an output.
- `Print` captures the output under the pointer to `$XDG_PICTURES_DIR/Screenshots/Smoothium-<timestamp>.png` and copies the PNG to the clipboard; it notifies on success or failure.
- Each output's `Reserve` is its own; never reserve globally.

### 4.6 Rounding and nesting

Apply the concentric rule from 3.3. A popover is 20 outside and 12 padding, so its rows and buttons are 8 and a preview inside an 8px-padded row is 6. A window frame is 12; an overview card is 12 with 8 padding, so its preview is 6.

### 4.7 Final finesse rules (geometry)

- One margin: 16px between every pair of large things. The bar/rail gap, the window/rail gap, the popover/rail gap, the popover/bar gap and the screen edge all measure 16. Do not add a second inset "for breathing room". The bar's own horizontal padding remains 12; the 16 is between surfaces, not inside the bar.
- The rail is at `x = W − 72`, `y = bar + 16`, `height = H − bar − 32`; it is 56 wide with 16 to the screen edge. The 72 reserve ends at its left edge; windows keep their 16px inset, which produces the visible gap.
- Popovers to the right of the screen align their right edge to `rail.left − 16`. Quick Settings and dock previews both obey this; neither touches the rail.
- Dock cell is 44×44 with the 32px icon at `x = 6, y = 4` and the 4×4 running dot at `x = 20, y = 39`. The icon may scale to 1.06 about the cell centre; the scaled bottom stays above 37, so it never reaches the dot. Never scale the cell or the dot.
- The workspace track is one hit surface, `18n + 4` wide and 28 high: 4px end padding, 14px cells, 4px gaps, pitch 18. The pointer's local x maps to `clamp(floor((x − 4) / 18), 0, n − 1)`; the end padding selects the nearest end workspace. Do not add per-cell handlers.
- Popovers are 20/12/8: radius 20, padding 12, inner controls 8. The same rule applies to Quick Settings, Calendar, notifications, clipboard, Displays, dock previews, the Share picker and Switchboard.

### 4.8 Settings composition: navigate, then edit

Desktop Settings is the reference composition for every multi-domain management sheet. Its choices are rules, not a one-off layout.

- **Navigation over tabs or one long form.** A vertical sidebar lists the top-level domains (Appearance, Panel & Dock, Tiling, Switcher, Session, Plugins), each with a symbolic icon and a visible name. One click changes domain; header, sidebar and footer stay fixed and only the body scrolls. Top-level tabs stop scaling at a few peers and push the real map into a second layer, while one long sheet hides the boundaries between domains. Use tabs only for two or three local views inside one domain, never as the primary map of settings.
- **One header, one body, one footer.** The page heading names the current domain at 18/600 `text`. Section headings inside the body are 15/600 `text` — never accent, never a badge. The footer owns the commit action and a single live status line: unsaved state, busy state or validation error.
- **Rows are a grammar, not cards.** Pair one sentence-case label, describing what will change rather than the stored key, with one control. Optional explanation is a `caption` line under the label, never a hover-only info icon. Rows sit on a 52px pitch. Lens draws each row as an independent 48-high `radius.container` block and leaves 4px of air around it. Form draws the whole group on one `radius.container` surface with inset `borderSubtle` hairlines. Controls inside rows stay 32 high at `radius.control`. Do not nest cards inside cards.
- **The control matches the value.** A boolean is a toggle; two to five short exclusive alternatives are visible segmented buttons on the row; a bounded number is a − monospace readout + stepper; a colour is a real swatch beside its `#RRGGBB` monospace field; free text is an inline native `TextField`. Do not make a row cycle on click to hide its alternatives, do not make a slider the only way to set an exact number, and do not open another window or system dialog for a value that fits in the row. Steppers stop at the schema bounds; typed values are parsed at commit.
- **Inline editing, not prompt stacks.** Clicking a text or number value focuses the value in place. Install-from-folder is an inline field in the sheet, not a file dialog. Invalid input reports its error in the footer with `warning` plus words; focus remains in the sheet and nothing is written.
- **Two commit models, never mixed on one page.** Profile fields are a draft: changes may preview dependent values such as panel fit, the footer shows `Unsaved changes`, `Reset…` asks for confirmation, and Save validates the whole profile as one atomic write before closing. The validator is authoritative and the sheet renders from its schema; values not exposed by the schema must survive unchanged. Plugin operations are commands: switches apply immediately, text commits with Enter, busy work reads `Working…` and disables conflicting controls. An immediate-action page has Refresh, not Save.
- **Accent locates; text names.** The active sidebar item uses a neutral fill plus a 3×16 accent marker in Lens, and Form's 25% active-item wash; its label stays `text`. Page titles, section headings, navigation titles and action labels never use accent colour. Selected controls never become an opaque accent slab. A selected toggle is a neutral body plus rim and thumb (Form tints the body at 25%); the thumb's position and, for plugin availability, a status word (`Enabled`, `Inactive`, `Disabled`) carry the state, so colour is not the only cue.
- **Risk and security are a second layer.** Permissions are visible literal text, not badges or an info icon. Trusting native code or restoring defaults opens a nested confirmation above the current sheet: a second 70% `base` scrim, an opaque `matte` card at `radius.container`, the plugin name or consequence as the heading, and Cancel beside the consequence action. A control that opens a confirmation ends in an ellipsis (`Reset…`); the confirming action states what it does (`Restore defaults`, `Trust and enable`). The confirmation owns focus, and Escape cancels only it.
- **Capture reads the presented scene.** A screenshot overlay captures the compositor frame without dismissing or mutating sheets underneath. Cancelling a region overlay returns to the same page and unsaved draft. This is why shell preferences are native scene nodes (Section 1) and why an overlay must never clear global popup state to get a clean picture.

---

## 5. Component specifications

Widths in this section are implementation-current, not owner-frozen; only the 20/12/8 radius/padding rule and the one-margin geometry are frozen.

### 5.1 Shared recipes

**Chrome surface** (`bar`, rail, popover): `fill={glassFill}` and `blur={24}` when `theme.glass`, otherwise `matte` with no `blur`; the gradient rim (`tokens.border`, called the edge here); the elevation for its class. The bar is the exception: radius 0, no shadow, and a 1px bottom hairline instead of a full rim (Section 5.2).

**Card/row inside a surface**: `fill={surface}` at rest, `surfaceHover` under the pointer, `surfacePressed` while pressed and for the body of an active toggle; radius 8; 8px or 12px padding; no border unless selected (then a 1px `accent` rim). Active states use the rim and, where an icon exists, an accent icon; Form adds a 25% accent wash over the neutral fill (Section 3.9). Never use an opaque accent fill or accent label text.

**Icon button**: 28×28 hit area, radius 6, 16px icon (18 inside popovers), centred; no fill at rest, `surfaceHover` on hover, `surfacePressed` pressed; active = `surface` + 1px `accent` rim + `accent` icon. The pressed fill applies on pointer down with `instant`; the release eases in 80ms.

### 5.2 Top bar

| Property | Value |
| --- | --- |
| Size | Full width × 32 (28 compact) |
| Surface | Chrome surface, radius 0, no shadow; 1px bottom hairline `borderSubtle` as a separate 1px `Rect` (a `border` would draw a frame on all four edges) |
| Padding | 12 horizontal; 0 vertical |
| Left slot | Activities text button, 8px gap, workspace pill, 8px gap, active app name |
| Centre slot | Clock |
| Right slot | Tray icon buttons, 8px gaps, Quick Settings trigger |
| Active app name | 12/500 `textSecondary`, `maxLines={1}`, `maxWidth={220}`; hidden when compact or when no window is focused |
| Terminal | **No terminal button in the bar.** Terminal launches with `Super+Enter` and from its dock entry. |

States: the bar is never interactive as a whole. Each child owns its hover/focus. In fullscreen the bar is not rendered.

### 5.3 Activities button

| Property | Value |
| --- | --- |
| Label | "Activities", 12/500 `text` |
| Size | Height 28, `paddingX={8}`, radius 6 |
| Hover / pressed | `surfaceHover` / `surfacePressed`; hover 80ms, press applies on pointer down with no ramp and eases out on release |
| Activation | Click opens the Overview; `Super` tap toggles it |
| Focus | 1px `accent` border on keyboard focus |

### 5.4 Workspace segmented pill

One control, not loose dots. The active workspace is a 16×6 accent pill that slides.

| Property | Value |
| --- | --- |
| Track | Height 28, width `18n + 4`, radius 999, `fill={surface}`, `paddingX={4}`, `gap={4}` |
| Dot | 6×6, radius 3, `fill={surfacePressed}` |
| Pitch | 18 (14px hit cell + 4px gap) |
| Indicator | 16×6, radius 3, `fill={accent}`, `position="absolute"`, `y={11}`, `x={3 + 18 * index}` |
| Hit surface | The whole track is one hit surface. `index = clamp(floor((localX − 4) / 18), 0, n − 1)`; the 4px end padding selects the nearest end workspace. No per-cell handlers. |
| Motion | `x` with `motion.pill`; dots never animate |
| Click | Any point of the track switches to the nearest workspace; clicking the active workspace while Activities is hidden opens the Overview |
| Focus | 1px accent rim around the track on keyboard focus; Left/Right or Super+PageUp/PageDown move |
| Overflow | Dynamic workspaces; when the track would exceed the left slot's available width, shorten the active app name first. Do not compress the dot pitch, wrap, or scroll the bar. |

The whole control must remain a single row. The indicator is always one rect that moves; do not fade individual active dots in and out.

### 5.5 Clock

| Property | Value |
| --- | --- |
| Type | 12/500 `theme.monoFont`, `text` |
| Hit area | 88×28, radius 6 |
| Hover | `surfaceHover`, 80ms |
| Content | Weekday/date per profile, `HH:MM` or 12-hour; fixed minimum width so digits do not shift the centre |
| Click | Toggles the Calendar popup |
| Focus | 1px accent border |

### 5.6 Tray and status buttons

| Property | Value |
| --- | --- |
| Icon | 16 `text`, symbolic |
| Hit area | 28×28, radius 6 |
| Gap | 8 between buttons |
| Hover / pressed | `surfaceHover` / `surfacePressed` |
| Order | Network, Bluetooth (when present), Volume, Battery, battery percent (11/500 mono, `textSecondary`), then the Quick Settings trigger |
| Disabled | `opacity={0.4}`, no handlers, `cursor="default"` |
| Focus | 1px accent border; Enter/Space activates |

The Quick Settings trigger is the last 28×28 button: a 16px chevron-down. Clicking any status icon may still open Quick Settings for compatibility, but the trigger is the canonical target.

### 5.7 Quick Settings popup

| Property | Value |
| --- | --- |
| Size | 364 wide; height content-driven |
| Position | `x = output.width − 452` on the primary with the rail (rail left − 16 − 364), `x = output.width − 380` on a secondary output or with the rail hidden; `y = bar + 16` |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 340 |
| Structure | Header (title + Lock + Settings), 12 gap, volume/brightness rows, 12 gap, Wi-Fi/Bluetooth tiles, full-width rows, media block, Log Out |
| Header | Title 15/600 `text`; Lock/Settings buttons 28 high, 12/500, radius 8, `surface` |
| Slider row | Label 88 wide (13/500), `Slider` width 196, value 40 wide (11/500 mono, right aligned); row height 32 |
| Tile | 164×56, radius 8, `surface`; active `fill={surfacePressed}` + 1px `accent` rim, icon `accent`, label `text`; icon 18, label 12/500 |
| Full-width row | 340×36, radius 8, 13/400 `text`, `surface` |
| Separator | 1px `borderSubtle`, full content width, 12px vertical margin |
| Motion | `popupReveal(1, 0)`; the panel arrives as one object. **No row stagger.** |
| Dismiss | Click outside, Escape, or Super+S |

Do not give the popup a fixed height; the existing service-dependent rows (power profile, media, Bluetooth battery) make it variable.

### 5.8 Calendar popup

| Property | Value |
| --- | --- |
| Size | 312 wide; height content-driven |
| Position | `x = output.width / 2 − 156`, `y = bar + 16` |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 288 |
| Month header | Month + year 15/600 `text`; ‹ › icon buttons 28×28 at the edges; clicking the title returns to the current month |
| Weekday row | 11/500 `textMuted`, 32-wide columns with 4px gaps (248 wide), centred in the 288 content width |
| Day cell | 32×32, radius 8, 12/500; grid 7 × 32 with 4px gaps (248 wide), centred in 288 |
| Today | `surfaceHover` + 1px `accent` rim, `text` day text |
| Selected | `surfacePressed` + 1px `accent` rim, `text`; no solid accent fill |
| Other month | `textMuted` |
| Footer | 12/24-hour toggle, full-width 288×36 row, radius 8, `surface` |
| Motion | `popupReveal(0.5, 0)`; origin top-centre |

Day cells are 32×32, which meets the 28px minimum.

### 5.9 Notification banners

| Property | Value |
| --- | --- |
| Width | 360 |
| Surface | `matte` (banners sit over arbitrary live content and must not re-blur every frame), radius 20, `shadow.popup` |
| Padding | 12 |
| Position | Top-centre under the bar (`y = bar + 16`) by default; right-aligned with its right edge at `rail.left − 16` on the primary, otherwise `output.width − 16`, when the profile's `session.notificationsRight` is set |
| App + time | 11/500 `textMuted`; time in mono |
| Title | 13/500 `text`, `maxLines={1}` |
| Body | 13/400 `textSecondary`, `maxLines={2}` |
| Actions | Up to 2, height 28, radius 8, `surface`, 12/500 |
| Close | 28×28 icon button, top-right |
| Stack | Max 3 visible; further notices collapse into the notifications popup count |
| Motion | Enter: 220ms, `translate(0, -8)` + opacity; exit: 150ms exit curve; no stagger |

### 5.9a Desktop Settings sheet

Composition and control rules live in Section 4.8. This is the concrete recipe for `desktop/shell/Settings.tsx`; it is the reference for new management sheets.

| Property | Value |
| --- | --- |
| Surface | Centred working modal, at most 800×640 and always inside `output − 32`; `radius.panel` (20), `glassFill` + `blur`, rim `border`, `shadow.popup`; outer scrim `fill={base} opacity={0.48}` |
| Navigation | Full-height 196px sidebar filled `surface` with a 1px `borderSubtle` divider. Title "Desktop Settings" 15/600 `text`; below it six icon+label destinations with 40px targets. Active item = neutral `surfacePressed` + 3×16 `accent` marker; Form uses its 25% active-item wash. The sheet collapses the sidebar to a 64px icon rail below 680px of sheet width; the page heading keeps the location named. |
| Header | Current page name 18/600 `text`; Close is a 32×32 icon-only control at the top right. |
| Body | Only the body scrolls between the fixed sidebar and footer. Section headings 15/600 `text`; rows on a 52px pitch. |
| Row | Label 13/500 `text`; optional detail 12/500 `textSecondary` beneath it. Control 32 high, `radius.control` (8), `surface` at rest, `surfaceHover` under pointer, `surfacePressed` pressed, 1px `accent` rim on keyboard focus or selection. |
| Choices | Two to five short exclusive options are all visible as 32-high segmented buttons; the selected one keeps `text`, a 1px `accent` rim and either neutral `surfacePressed` (Lens) or a 25% accent wash (Form). No cycling field. |
| Numeric readout | `theme.monoFont`, 13/500 `text`, between adjacent 32×32 − and + buttons; the value itself is an inline `TextField`. |
| Toggle | 46×26 pill, `radius.pill`; neutral body is `surfacePressed` in Lens, the on state adds a 1px `accent` rim and a small `accent` thumb. Form also tints the body by 25%. |
| Text and colour | Inline native `TextField` at 32 high with 1px `borderSubtle`, `surface` and the shared fill transition; text uses `type.label`, code/list values use `type.mono`. A colour row shows a 24px swatch of the current value before the monospace hex field. |
| Group | Lens: independent 48-high `radius.container` rows with 4px air. Form: one `radius.container` `surface` group per section with aligned rows and 16px-inset `borderSubtle` hairlines. Controls stay `radius.control`. |
| Footer | Divider, 12/500 status line (`textSecondary`; `warning` for errors) and one 32-high commit set: `Reset…` + `Save` on the profile page, `Refresh` on Plugins. Profile status names `Unsaved changes`; live commands read `Working…` while busy. |
| Confirmation | Nested over the sheet: full-sheet `base` at 70% scrim, opaque `matte` card at `radius.container` with `radius` border, heading 15/600, body 13/400 `textSecondary`, Cancel and the consequence action at 32 high. |
| Motion | `popupReveal(0.5, 0.5)`; hover fill eases at 80–150ms, press is instant with scale 0.97, release eases; `theme.reduceMotion` collapses all of it to instant. |
| Keyboard | `FocusScope` trap; Tab reaches every control in visual order; Enter/Space activates, Enter commits text; Escape cancels the topmost confirmation or closes the sheet. Never register a global Escape shortcut ahead of the sheet's focus trap or a capture overlay's grab. |

No solid-accent tabs, buttons or selected rows. The sidebar's 3px marker is a locator, not a fill; a plugin's permissions string is text, not decoration. The profile tool owns the field schema and validation; the sheet only renders it and must preserve every profile value it does not expose. Plugin commands and profile drafts never share a Save button.

### 5.10 Notifications popup

| Property | Value |
| --- | --- |
| Width | 384 |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 360 |
| Header | "Notifications" 15/600; "Clear all" 12/500 `textSecondary` |
| Do Not Disturb | Full-width 360×36 toggle row, radius 8, `surface`; on = `surfacePressed` + 1px `accent` rim, `text` label |
| Row | 360 × 56, radius 8, `surface`; title 13/500, body 13/400 `textSecondary` 1 line, time 11/500 mono |
| Hover | `surfaceHover` |
| Scroll | Wheel over the list; max height `output.workArea.height − 32` |
| Motion | `popupReveal(0.5, 0)`; exit `motion.exit` |
| Empty | 13/400 `textMuted`, centred, "No notifications" |

### 5.11 Clipboard popup

| Property | Value |
| --- | --- |
| Width | 520; max height 60% of the work area |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 496 |
| Search | 496×32, radius 8, `surface`, 1px `borderSubtle`; focused = 1px `accent`; 13/400 |
| Row | 496×44, radius 8, `surface`, 13/400 `text`, `maxLines={2}`, 8px gap |
| Selected | `surfacePressed` + 1px `accent` rim; Enter copies |
| Actions | "Clear history" 12/500 `textSecondary`; single-line hint above the list when empty |
| Keyboard | Type filters, Up/Down move, Enter copies and closes, Escape closes |
| Scroll | Wheel; keep the selected row visible |
| Motion | `popupReveal(0.5, 0)`; exit `motion.exit` |

### 5.12 Displays panel

| Property | Value |
| --- | --- |
| Width | 620 (never wider than `output.width − 32`) |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 596 |
| Header | "Displays" 18/600, subtitle 12/400 `textSecondary` |
| Output row | 596×96, radius 8, `surface`; primary row uses `surfaceHover` and a 1px `accent` rim |
| Output title | 15/600 `text`, the mode line 12/400 `textSecondary` in mono for the numbers |
| Controls | 28-high buttons, radius 8, 12/500; active `surfacePressed` + 1px `accent` rim, `text`; disabled `opacity={0.4}` |
| Footer | Identify / Done, 28 high, 16px gap from the last row |
| Motion | `popupReveal(0.5, 0)`, origin top-centre |

Width 620 is the implementation-current value (clamped to `output.width − 32`), not an owner-frozen constant.

### 5.13 Share picker

| Property | Value |
| --- | --- |
| Scrim | Full output, `fill={base}`, `opacity={0.7}` |
| Width | 492 (or `output.width − 32`), height content-driven |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 468 |
| Title | 18/600 `text`; requester line 13/400 `textSecondary` |
| Source row | 468×40, radius 8, `surface`; selected `surfacePressed` + 1px `accent` rim; label 13/400 `maxLines={1}` |
| Buttons | Cancel / Share, 96×32, radius 8; Cancel `surface`, Share `surfacePressed` + 1px `accent` rim + `text`; disabled Share `opacity={0.4}` |
| Keyboard | Up/Down, Enter shares, Escape cancels |
| Running share | 220×32 pill at top-centre, radius 999, `danger` fill, 12/500 `onAccent` text; click stops all |
| Motion | `popupReveal(0.5, 0.5)`; exit `motion.exit` |

### 5.14 Dock rail

| Property | Value |
| --- | --- |
| Rail | 56 wide, `x = output.width − 72`, `y = bar + 16`, `height = output.height − bar − 32`, radius 14 |
| Surface | Chrome surface, `shadow.rail` |
| Inner inset | 6 horizontal (44-wide cells centred) |
| Cell | 44×44, radius 8, step 48 |
| App icon | 32 (or `dock.iconSize`), placed at `x=6, y=4`; full colour; `fit="contain"`; **no radius, clip or mask** |
| Running dot | 4×4, radius 2, placed at cell `x=20, y=39` (centre 22, 41); `textSecondary` while running, `accent` when the app holds the focused window; absent when not running |
| Hover | Cell `surfaceHover`; the icon scales to 1.06 about the cell centre with `motion.fast` (150ms). The scaled icon bottom stays above 37, clear of the dot at 39; the dot never scales. Tooltip after 400ms |
| Pressed | `surfacePressed` on pointer down; scale 0.97 with no ramp, easing out on release |
| Selected/popup open | Cell `surface`; previews open to the left |
| Order | Show Apps at the top; Trash at the bottom; pinned and running apps in between |
| Apps cell | 44×44 at `y = 8`, 24px launcher icon, `text`, tooltip "Show Apps" |
| Trash cell | 44×44 at `y = rail.height − 8 − 44`, 20px action icon `textSecondary`, tooltip "Trash" |
| Scroll | Wheel steps the visible list; no scrollbar; a 2px `borderSubtle` rule may mark overflow |
| Reserve | 72 on the right while the rail is shown; 0 when `dock.visible` is false |
| Tooltip | Right edge at `rail.left − 16`, height 28, radius 6, `matte`, 1px `borderSubtle`, 12/500 `text`, max width 200, `delay={400}` |

`dock.iconSize` changes only the rendered icon; the rail, cells, step, dot and 72px reserve stay fixed, so the layout does not jump. At an icon size below 32, centre the icon in the same 32px slot (`x = (44 − size) / 2`, `y = 4 + (32 − size) / 2`); the dot stays at 39. The order is fixed by this contract: the former `dock.appsAtTop` switch is retired.

### 5.15 Dock previews

| Property | Value |
| --- | --- |
| Size | 300 wide; height content-driven |
| Position | Right edge at `rail.left − 16` (`x = output.width − 388`), clamped to `[bar + 16, output.height − height − 16]` |
| Surface | Chrome surface, radius 20, `shadow.popup`, 12 padding, content 276 |
| Header | App name 15/600, 32 high |
| Preview row | 276×72, radius 8, `surface`; focused row 1px `accent` rim; `Mirror` inset 8, radius 6, `dim={0}`, scale ≤ 1 |
| Footer | Add/Remove Favorite, 276×32, radius 8, `surface` |
| Motion | `popupReveal(0, 0.5)`, origin left-centre; exit `motion.exit` |
| Input | Click preview focuses that window; Shift-click cycles; middle-click launches a new instance; wheel pages previews |

Previews are live mirrors. The popover may use glass, but do not nest it inside another blurred surface; one backdrop blur per stack is the budget.

### 5.16 Tooltips

- Height 28, `paddingX={8}`, radius 6.
- `matte` fill, 1px `borderSubtle`, 12/500 `text`, `maxLines={1}`, max width 200.
- Appear after 400ms; hide immediately on leave or press.
- Bar tooltips appear below the trigger; dock tooltips place their right edge at `rail.left − 16`, vertically centred on the cell.
- Never make a tooltip the only way to learn an action; every tooltip duplicates a visible icon or a shortcut.

### 5.17 Mirrors

- A `Mirror` is input-transparent and configures nothing. Never attach handlers to it; put them on the card.
- Size by containing the window's aspect ratio inside the card: `scale = min(cardWidth / w.width, cardHeight / w.height)`, capped at 1.
- Radius: 6 inside an 8px-padded row; 8 in a card with 12px padding. A mirror is a window, not an app icon, so its corners may be rounded; an app icon's may not.
- `dim={0}`; focus is shown by the card's 1px accent rim, never by dimming the preview.
- Clip the card (`clip`) so a stale frame cannot escape.

### 5.18 Overview

| Property | Value |
| --- | --- |
| Scrim | Full output, `fill={base}`, `opacity={0.92}`, **no backdrop blur** (full-screen blur is the most expensive thing in the shell) |
| Search | `min(420, output.width − 64)` × 40, radius 12, `surface`, 1px `borderSubtle`; focused 1px `accent`; 13/400; centred, `y = bar + 16` |
| Workspace thumbnails | One per workspace, 16:9, radius 8, `surface`, 1px `borderSubtle`; active 1px `accent`; live `Mirror`s inside, max 4 |
| Window/app cards | Grid up to 3 columns, 16px gaps, radius 12, `surface`; selected 1px `accent`; preview radius 6; label 13/500 |
| Close button | 28×28 icon button on the card, top-right |
| Pager | 28-high pills, 12/500, `surface` |
| Motion | Enter 180ms `tween(0.18, snappy)`, opacity + `scale(0.99)` from centre; exit 120ms `tween(0.12, exitCurve)`, opacity + `scale(0.99)`; stagger cards by 15ms, cap 90ms |
| Input | Type searches; arrows move; Enter opens; Escape clears or exits; three-finger vertical swipe enters/exits; wheel pages |
| Drag | Window cards are `draggable`; drop on a workspace thumbnail moves the window |

The 120/180ms Overview pair is the one duration family outside the token scale; it is specified by the owner.

### 5.19 Switchboard

| Property | Value |
| --- | --- |
| Width | `min(760, output.width − 32)`; height content-driven |
| Surface | `matte` (it is large and sits over live windows, so a 24px backdrop blur would re-blur moving content every frame), radius 20, `shadow.popup`, 12 padding |
| Layout | App group row 56 high, radius 8; preview row 152 high, radius 8; 8px gaps |
| App group | Selected: `surfacePressed` + 1px `accent` rim, `text`; else `surface`; name 13/500, count 11/500 `textSecondary` |
| Preview | `surface`; target 1px `accent` rim; `Mirror` scaled to fit, radius 6; title 12/500 |
| Position | Centred horizontally and vertically on the focused output |
| Motion | 80ms opacity only; no scale, no stagger (it tracks a held key and must feel immediate) |
| Input | Super+Tab / Alt+Tab opens; Left/Right selects app, Up/Down selects window, Enter commits, Escape cancels, releasing the modifier commits; pause 400ms for previews; wheel moves |

### 5.20 Window frame

| Property | Value |
| --- | --- |
| Radius | 12 floating and tiled (16px gaps make rounding safe); 0 maximized; 0 fullscreen |
| Border | Gradient rim (`tokens.border`, 1px, bright top) on every window; 1px `accent` on the focused window |
| Shadow | `shadow.window`; none when maximized or fullscreen |
| Resize band | `resizeBorder={6}` on resizable floating windows |
| Gaps | 16 outer and inner, unchanged |
| Dim | Do not dim unfocused windows. Focus is the accent rim only; dimming whole windows hurts legibility. |
| Fullscreen | Drop the rim and shadow; hide the bar and rail; omit the reserve. |

The accent rim is the focus indicator for windows; the same 1px accent is the keyboard focus ring for controls. Do not use a second focus treatment.

---

## 6. State model

| State | Visual change | Motion |
| --- | --- | --- |
| Rest | `surface` for cards; transparent for icon buttons | — |
| Hover | `surfaceHover`; tooltip after 400ms on icon-only controls | 80ms fill |
| Pressed | `surfacePressed` + `scale(0.97)` about the centre; appears on pointer down | `instant` on down; 80ms on release |
| Selected (Lens) | `surfacePressed` + 1px `accent` rim, `text`; an `accent` icon where one exists; no solid accent fill | 80ms |
| Selected (Form) | 25% accent wash on the neutral surface + 1px `accent` rim, `text`; never an opaque fill | 80ms |
| Keyboard focus | 1px `accent` rim, no fill change | 80ms |
| Disabled | `opacity={0.4}`, no pointer handlers, `cursor="default"` | none |
| Running | Dock dot present, `textSecondary` | 150ms on appear |
| Focused app | Dock dot `accent` | 150ms |
| Inactive text | `textSecondary` for titles, `textMuted` for metadata; never below 0.62 alpha for body text | none |

Rules:

- Press is immediate: set the held state on `onPointerDown` and render it with `instant`. Only the release eases (80ms). A pressed state that ramps in over 150–220ms feels broken.
- Hover may ease at 80–150ms. Hover and keyboard focus are different signals: hover changes fill; keyboard focus adds the rim. Do not show a rim on pointer press alone.
- Every state that changes colour also changes shape, weight or an icon. Never rely on colour alone: the dock dot, the 1px rim, the selection fill and the bold label are distinct cues.
- Accent is a rim, a thumb, a dot, a small icon or a 3px navigation marker — never a large fill. Form's active-item tint is the sole broad use, capped at 25% over the neutral surface. `scale(0.97)` is the only press transform other than the dock's 1.06 hover lift.
- Drafts and commands are separate state machines. A page that edits a saved profile commits with one explicit Save and marks unsaved changes in its footer; a page of live operations has no Save and reports `Working…` while a command is in flight. Never make a toggle silently belong to a draft it does not save.
- Focus order follows render order. Popups trap focus with `useFocusable`/`FocusScope` and return it to the trigger on close. A modal sheet's schema-defined draft is preserved while an overlay above it opens and closes.
- Escape belongs to the topmost layer that owns keyboard focus or a grab. Never route a global Escape shortcut ahead of a newer `FocusScope` or overlay capture; cancelling capture returns to the surface underneath without closing, clearing or re-rendering it away.

---

## 7. Motion choreography

| Surface / event | Token | Properties |
| --- | --- | --- |
| Hover fill | `motion.instant` (80ms) or `motion.fast` (150ms) | `fill` |
| Press down | `instant` | `fill`, `transform` (0.97) |
| Press release | `motion.instant` | `fill`, `transform` back to 1 |
| Dock hover lift | `motion.fast` | `transform` (1.06), origin cell centre |
| Tooltip | `motion.fast` | `opacity`, `transform` (`translate(0, 2)` → identity) |
| Popover open | `motion.pop` via `popupReveal` | 6px lift, 3% scale from the anchor, `opacity` 0 → 1 |
| Popover close | `motion.exit` | `opacity`, `transform` (`scale(0.98)`, `translate(0, 2)`) |
| Overview card stagger | `+0.015s` per card | `delay` in the card's `transition`, capped at `0.09s` |
| Quick Settings | none | one object; no row stagger |
| Workspace thumb | `motion.pill` | `x` |
| Workspace strip | `motion.normal` | `Group` `x` |
| Overview enter | `tween(0.18, snappy)` | `opacity`, `scale(0.99)` |
| Overview exit | `tween(0.12, exitCurve)` | `opacity`, `scale(0.99)` |
| Banner enter / exit | `motion.normal` / `motion.exit` | `opacity`, `transform` (`translate(0, -8)` → identity) |
| Switchboard | `motion.instant` | `opacity` only |
| Window focus rim | `motion.fast` | border colour (`transition={{ border: … }}`) |
| Rail glass toggle | no motion | one commit: fill and blur swap together |

Anchored reveal (real API; `popupReveal` takes fractions, not pixels):

```tsx
<Box width={364} radius={20} padding={12}
     fill={glassFill} blur={blur || undefined} border={tokens.border} shadow={elevation.popup}
     {...popupReveal(1, 0)}>
```

`popupReveal(1, 0)` is a right-anchored panel; `popupReveal(0.5, 0)` top-centre; `popupReveal(0, 0.5)` a panel opening from its left edge. It supplies a 6px lift, a 3% scale and opacity 0 → 1 on the pop spring; reduced motion returns an empty object and the panel simply appears. Every current call site passes fractions (0.5, 0, 1), matching the documented `originX`/`originY` units.

Sliding indicator (real UI):

```tsx
<Box height={28} radius={999} fill={color.surface}
     paddingX={4} gap={4} alignItems="center">
  {cells /* each 14 wide, dot 6 centred */}
  <Rect position="absolute" x={3 + index * 18} y={11}
        width={16} height={6} radius={999} fill={color.accent}
        transition={motionFor("slidePill")} interactive={false} />
</Box>
```

Rules:

- Animate `transform`, `opacity` and paint colours. Never animate `width`, `height`, `padding`, `gap` or `margin`; Yoga recomputes layout only on commit, so a compositor-side size tween leaves children behind.
- The workspace indicator's `x` is the single layout-position exception. It is one absolutely positioned rect in a known track.
- Press is not an animation: the held fill and 0.97 scale are set on pointer down with `instant`; only the release eases (80ms).
- A popover arrives as one object. Quick Settings has no row stagger; only the Overview cards stagger (15ms, cap 90ms).
- Popover origins are fractions: Quick Settings `(1, 0)`, Calendar `(0.5, 0)`, dock previews `(0, 0.5)`, dock tooltips `(1, 0.5)`.
- Gesture-driven motion is `instant` while the finger moves; on release, retarget to the settled value with the normal motion. The compositor starts from the displayed value and keeps velocity, so do not reset state or remount on release.
- Exits are about 30% faster than entrances. Use the `exit` prop with its own `transition` (`motion.exit`); never animate the node out by flipping a state flag over 300ms.
- Interruptibility: changing a target mid-flight must retarget, not queue. Do not key a popup on its open state to replay the entrance; mount it once and let `popupReveal` run.
- Reduced motion: `theme.reduceMotion` (or `theme.slideMs === 0`) collapses every motion to `instant`, or an 80ms opacity tween where a hard cut would lose context. No scale, no slide, no stagger. `popupReveal` returns `{}` and the panel simply appears.
- Do not animate `blur`. Toggling `theme.glass` swaps the fill and blur in one commit.

### 7.1 Final finesse rules (motion)

- Press: no perceptible ramp in; the release is the only part that eases. Hover may ease at 80–150ms.
- Quick Settings: no stagger, no per-row delay; it is one panel with one reveal.
- Springs are reserved for popovers and the workspace thumb. Do not add a bounce to rows, banners or buttons.
- Exits are ~30% faster than entries and use `exitCurve`; an exit that matches its entrance reads sluggish.
- Glass is not free until profiled: A/B `theme.glass` on the integrated GPU with `SMOOTHIUM_FRAME_LOG=1`; matte is the fallback at the same 20/12/8 geometry.

---

## 8. Accessibility and quality

- Body text targets 4.5:1 against `matte`. `textSecondary` on `matte` is about 7.5:1; `textMuted` is about 3.5:1 and is therefore not body text.
- Over a white wallpaper, 68% glass composites to about `#5E6065`: `text` on it is about 5.6:1 and passes; `textSecondary` is about 3.5:1 and fails. Raise secondary body text to `text`, or switch that surface to `matte`. Test this case; do not assume the dark-base result covers it.
- `onAccent` is only for solid semantic fills (danger, a rare accent fill). With accent rationing it should almost never appear on a large surface.
- Never use pure `#FFFFFF`; `text` is `#FFFFFFEB` to prevent halation on glass.
- Minimum hit area is 28×28. Standard controls are 32, bar icon buttons 28, dock cells 44. The workspace track is one target, `18n + 4` wide × 28 high; with a single workspace it is 22 wide, the only documented sub-28 target, because every pixel of the track must select a workspace. Do not create any other sub-28 target.
- Keyboard focus is always visible; it is never a colour-only change. Keep the rim inside the surface so `clip` cannot cut it.
- Every pointer action has a keyboard equivalent: bar buttons are in tab order, popups use arrows/Enter/Escape, and the dock has keyboard routes (Overview, app switcher) rather than being pointer-only.
- Numeric readouts use `theme.monoFont`. Do not rely on tabular figures in a proportional face; the stack has no `tnum` control.
- Minimum text size is 11px, used only for non-essential micro-labels; 13px is body.
- Smoothium exposes no accessibility tree or ARIA. Accessibility here means contrast, hit size, focus visibility, keyboard completeness and readable text. Do not claim screen-reader support.
- Test on a bright wallpaper: glass over a bright desktop is the worst case for `textSecondary`. If a label fails, raise it to `text`, not to pure white.

---

## 9. Working rules for agents

### 9.1 Writing UI

1. Read `desktop/ui/tokens.ts` and `desktop/ui/motion.ts` first. If a value is missing, add a token; do not inline it.
2. Use the primitives in `desktop/ui/primitives.tsx` (`Surface`, `IconButton`, `Workspaces`, `Divider`) before writing a new component. If a primitive exists in `smoothium/ui` (`Surface`, `Icon`, `IconButton`, `Slider`, `SegmentedControl`, `Tooltip`), use or wrap it; do not clone it.
3. No raw hex, no raw durations, no off-grid spacing outside `tokens.ts`. The accent arrives from the profile.
4. No CSS, no class names, no CSS variables, no pseudo-classes, no DOM queries.
5. Compose with `Box` flex. Use `Screen` + `x`/`y` only for chrome anchored to an output. `position="absolute"` only for the workspace indicator and equivalent overlays.
6. Every popover: radius 20, padding 12, inner controls 8, width from Section 5, content-driven height, `y = bar + 16`, and a right edge at `rail.left − 16` or centred on its trigger. Use `popupReveal` and `motion.exit`; no row stagger. Escape and click-outside dismiss.
7. Every icon-only control: `Icon`, 28×28 hit area, tooltip, focus rim, `cursor="pointer"`; active state is `surface` + accent rim + accent icon, never a solid accent fill.
8. Set `interactive={false}` on decorative children that sit above a pressable (tooltips, badges, mirrors) so they cannot steal or re-enter the pointer.
9. App icons keep their own silhouette: no radius, clip or tint. Only launcher/action/status symbols are symbolic.
10. Press applies on pointer down with no ramp; only the release eases. Hover may ease at 80–150ms.
11. Do not invent a second visual language for a one-off state. If the state is missing, add it to Section 6 and the primitive.
12. When you change a primitive or a token, update the design board (`desktop/design.tsx`) in the same change.
13. Chrome is per output: draw the bar on every output; open a popover on the output whose trigger was clicked, and keep the clipboard/bell tray (`Services`) on that chrome output.
14. Widths in Section 5 are measured from the current implementation, not frozen. Only the 20/12/8 radius/padding rule and the one-margin geometry are frozen; when a width changes, update Section 5, the inventory and the status list together.
15. Build settings and management as native Smoothium surfaces, not GTK, libadwaita or browser windows. Multi-domain preferences use the sidebar, fixed header/footer and single scrolling body from Section 4.8; top-level tabs are not a substitute.
16. Use the control the value deserves: toggle, visible segmented choice, − mono readout + stepper, swatch + hex, or inline native `TextField`. Do not cycle a row to hide its alternatives or open another window or file dialog for a single value.
17. Never mix commit models on one settings page. Saved-profile fields are an explicit draft with Save, unsaved status and confirmed Reset; operational commands apply immediately, disable conflicts while busy and use Enter to commit text. Render from the same schema the validator uses and preserve every value the UI does not show.
18. Read settings from the presented scene: capture overlays must not dismiss or alter the sheet underneath, and Escape belongs to the topmost focus scope or input grab. Keep the sheet mounted and its unsaved draft intact across Cancel, failed capture and confirmation dismissal.
19. Write headings, navigation titles and action labels in `text`, not accent. Accent locates (rim, thumb, dot, 3px nav marker) or, in Form only, tints an active item at 25%; it never becomes an opaque plate. Preview colours such as a swatch are content, not chrome.
20. Shell-native settings are not a one-off. A new management panel reuses the sidebar, row grammar, footer status, inline edit flow and confirmation layer from Section 4.8 rather than inventing its own dialog stack.

### 9.2 Verification

Run from the Smoothium repository root:

```sh
node --experimental-strip-types --test "desktop/**/*.test.mjs"
sdk/node_modules/.bin/tsc -p desktop
tests/desktop-smoke.sh
tests/design-smoke.sh
```

- The reducer/unit tests cover workspaces, dock grouping, activities, displays, profile, session policy and the tokens (contrast, pure white, scale and motion). Add a white-wallpaper glass case to `ui/tokens.test.mjs`; it currently composites over `base` only.
- `tests/desktop-smoke.sh` drives a headless two-output desktop and asserts geometry, state and zero frame differences. Its geometry assertions (window width/height, positions) are hardcoded and **will** change when the bar height, rail width or reserve changes. Update them deliberately; do not loosen them to make a run pass.
- `tests/design-smoke.sh` renders the design board and asserts a 1200×900 PNG that is not blank. Run it whenever a token or primitive changes.
- For a visual check, capture per-output PNGs with the `DESKTOP_SHOT` hook (`DESKTOP_SHOT_MS` controls the delay, default 1500ms):

```sh
mkdir -p /tmp/opencode/shots/before
printf 'sleep 2500\n' > /tmp/opencode/shot.drive
DESKTOP_OPTIONS="$("$PWD/scripts/desktop-config" show)" \
DESKTOP_SHOT=/tmp/opencode/shots/before \
  tests/headless.sh desktop/desktop.tsx /tmp/opencode/shot.drive 12
```

- For the design board itself, run it headless with `DESIGN_SHOT`:

```sh
mkdir -p /tmp/design
DESIGN_SHOT=/tmp/design SIZE=1200x900 \
  tests/headless.sh desktop/design.tsx tests/design.drive 3
```

Then repeat into `after/` and compare. The desktop hook writes `<output-name>.png` for each enabled output; the board writes `design.png`. There is no image-diff tool in the repository; compare by eye or with any external diff. Capture before and after of: bar, rail with hover, Quick Settings, Calendar, dock previews, Overview, Switchboard, and the design board.

- Measure glass cost rather than guessing: run `SMOOTHIUM_FRAME_LOG=1` during a workspace slide and while a popover is open, and compare `theme.glass` on and off on the integrated GPU. If frame p95 regresses, matte is the fallback; do not silently reduce blur below 24 without the owner, and do not call glass free before this A/B.
- Check the white-wallpaper case: composite `glass` over `#FFFFFF` and confirm body text. Secondary text fails there; raise it to `text` or use matte.
- Damage checking (`tests/headless.sh` runs with `SMOOTHIUM_CHECK=1`) must stay pixel-identical. A translucent surface that does not repaint what moved behind it is a bug.

### 9.3 PR checklist

- [ ] No new raw hex, duration, radius or off-grid spacing outside `tokens.ts`.
- [ ] Uses `Box` flex; no CSS, no `position="absolute"` outside the allowed overlays.
- [ ] Bar height, rail geometry (`W−72`, `bar+16`), 72 reserve and popover widths match Sections 3–5.
- [ ] Popovers are 20/12/8, with no row stagger in Quick Settings; Quick Settings and dock previews sit 16px left of the rail, the rest centre on their trigger.
- [ ] App icons are unmasked and untinted; only symbolic launchers/actions use the symbolic set.
- [ ] Accent appears only as a rim, thumb, dot, active icon, 3px navigation marker or Form's 25% active-item wash; never opaque, never on a heading, nav title or action label.
- [ ] Press appears on pointer down without a ramp; only the release eases.
- [ ] Hover, pressed, selected, focused, disabled and running states are all defined and keyboard reachable.
- [ ] Multi-domain settings are native sheets with sidebar navigation, a fixed header/footer and one scrolling body; no toolkit window, browser page or primary top-level tabs.
- [ ] Settings controls follow the Section 4.8 grammar: visible segmented choices, − mono readout + stepper, colour swatch + hex, inline text field; no cycling fields or secondary prompt windows.
- [ ] Saved-profile drafts and immediate commands stay separate: Save validates atomically and preserves unexposed values; live pages have Refresh, not Save; Reset… and native trust confirm in a nested layer; errors are footer text in `warning`.
- [ ] An overlay captures the scene as presented; cancelling never dismisses the sheet underneath or loses its draft. Escape is owned by the topmost focus scope or input grab, not a global shortcut ahead of it.
- [ ] Hit areas are at least 28×28 (the one-workspace track excepted) and the workspace track is one hit surface.
- [ ] Motion uses tokens; exits are faster; reduced motion collapses to instant/80ms opacity.
- [ ] Text uses `theme.uiFont` or `theme.monoFont`, never pure white, 13px body minimum; glass is checked over white.
- [ ] `node --test`, `tsc`, `tests/desktop-smoke.sh` and `tests/design-smoke.sh` pass; screenshots before/after captured.
- [ ] Design board updated for any primitive or token change.
- [ ] `docs/` or README statements that this change invalidates are updated (for example, the Terminal button, dock width, notifications width).

---

## 10. Migration status

### 10.1 Decided

Everything in Sections 2–8. The right dock stays right as a floating 56px glass rail; the GNOME workflow baseline stays. Glass is on by default at 68% with a matte fallback. Inter + JetBrains Mono are the current candidate fonts and are profile-configurable. The tokens, primitives and motion modules exist in `desktop/ui/`; the design board exists at `desktop/design.tsx`. Shell preferences are native Smoothium surfaces, not toolkit windows; Desktop Settings is the reference for sidebar navigation, grouped rows, visible choices, separate draft and live commit models, locator-only accent and capture-safe layering.

### 10.2 Implemented today

| Area | Current state |
| --- | --- |
| Tokens / primitives / motion | `ui/tokens.ts` has `radius.panel: 20`, glass `#12151CAD` (68%), the gradient `border` / `#FFFFFF33 → #FFFFFF0A` at 90°, `dock.inset: 16`, `workspaces.hitWidth: 14`; `ui/primitives.tsx` has `Surface`, `IconButton`, `Workspaces`, `Divider`; `ui/motion.ts` has `popupReveal()`, wired with fraction origins at every call site. |
| Bar | Per output, glass fill and blur, Activities, the segmented `Workspaces` control, active app name; the clock and status icons are drawn by `Panel` in the same output. The Terminal button is gone. Popovers render only on the output that was clicked (the chrome output), and the clipboard/bell tray (`Services`) follows that output too. Quick Settings 364 and Calendar 312 are implementation-current. |
| Dock | Floating rail at `inset 16`, width `iconSize + 24` (56 at 32), reserve 72 at 32; 44px cells, 32px icons at `y = 4`, 4px dot at `y = 39`; hover scale 1.05; previews 300 wide at radius 20. |
| Popups | Implementation-current widths: Quick Settings 364, Calendar 312, notification banners 360, Notifications 384, Clipboard 520, Displays 620, Share 492, dock previews 300. QS/Calendar/Displays/Share/dock previews use radius 20, Notifications and Clipboard are still 14; widths are measured, not frozen, and padding is not yet 20/12/8 everywhere. |
| Overview / Switchboard | Overview opens on the pointer output; both are functional with live previews, search, keyboard and drag; their surfaces and radii are still hardcoded. |
| Windows | 16px gaps, radius 12 (`theme.radius`), flat 1px border with accent focus, `elevation.window` shadow. |
| Desktop Settings | Native Smoothium sheet in `desktop/shell/Settings.tsx` from the `scripts/desktop-config` schema: sidebar destinations, Lens/Form grouped rows, visible segmented choices, mono steppers, colour swatches, inline text fields, fixed footer status and nested Reset/trust confirmation. Profile fields Save as one validated atomic write and reload live; plugin switches and text commands operate immediately; capture cancellation preserves the open sheet and its draft. |
| Capture | `Print` writes `$XDG_PICTURES_DIR/Screenshots/Smoothium-<timestamp>.png` for the pointer output and copies the PNG to the clipboard. |
| Design board | `desktop/design.tsx` renders tokens, type roles and the new primitives; `tests/design-smoke.sh` checks it at 1200×900; `DESIGN_SHOT=/tmp/design` saves `design.png`. |
| Tests | Reducer tests, token/settings tests, `tsc -p desktop`, `tests/desktop-smoke.sh`, `tests/design-smoke.sh`, the `DESKTOP_SHOT` hook. |

### 10.3 Remaining

| Work | Notes |
| --- | --- |
| Popover geometry | Widths are implementation-current: Quick Settings 364, Calendar 312, notification banners 360, Notifications 384, Clipboard 520, Displays 620, Share 492, dock previews 300. The remaining work is the radius/padding, not the widths: QS/Calendar/Displays are 20, Notifications/Clipboard are 14 (banners 15), Share is 20 with 16 padding, dock previews 20 with 12. Apply 20/12/8 and recompute inner widths at these widths. |
| Bar layout | Clock and tray are positioned by `Panel` in the same output, not composed into the bar's three-slot flex; the left slot is a real flex row. Move the clock to the centre slot (equal `flexBasis` sides) and the tray/QS trigger to the right slot; the visual result is correct today, the contract is not. |
| Dock rail | Rail width is derived (`iconSize + 24`), so `dock.iconSize: 24` shrinks the rail to 48 and the reserve to 64; the contract keeps 56/72. Hover scale is 1.05 (target 1.06), the tooltip uses glass and sits 6px from the rail (target matte, 16px), and Apps/Trash order still follows `dock.appsAtTop` (target fixed: Apps top). Previews are 300 wide, matching the implementation. |
| Accent audit | Calendar's today cell still uses a solid accent fill; Share, Displays and Switchboard still use solid blue/accent fills in places. Convert to `surfacePressed` + 1px accent rim + `text`, with an accent icon only where one exists; keep accent to rims, the thumb, the dot and active icons. |
| Glass verification | 68% glass and blur are in place on bar/rail/popovers. `ui/tokens.test.mjs` composites only over `base`; add the white-wallpaper case and the secondary-text failure. Profile glass vs matte p95 on the integrated GPU before calling it free. |
| IconButton press | `IconButton` transitions every state on the 220ms `snappy` tween, so its press ramps instead of appearing on down. |
| Window frame | Radius 12 matches, but it still comes from `theme.radius` rather than `tokens.radius.container`, and the border is flat `color.border` rather than the gradient `tokens.border`; focused keeps accent. |
| ThemeProvider | The desktop still does not wrap its tree, so SDK `Slider` draws the light theme. Build a theme from the tokens and wrap the shell. |
| Design board | Exists and covers tokens/type/`Workspaces`/`IconButton`; it needs a tile per popover, dock rail, tooltip, window frame and state once those land. |
| Legacy keys / docs | `theme.radius` and `theme.slideMs` remain; the opacity keys are still read. README still describes the Terminal button and old dock width, and the smoke geometry assertions will move again when the rail/popover sizes land. |
| Settings refinements | Below 680px of sheet width the sidebar collapses to icons without hover/focus tooltips; the toggle's interactive rect is 46×26 against the 28px minimum hit target; bounded plugin integer settings still render as text fields rather than steppers; and hover fill uses the 220ms `snappy` token rather than the 80–150ms target. Add names for icon-only destinations, expand the toggle target without changing the drawn pill, use steppers for bounded plugin integers, and align hover timing. |

Do not claim the migration is complete in a summary. The bar and rail are the first surfaces; popups, Overview and Switchboard follow.

---

## 11. If you change one thing

1. Apply the 20/12/8 popover contract at the implementation-current widths: 364 Quick Settings, 312 Calendar, 384 notifications, 520 clipboard, 620 Displays, 492 Share, 300 dock previews; compute inner widths from `width − 24`. The widths are measured, not frozen.
2. Fix the remaining press wiring: `IconButton` still transitions every state on the 220ms `snappy` tween; make press fills/scales `instant` on pointer down and ease only the release.
3. Finish the dock rail: keep 56/72 at every `dock.iconSize`, fix Apps at the top, use the matte tooltip 16px left of the rail, scale 1.06 without touching the dot, and keep previews at 300.
4. Audit accent: remove every solid accent/blue fill from Calendar, Share, Displays and Switchboard; use `surfacePressed` + a 1px rim + an accent icon where one exists.
5. Finish the bar: move the clock to a true centre slot and the tray/QS trigger into the right slot, with the equal `flexBasis` sides from 4.3.
6. Add the white-wallpaper contrast case to `ui/tokens.test.mjs` and profile glass vs matte p95 on the integrated GPU before calling glass free.
7. Extend the design board with every new popover/rail/tooltip state, and update the smoke geometry and README in the same change.

---

## Appendix A. Component inventory

These are target paths. The migration has not created all of them; today's equivalents are listed so an agent knows where the code actually is.

| Primitive | Purpose | Target path | Today |
| --- | --- | --- | --- |
| `Surface` | The glass/matte chrome recipe: fill, blur, radius, 1px gradient rim, elevation. Wraps `Box`. | `desktop/ui/primitives.tsx` | Exists. Defaults to `radius.container`; popovers pass `radius.panel`. |
| `IconButton` | 28×28 hit area, 16/18px icon, hover/press/focus, active state. | same | Exists; press still eases on the 220ms `snappy` tween. |
| `Workspaces` | 28-high track, 14px hit cells with 4px gaps/padding, one hit surface, 16×6 sliding accent thumb. | same | Exists and matches the geometry; dot is `surfacePressed`, thumb uses `motion.pill`. |
| `Divider` | 1px `borderSubtle` hairline. | same | Exists. |
| `TopBar` | Full-width bar with three flex slots (Activities, centre clock, right tray/QS). | same | Missing; `desktop.tsx` builds a per-output bar, `Panel` overlays clock/tray. |
| `Popup` | Anchored `Surface` with width, `popupReveal`, `motion.exit`, 20/12/8 and dismissal. | same | Missing; each feature builds its own `Rect`. |
| `DockRail` | Rail, cells, icon/dot geometry, hover, Apps/Trash, previews. | same (used by `Dock.tsx`) | `Dock.tsx` uses the tokens directly; no shared primitive. |
| `DockPreview` | 300-wide preview list with live `Mirror`s and favorite action. | same | Inline in `Dock.tsx` at 300 wide. |
| `Tooltip` | 28-high matte tooltip, bar-below and rail-left placements. | same | Missing; the dock draws an inline glass tooltip. |
| `WindowFrame` | Window radius/rim/shadow/resize-band policy. | same (wraps `Window`) | Inline `Window` props in `desktop.tsx`. |
| `Card`, `Row`, `ToggleTile`, `SliderRow` | Recurring popover/list composition at radius 8. | same | Inline `Button`/`Rect` helpers per file. |
| Tokens | Colors, spacing, radii (including `panel: 20`), type, icons, elevation, motion, blur, gradient rim, dock metrics. | `desktop/ui/tokens.ts` | Exists; glass `#12151CAD`, `dock.inset: 16`, `workspaces.hitWidth: 14`. |
| Motion tokens | Named `tween`/`spring` constants, `popupReveal()`, reduced-motion handling. | `desktop/ui/motion.ts` | Exists. |
| SettingsSheet | Native management composition: sidebar destinations, section/row grammar, fixed footer status, inline controls and nested confirmation. | `desktop/shell/Settings.tsx` + `desktop/policy/settingsForm.ts` | Exists; reference implementation for Section 4.8 and the visual contract in Section 5.9a. |
| Design board | Gallery of every token, role and primitive, used for review and screenshots. | `desktop/design.tsx` | Exists; `tests/design-smoke.sh`; `DESIGN_SHOT=/tmp/design` saves `design.png`. |
| Existing models | Workspaces, dock grouping, activities, displays, share sources, session policy. | `desktop/*.ts` | Present and tested; keep them UI-free. |

Rules for the inventory:

- A new primitive is justified only when no SDK primitive and no existing desktop primitive covers the case. Add it to the design board in the same change.
- `Surface` and `IconButton` may wrap the SDK's `Surface`/`IconButton` rather than reimplement them, but the visual values must come from the desktop tokens, not the SDK theme.
- Model files stay free of colors, sizes and motion; they return data and geometry only.
