// Frozen design tokens for the Proscenium desktop shell.
//
// Everything the shell draws with lives here: colors, space, radii, type roles,
// icon sizes, motion, elevation and the floating dock's metrics. Widgets take
// their values from these objects and spread them, as `<Text {...type.caption}>`
// or `<Rect shadow={elevation.rail}>`; nothing in `ui/` needs a raw hex, pixel
// size or duration of its own.
//
// Theme-driven values (the accent, glass on or off, font families, the dock's
// icon size) come from `settings.ts` at import time, so a profile is applied by
// the time the first frame renders.

import { spring } from "proscenium";
import type { Color, CubicBezier, Motion, Shadow } from "proscenium";
import { dock as dockSettings, dockInset, dockRailWidth, dockReserve, dockWidth, theme } from "../settings.js";

/* Colors. Text never reaches pure white: #FFFFFFEB is the strongest it gets. */

export const color = {
  /** The desktop behind every window and surface. */
  base: "#0B0D12",
  /** Frosted glass: the floating dock and panels over content. */
  glass: "#12151CAD",
  /** Opaque fallback for glass, where a backdrop blur would cost too much. */
  matte: "#12151C",
  /** A raised control at rest, under the pointer and held down. */
  surface: "#FFFFFF0D",
  surfaceHover: "#FFFFFF1A",
  surfacePressed: "#FFFFFF26",
  /** Control edges. */
  border: "#FFFFFF1F",
  /** Dividers and the edges of groups. */
  borderSubtle: "#FFFFFF12",
  /** Body text: strong, secondary and muted. */
  text: "#FFFFFFEB",
  textSecondary: "#FFFFFF9E",
  textMuted: "#FFFFFF61",
  /** Text and icons on the accent. */
  onAccent: "#14161C",
  danger: "#F7768E",
  success: "#9ECE6A",
  warning: "#E0AF68",
  /** The one user-chosen color; it comes from the profile. */
  accent: theme.accent as Color,
} as const;

/* Space, in pixels. Every gap and inset is one of these. */

export const space = {
  hairline: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/* Corner radii, in pixels. `pill` renders as a pill at any height. */

export const radius = {
  micro: 6,
  control: 8,
  container: 12,
  panel: 20,
  rail: 14,
  pill: 999,
} as const;

/* Type. Families are configurable; the fallbacks are the fonts a stock GNOME
   session always has. `lineHeight` is a multiple of the size, as Pango takes it. */

export type TypeRoleName = "micro" | "caption" | "body" | "label" | "title" | "header";
export type FontFamily = "ui" | "mono";

const uiFont: string = theme.uiFont?.trim() || "Cantarell";
const monoFont: string = theme.monoFont?.trim() || "FiraCode Nerd Font Mono";

export interface TypeRole {
  font: string;
  size: number;
  weight: number;
  lineHeight: number;
}

function role(size: number, weight: number, font: string = uiFont): TypeRole {
  return { font, size, weight, lineHeight: 1.2 };
}

export const type = {
  /** The UI family, and the one for code and numeric readouts. */
  ui: uiFont,
  mono: monoFont,
  micro: role(11, 500),
  caption: role(12, 500),
  body: role(13, 400),
  label: role(13, 500),
  title: role(15, 600),
  header: role(18, 600),
} as const;

/** The family a role draws with; `"mono"` selects the monospaced family. */
export function fontOf(family: FontFamily): string {
  return family === "mono" ? type.mono : type.ui;
}

/* Control boxes, in pixels: the square hit area an icon sits centered in. */

export const control = {
  button: 28,
} as const;

/* The workspace switcher's segmented pill: 6px dots, a 16x6 accent thumb, and
   a 16x28 hit area per workspace. */

export const workspaces = {
  dot: 6,
  thumb: 16,
  hitWidth: 14,
  hitHeight: 28,
} as const;

/* Icon sizes, in pixels, by where they sit. The dock follows its own setting. */

export const icons = {
  tray: 16,
  control: 18,
  action: 20,
  dock: dockSettings.iconSize,
  launcher: 24,
} as const;

/* Motion. Durations are seconds; easings are cubic-bezier control points. */

export const duration = {
  instant: 0.08,
  fast: 0.15,
  normal: 0.22,
  morph: 0.28,
} as const;

export const easing = {
  /** Arrives quickly and settles without a visible stop. */
  snappy: [0.22, 1, 0.36, 1] as CubicBezier,
  /** Leaves under its own momentum, as a dismissed panel does. */
  exit: [0.4, 0, 1, 1] as CubicBezier,
  /** Overshoots a touch, for a thumb taking a new place. */
  bouncy: [0.34, 1.45, 0.64, 1] as CubicBezier,
} as const;

export const springOptions = {
  snappy: {duration: 0.26, bounce: 0.12},
  pop: {duration: 0.30, bounce: 0.18},
} as const;

export const springSnappy: Motion = spring(springOptions.snappy);
export const springPop: Motion = spring(springOptions.pop);

export const motion = {
  duration,
  easing,
  spring: {snappy: springSnappy, pop: springPop},
  springSnappy,
  springPop,
} as const;

/* Elevation. The objects spread straight into a node's `shadow`. */

export const elevation = {
  /** Floating panels above the dock: previews, menus, quick settings. */
  popup: {color: "#000000A0", blur: 24, y: 8},
  /** The dock rail itself, just off the screen edge. */
  rail: {color: "#00000066", blur: 24, y: 6},
  /** A window's frame against the desktop. */
  window: {color: "#00000059", blur: 25, y: 6},
} as const satisfies Record<string, Shadow>;

/* Edges, ready to spread into a node's `border`. */

export const border = {width: 1, color: {from: "#FFFFFF33", to: "#FFFFFF0A", angle: 90}} as const;
export const hairline = {width: 1, color: color.borderSubtle} as const;

/* Surfaces. Glass is a 24px backdrop blur over #12151CC7; matte is the opaque
   fallback the theme reaches for when glass is off. */

export const blur: number = theme.glass ? 24 : 0;
export const glassFill: Color = theme.glass ? color.glass : color.matte;

/* The floating dock's metrics. `width` keeps settings.ts's dockWidth for the
   strip the current components still draw; `railWidth` is the glass rail the
   migration moves to, `inset` its inset from the screen edge and `reserve` the
   space a work area leaves for it. */

export const dock = {
  iconSize: dockSettings.iconSize,
  width: dockWidth,
  railWidth: dockRailWidth,
  inset: dockInset,
  reserve: dockReserve,
} as const;
