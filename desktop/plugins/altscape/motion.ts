import {
  instant,
  perspective,
  rotate,
  rotateY,
  scale,
  spring,
  translate,
  tween,
  type CubicBezier,
  type Motion,
  type Shadow,
  type Transform,
} from "smoothium";
import type { Layout } from "../../policy/altscape.js";
import { layouts } from "../../policy/altscape.js";

export const effects = ["lift", "grow", "bounce", "glow", "spotlight", "outline", "none"] as const;
export type SelectionEffect = (typeof effects)[number];

export const entrances = ["zoom", "fade", "slide", "rise", "drop", "unfold", "none"] as const;
export type StageEffect = (typeof entrances)[number];

export const scopes = ["all", "current", "other"] as const;
export const monitorScopes = ["all", "current"] as const;

export function monitorScopeName(value: unknown): "All monitors" | "This monitor" {
  return value === "current" ? "This monitor" : "All monitors";
}

export const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function layoutOf(value: unknown): Layout {
  return layouts.find((l) => l === value) ?? "overview";
}

export function effectOf(value: unknown): SelectionEffect {
  return effects.find((e) => e === value) ?? "lift";
}

export function entranceOf(value: unknown): StageEffect {
  return entrances.find((e) => e === value) ?? "zoom";
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Consistent 2-function stage transform so entrance, settled, and exit states
 * always share identical transform shape in Smoothium's compositor.
 */
export function stagePose(effect: unknown, distance: number): Transform {
  const kind = entranceOf(effect);
  const dx = kind === "slide" ? distance : 0;
  const dy = kind === "rise" ? distance : kind === "drop" ? -distance : 0;
  const sx = kind === "zoom" ? 0.94 : 1;
  const sy = kind === "unfold" ? 0.16 : kind === "zoom" ? 0.94 : 1;
  return [translate(dx, dy), scale(sx, sy)];
}

export const stageRest: Transform = [translate(0, 0), scale(1, 1)];

/**
 * Consistent 5-function card transform list so Smoothium's `tlist_shape()`
 * always matches across layout morphs and selection changes, preserving
 * full velocity continuity in the compositor's damped spring engine.
 */
export function cardTransform(
  tx: number,
  ty: number,
  ry: number,
  rz: number,
  s: number,
): Transform {
  return [perspective(1100), translate(tx, ty, 0), rotateY(ry), rotate(rz), scale(s)];
}

export interface MotionSet {
  animate: boolean;
  /** Velocity-preserving damped spring for card position, scale, and 3D turn. */
  card: Motion;
  /** Crisp non-overshooting tween for opacity, fills, and rims. */
  paint: Motion;
  /** Per-property transition map for card containers. */
  cardTransition: {
    default: Motion;
    x: Motion;
    y: Motion;
    width: Motion;
    height: Motion;
    transform: Motion;
    opacity: Motion;
  };
  /** Smooth spring arrival for the stage overlay. */
  enter: Motion;
  /** ~30% faster exit with exitCurve per design-language.md §7. */
  exit: Motion;
  /** Backdrop fade in/out motions. */
  scrimIn: Motion;
  scrimOut: Motion;
}

export function buildMotions(
  speedMs: number,
  selectionEffect: SelectionEffect,
  reduceMotion: boolean,
  easing: { readonly snappy: CubicBezier; readonly exit: CubicBezier },
): MotionSet {
  const animate = !reduceMotion && selectionEffect !== "none";
  if (reduceMotion) {
    return {
      animate: false,
      card: instant,
      paint: instant,
      cardTransition: {
        default: instant,
        x: instant,
        y: instant,
        width: instant,
        height: instant,
        transform: instant,
        opacity: instant,
      },
      enter: instant,
      exit: instant,
      scrimIn: instant,
      scrimOut: instant,
    };
  }
  const baseSec = clamp((Number.isFinite(speedMs) ? speedMs : 180) / 1000, 0.06, 0.6);
  // Damped spring preserves momentum on rapid Tab/arrow presses (C1 continuity).
  const springDur = clamp(baseSec * 1.45, 0.16, 0.68);
  const bounce = selectionEffect === "bounce" ? 0.3 : 0.06;
  const card = animate ? spring({ duration: springDur, bounce }) : instant;
  const paint = animate ? tween(clamp(baseSec * 0.72, 0.08, 0.28), easing.snappy) : instant;
  const enter = spring({ duration: clamp(baseSec * 1.35, 0.18, 0.56), bounce: 0.08 });
  const exit = tween(clamp(baseSec * 0.7, 0.1, 0.28), easing.exit);
  const scrimIn = tween(clamp(baseSec * 0.9, 0.12, 0.32), easing.snappy);
  const scrimOut = tween(clamp(baseSec * 0.68, 0.09, 0.24), easing.exit);
  return {
    animate,
    card,
    paint,
    cardTransition: {
      default: paint,
      x: card,
      y: card,
      width: card,
      height: card,
      transform: card,
      opacity: paint,
    },
    enter,
    exit,
    scrimIn,
    scrimOut,
  };
}

export interface SelectionStyle {
  liftY: number;
  scaleBoost: number;
  opacityFactor: number;
  borderWidth: number;
  shadow?: Shadow;
}

/** Visual response for the active / inactive card per user-chosen selection effect. */
export function selectionStyle(
  effect: SelectionEffect,
  active: boolean,
  animate: boolean,
  accent: string,
  popupShadow: Shadow,
  windowShadow: Shadow,
): SelectionStyle {
  if (!active) {
    return {
      liftY: 0,
      scaleBoost: 1,
      opacityFactor: effect === "spotlight" ? 0.46 : 1,
      borderWidth: 1,
      shadow: windowShadow,
    };
  }
  if (!animate) {
    return {
      liftY: 0,
      scaleBoost: 1,
      opacityFactor: 1,
      borderWidth: 1.5,
      shadow: popupShadow,
    };
  }
  switch (effect) {
    case "lift":
      return { liftY: -10, scaleBoost: 1.025, opacityFactor: 1, borderWidth: 1.5, shadow: popupShadow };
    case "grow":
      return { liftY: 0, scaleBoost: 1.065, opacityFactor: 1, borderWidth: 1.5, shadow: popupShadow };
    case "bounce":
      return { liftY: -7, scaleBoost: 1.05, opacityFactor: 1, borderWidth: 1.5, shadow: popupShadow };
    case "glow":
      return {
        liftY: -3,
        scaleBoost: 1.02,
        opacityFactor: 1,
        borderWidth: 1.5,
        shadow: { color: `${accent}8C`, blur: 26, y: 0 },
      };
    case "spotlight":
      return { liftY: -4, scaleBoost: 1.03, opacityFactor: 1, borderWidth: 1.5, shadow: popupShadow };
    case "outline":
      return { liftY: 0, scaleBoost: 1.015, opacityFactor: 1, borderWidth: 2.5, shadow: popupShadow };
    default:
      return { liftY: 0, scaleBoost: 1, opacityFactor: 1, borderWidth: 1.5, shadow: popupShadow };
  }
}
