import type { Rectangle } from "smoothium";

export type LayoutMode = "floating" | "columns" | "sliding";
export const LAYOUT_MODES: readonly LayoutMode[] = ["floating", "columns", "sliding"];

export type WidthPresetName = "third" | "half" | "two-thirds" | "full";
export const WIDTH_PRESETS: readonly number[] = [1 / 3, 1 / 2, 2 / 3, 1];

export function widthPresetValue(name?: string): number {
  switch (name) {
    case "third":
      return 1 / 3;
    case "two-thirds":
      return 2 / 3;
    case "full":
      return 1;
    case "half":
    default:
      return 0.5;
  }
}

export function nextLayoutMode(current: LayoutMode, step = 1): LayoutMode {
  const idx = LAYOUT_MODES.indexOf(current);
  const base = idx < 0 ? 0 : idx;
  return LAYOUT_MODES[(base + step + LAYOUT_MODES.length) % LAYOUT_MODES.length]!;
}

export function layoutModeLabel(mode: LayoutMode): string {
  switch (mode) {
    case "floating":
      return "Floating";
    case "columns":
      return "Columns";
    case "sliding":
      return "Sliding Tiles";
  }
}

export interface SlidingColumn {
  /** Top-to-bottom stacked window IDs inside this column (always non-empty). */
  windows: number[];
  /** Column width fraction of `(span + innerGap)` (0.2 .. 1.0). */
  width: number;
  /** Optional vertical height weights matching `windows`. */
  weights?: number[];
}

export interface SlidingStrip {
  columns: SlidingColumn[];
  /** Horizontal camera scroll offset (>= 0) in logical pixels. */
  camera: number;
}

export const emptyStrip: SlidingStrip = { columns: [], camera: 0 };

export interface StripLayout {
  /** Strip-local boxes (relative to strip origin x=0, before camera pan). */
  stripBoxes: Record<number, Rectangle>;
  /** Screen-local boxes (after subtracting `camera`, ready for mirrors/snapshots). */
  screenBoxes: Record<number, Rectangle>;
  /** Strip-local x coordinate of each column. */
  xs: number[];
  /** Pixel width of each column. */
  widths: number[];
  /** Total strip width in pixels. */
  total: number;
  /** Visible inner viewport span (`area.width - 2 * outerGap`). */
  span: number;
  /** Maximum valid camera scroll offset (`max(0, total - span)`). */
  maxCamera: number;
  /** Resolved camera offset keeping the focused column in view. */
  camera: number;
  /** Index of the column containing `focusedId`, or -1. */
  activeColumn: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function findWindowColumn(strip: SlidingStrip, windowId: number | null): { col: number; row: number } | null {
  if (windowId === null) return null;
  for (let c = 0; c < strip.columns.length; c++) {
    const row = strip.columns[c]!.windows.indexOf(windowId);
    if (row >= 0) return { col: c, row };
  }
  return null;
}

/**
 * Reconcile STRIP against the live tiled MEMBER_IDS on a workspace/output.
 * Closed or floated windows are removed; newly tiled windows are inserted
 * immediately to the right of the focused column (or appended at the end).
 */
export function syncStrip(
  strip: SlidingStrip | undefined,
  memberIds: readonly number[],
  focusedId: number | null,
  defaultWidth = 0.5,
  insertAfterId?: number | null,
): SlidingStrip {
  const base = strip ?? emptyStrip;
  const present = new Set(memberIds);
  const seen = new Set<number>();
  const columns: SlidingColumn[] = [];

  for (const col of base.columns) {
    const keptWindows: number[] = [];
    const keptWeights: number[] = [];
    col.windows.forEach((id, i) => {
      if (present.has(id) && !seen.has(id)) {
        seen.add(id);
        keptWindows.push(id);
        keptWeights.push(col.weights?.[i] ?? 1);
      }
    });
    if (keptWindows.length > 0) {
      columns.push({
        windows: keptWindows,
        width: clamp(col.width || defaultWidth, 0.2, 1),
        ...(keptWindows.length > 1 ? { weights: keptWeights } : {}),
      });
    }
  }

  const additions = memberIds.filter((id) => !seen.has(id));
  if (additions.length > 0) {
    // INSERT_AFTER_ID lets callers anchor after the previously focused window
    // when the focused window is itself new (it has no column to anchor on).
    const anchorId = insertAfterId ?? focusedId;
    const focusLoc = anchorId !== null && anchorId !== undefined
      ? columns.findIndex((c) => c.windows.includes(anchorId)) : -1;
    const insertAt = focusLoc >= 0 ? focusLoc + 1 : columns.length;
    const width = clamp(defaultWidth, 0.2, 1);
    const newCols = additions.map((id) => ({ windows: [id], width }));
    columns.splice(insertAt, 0, ...newCols);
  }

  return { columns, camera: Math.max(0, base.camera || 0) };
}

/** Compute exact pixel width of a column with fraction P inside SPAN with INNER_GAP. */
export function columnPixelWidth(proportion: number, span: number, innerGap: number): number {
  if (proportion >= 0.99) return Math.max(1, Math.round(span));
  const raw = (span + innerGap) * proportion - innerGap;
  return Math.round(clamp(raw, Math.min(180, span), span));
}

/**
 * Lay out every column of STRIP horizontally with OUTER_GAP and INNER_GAP,
 * stacking multiple windows vertically within a column and solving the camera
 * offset so the focused column is cleanly visible.
 */
export function layoutStrip(
  strip: SlidingStrip,
  area: Rectangle,
  outerGap: number,
  innerGap: number,
  focusedId: number | null,
  centerActive = false,
): StripLayout {
  const span = Math.max(1, Math.round(area.width - 2 * outerGap));
  const fullHeight = Math.max(1, Math.round(area.height - 2 * outerGap));
  const xs: number[] = [];
  const widths: number[] = [];
  let cursor = 0;

  for (const col of strip.columns) {
    const w = columnPixelWidth(col.width, span, innerGap);
    xs.push(cursor);
    widths.push(w);
    cursor += w + innerGap;
  }

  const total = widths.length ? Math.max(0, cursor - innerGap) : 0;
  const maxCamera = Math.max(0, total - span);
  const loc = findWindowColumn(strip, focusedId);
  const activeColumn = loc ? loc.col : -1;

  let camera = clamp(Math.round(strip.camera), 0, maxCamera);
  if (activeColumn >= 0) {
    const colLeft = xs[activeColumn]!;
    const colRight = colLeft + widths[activeColumn]!;
    if (centerActive) {
      camera = Math.round(clamp(colLeft + widths[activeColumn]! / 2 - span / 2, 0, maxCamera));
    } else {
      if (colLeft < camera) camera = colLeft;
      else if (colRight > camera + span) camera = colRight - span;
      camera = Math.round(clamp(camera, 0, maxCamera));
    }
  }

  const stripBoxes: Record<number, Rectangle> = {};
  const screenBoxes: Record<number, Rectangle> = {};

  strip.columns.forEach((col, c) => {
    const count = col.windows.length;
    const weights = col.windows.map((_, r) => Math.max(0.1, col.weights?.[r] ?? 1));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    const availH = Math.max(count, fullHeight - (count - 1) * innerGap);
    let y = area.y + outerGap;
    col.windows.forEach((id, r) => {
      const h =
        r === count - 1
          ? Math.max(1, Math.round(area.y + outerGap + fullHeight - y))
          : Math.max(1, Math.round((availH * weights[r]!) / totalWeight));
      const stripBox: Rectangle = {
        x: Math.round(area.x + outerGap + xs[c]!),
        y: Math.round(y),
        width: widths[c]!,
        height: h,
      };
      stripBoxes[id] = stripBox;
      screenBoxes[id] = { ...stripBox, x: stripBox.x - camera };
      y += h + innerGap;
    });
  });

  return { stripBoxes, screenBoxes, xs, widths, total, span, maxCamera, camera, activeColumn };
}

/** Return the window ID to focus when stepping left (-1) or right (+1) across columns. */
export function focusAdjacentColumn(strip: SlidingStrip, focusedId: number | null, delta: -1 | 1): number | null {
  if (!strip.columns.length) return null;
  const loc = findWindowColumn(strip, focusedId);
  if (!loc) return strip.columns[delta > 0 ? 0 : strip.columns.length - 1]!.windows[0] ?? null;
  const targetCol = clamp(loc.col + delta, 0, strip.columns.length - 1);
  if (targetCol === loc.col) return null;
  const col = strip.columns[targetCol]!;
  return col.windows[Math.min(loc.row, col.windows.length - 1)] ?? col.windows[0] ?? null;
}

/** Return the window ID above (-1) or below (+1) within a stacked column. */
export function focusInColumn(strip: SlidingStrip, focusedId: number | null, delta: -1 | 1): number | null {
  const loc = findWindowColumn(strip, focusedId);
  if (!loc) return null;
  const col = strip.columns[loc.col]!;
  const nextRow = clamp(loc.row + delta, 0, col.windows.length - 1);
  return nextRow === loc.row ? null : (col.windows[nextRow] ?? null);
}

/** Swap the focused column with its left (-1) or right (+1) neighbor. */
export function moveColumn(strip: SlidingStrip, focusedId: number | null, delta: -1 | 1): SlidingStrip {
  const loc = findWindowColumn(strip, focusedId);
  if (!loc) return strip;
  const next = loc.col + delta;
  if (next < 0 || next >= strip.columns.length) return strip;
  const columns = [...strip.columns];
  const [moved] = columns.splice(loc.col, 1);
  columns.splice(next, 0, moved!);
  return { ...strip, columns };
}

/** Cycle the focused column's width through WIDTH_PRESETS (1/3 -> 1/2 -> 2/3 -> 1). */
export function cycleColumnWidth(
  strip: SlidingStrip,
  focusedId: number | null,
  presets: readonly number[] = WIDTH_PRESETS,
): { strip: SlidingStrip; width: number } {
  const loc = findWindowColumn(strip, focusedId);
  if (!loc || !presets.length) return { strip, width: 0.5 };
  const current = strip.columns[loc.col]!.width;
  const nextPreset = presets.find((p) => p > current + 0.03) ?? presets[0]!;
  const columns = strip.columns.map((c, i) => (i === loc.col ? { ...c, width: nextPreset } : c));
  return { strip: { ...strip, columns }, width: nextPreset };
}

/** Update the column containing WINDOW_ID to a custom width fraction derived from PIXEL_WIDTH. */
export function resizeColumnPixelWidth(
  strip: SlidingStrip,
  windowId: number,
  pixelWidth: number,
  area: Rectangle,
  outerGap: number,
  innerGap: number,
): SlidingStrip {
  const loc = findWindowColumn(strip, windowId);
  if (!loc) return strip;
  const span = Math.max(1, area.width - 2 * outerGap);
  const fraction = clamp((pixelWidth + innerGap) / (span + innerGap), 0.2, 1);
  const snapped = Math.abs(fraction - 1) < 0.02 ? 1 : Number(fraction.toFixed(4));
  const columns = strip.columns.map((c, i) => (i === loc.col ? { ...c, width: snapped } : c));
  return { ...strip, columns };
}

/** Resize one window inside its stacked column to PIXEL_HEIGHT by weight. */
export function resizeStackWindow(
  strip: SlidingStrip,
  windowId: number,
  pixelHeight: number,
  area: Rectangle,
  outerGap: number,
  innerGap: number,
): SlidingStrip {
  const loc = findWindowColumn(strip, windowId);
  if (!loc || !Number.isFinite(pixelHeight)) return strip;
  const col = strip.columns[loc.col]!;
  if (col.windows.length <= 1) return strip;
  const laid = layoutStrip(strip, area, outerGap, innerGap, null, false);
  const heights = col.windows.map((id) => laid.stripBoxes[id]?.height ?? 0);
  const total = heights.reduce((sum, h) => sum + h, 0);
  if (total <= 0) return strip;
  const minH = 24;
  const desired = clamp(pixelHeight, minH, Math.max(minH, total - minH * (col.windows.length - 1)));
  const weights = col.windows.map((_, r) => Math.max(0.1, col.weights?.[r] ?? 1));
  const others = weights.reduce((sum, w, i) => (i === loc.row ? sum : sum + w), 0);
  weights[loc.row] = Math.max(0.1, (others * desired) / Math.max(1, total - desired));
  const columns = strip.columns.map((c, i) => (i === loc.col ? { ...c, weights } : c));
  return { ...strip, columns };
}

/**
 * Consume the focused window into the adjacent column (default left: -1) so
 * they stack vertically inside one column.
 */
export function consumeIntoColumn(strip: SlidingStrip, focusedId: number | null, direction: -1 | 1 = -1): SlidingStrip {
  const loc = findWindowColumn(strip, focusedId);
  if (!loc) return strip;
  const targetIdx = loc.col + direction;
  if (targetIdx < 0 || targetIdx >= strip.columns.length) return strip;
  const columns: SlidingColumn[] = strip.columns.map((c) => ({ ...c, windows: [...c.windows], ...(c.weights ? { weights: [...c.weights] } : {}) }));
  const source = columns[loc.col]!;
  const target = columns[targetIdx]!;
  const [winId] = source.windows.splice(loc.row, 1);
  if (source.weights) source.weights.splice(loc.row, 1);
  target.windows.push(winId!);
  target.weights = target.windows.map(() => 1);
  if (source.windows.length === 0) columns.splice(loc.col, 1);
  else if (source.windows.length === 1) delete source.weights;
  return { ...strip, columns };
}

/** Expel the focused window out of a stacked column into its own column to the right. */
export function expelFromColumn(strip: SlidingStrip, focusedId: number | null): SlidingStrip {
  const loc = findWindowColumn(strip, focusedId);
  if (!loc) return strip;
  const source = strip.columns[loc.col]!;
  if (source.windows.length <= 1) return strip;
  const columns: SlidingColumn[] = strip.columns.map((c) => ({ ...c, windows: [...c.windows], ...(c.weights ? { weights: [...c.weights] } : {}) }));
  const col = columns[loc.col]!;
  const [winId] = col.windows.splice(loc.row, 1);
  if (col.weights) col.weights.splice(loc.row, 1);
  if (col.windows.length === 1) delete col.weights;
  columns.splice(loc.col + 1, 0, { windows: [winId!], width: col.width });
  return { ...strip, columns };
}

/**
 * Scroll STRIP's persisted `camera` offset so the column containing WINDOW_ID
 * is cleanly revealed inside AREA, preserving the updated camera offset even
 * after focus moves elsewhere (e.g. another monitor or a docked window).
 * Returns STRIP unchanged when WINDOW_ID is null, not in STRIP, or already at
 * the target camera offset.
 */
export function scrollStripToWindow(
  strip: SlidingStrip,
  windowId: number | null,
  area: Rectangle,
  outerGap: number,
  innerGap: number,
  centerActive = false,
): SlidingStrip {
  if (windowId === null) return strip;
  if (!findWindowColumn(strip, windowId)) return strip;
  const laid = layoutStrip(strip, area, outerGap, innerGap, windowId, centerActive);
  return laid.camera === strip.camera ? strip : { ...strip, camera: laid.camera };
}

/** Structural equality check between two SlidingStrip snapshots. */
export function stripsEqual(a: SlidingStrip | undefined, b: SlidingStrip | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.camera !== b.camera || a.columns.length !== b.columns.length) return false;
  for (let i = 0; i < a.columns.length; i++) {
    const ca = a.columns[i]!;
    const cb = b.columns[i]!;
    if (ca.width !== cb.width || ca.windows.length !== cb.windows.length) return false;
    for (let j = 0; j < ca.windows.length; j++) {
      if (ca.windows[j] !== cb.windows[j]) return false;
    }
    const wa = ca.weights;
    const wb = cb.weights;
    if ((wa?.length ?? 0) !== (wb?.length ?? 0)) return false;
    if (wa && wb) {
      for (let j = 0; j < wa.length; j++) {
        if (wa[j] !== wb[j]) return false;
      }
    }
  }
  return true;
}

/** Manually pan the camera offset along the strip by DELTA_PX (e.g. from Super+Shift+Wheel). */
export function panStripCamera(
  strip: SlidingStrip,
  area: Rectangle,
  outerGap: number,
  innerGap: number,
  deltaPx: number,
): SlidingStrip {
  const laid = layoutStrip(strip, area, outerGap, innerGap, null, false);
  const camera = Math.round(clamp(strip.camera + deltaPx, 0, laid.maxCamera));
  return camera === strip.camera ? strip : { ...strip, camera };
}
