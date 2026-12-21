export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type HotCornerAction = "overview" | "apps" | "none";
export type HotCornerConfig = Record<Corner, HotCornerAction>;

export const corners: readonly Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

/** Top-left mirrors the Super key (Overview); the other corners are off. */
export const defaultHotCorners: HotCornerConfig = {
  "top-left": "overview",
  "top-right": "none",
  "bottom-left": "none",
  "bottom-right": "none",
};

/** Edge length, in logical pixels, of a hot-corner zone. */
export const HOT_CORNER_SIZE = 6;

const actions: readonly HotCornerAction[] = ["overview", "apps", "none"];

/** Merge a persisted value over the defaults, dropping anything unknown. */
export function normalizeHotCorners(value: unknown): HotCornerConfig {
  const out = {...defaultHotCorners};
  if (value && typeof value === "object") {
    for (const corner of corners) {
      const action = (value as Record<string, unknown>)[corner];
      if (typeof action === "string" && actions.includes(action as HotCornerAction))
        out[corner] = action as HotCornerAction;
    }
  }
  return out;
}

/** The corner box for OUTPUT dimensions, or null when the corner is off. */
export function cornerBox(corner: Corner, config: HotCornerConfig, width: number, height: number,
                          size = HOT_CORNER_SIZE): {x: number; y: number; width: number; height: number} | null {
  if (config[corner] === "none" || width < 1 || height < 1) return null;
  const w = Math.min(size, width), h = Math.min(size, height);
  const x = corner.endsWith("right") ? width - w : 0;
  const y = corner.startsWith("bottom") ? height - h : 0;
  return {x, y, width: w, height: h};
}
