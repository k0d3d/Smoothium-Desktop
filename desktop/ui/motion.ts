// The desktop shell's named motions.
//
// A motion is a plain description the compositor runs on its own frame clock:
// `transition={snappy}` on a node, or `motionFor("pop")` where a name reads
// better. Everything here is pure; the only input beyond the tokens is whether
// the profile asks for reduced motion, which turns every motion into a jump.

import { instant, scale, spring, translate, tween, type Motion, type Transform } from "proscenium";
import { duration, easing, springOptions } from "./tokens.js";
import { theme } from "../settings.js";

/** Content settling into place: a hover, a value, a row arriving. */
export const snappy: Motion = tween(duration.normal, easing.snappy);

/** Something leaving: closing a panel, dropping a transient message. */
export const exit: Motion = tween(duration.fast, easing.exit);

/** A small UI element appearing with a little life, like a menu. */
export const pop: Motion = spring(springOptions.pop);

/** The workspace thumb taking its new place under the pointer. */
export const slidePill: Motion = spring(springOptions.snappy);

export type MotionName = "snappy" | "exit" | "pop" | "slidePill";

export const motions = {snappy, exit, pop, slidePill} as const;

/**
 * MOTION, or an instant jump when the profile asks for reduced motion.
 * An explicit REDUCE overrides the theme, for a widget with its own policy.
 */
export function reduced(motion: Motion, reduce: boolean = theme.reduceMotion): Motion {
  return reduce ? instant : motion;
}

/** The named motion NAME, reduced with the rest when the profile asks. */
export function motionFor(name: MotionName, reduce: boolean = theme.reduceMotion): Motion {
  return reduced(motions[name], reduce);
}

export interface RevealProps {
  originX?: number;
  originY?: number;
  initial?: { opacity?: number; transform?: Transform };
  transition?: Motion;
}

/**
 * A popover's arrival: a 6px lift and a 3% scale from its anchor, on the pop
 * spring. ORIGINX and ORIGINY are fractions of the node's size (0..1), as
 * `originX`/`originY` take them: (1, 0) is its top right. Spread this into the
 * panel's node; reduced motion makes it a jump. There is deliberately no
 * stagger: a control centre arrives as one object.
 */
export function popupReveal(originX: number, originY: number, reduce: boolean = theme.reduceMotion): RevealProps {
  if (reduce) return {};
  return {
    originX,
    originY,
    initial: {opacity: 0, transform: [translate(0, 6), scale(0.97)]},
    transition: pop,
  };
}
