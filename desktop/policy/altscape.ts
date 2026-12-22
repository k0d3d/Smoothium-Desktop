export const layouts = [
  "grid",
  "strip",
  "carousel",
  "ring",
  "list",
  "overview",
  "stack",
  "dock",
  "compact",
  "spread",
  "columns",
  "fan",
] as const;

export type Layout = (typeof layouts)[number];
export type Scope = "all" | "current" | "other" | number;
export type MonitorScope = "all" | "current";
export type Direction = "left" | "right" | "up" | "down";
export type ScrollMode = "edge-switch" | "ctrl-windows";

export type ScrollAction =
  | { kind: "select"; index: number }
  | { kind: "step"; delta: -1 | 1 }
  | { kind: "workspace"; workspaceId: number; edge: "first" | "last" }
  | { kind: "none" };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowItem {
  id: number;
  title: string;
  appId: string;
  width: number;
  height: number;
  workspace: number;
  /** Name of the output this window is on, when supplied by the desktop. */
  monitor?: string;
  /** Monitor-local window box when supplied by the desktop. */
  box?: Rect;
  /** Dock zone assignment when the window is pinned to a Desktop or On-Top dock layer. */
  dock?: { zoneId: string; layer: "desktop" | "ontop"; opacity?: number };
  frame: Rect;
}

export interface PanelCell {
  id: number;
  box: Rect;
  content: Rect;
}

export interface DropTarget {
  id: number;
  box: Rect;
  margin?: number;
}

export interface CardCell {
  id: number;
  title: string;
  appId: string;
  workspace: number;
  /** Final visual bounding box within `room`. */
  box: Rect;
  /** Unscaled base frame centered on `box` for GPU-scale-driven layouts. */
  base: Rect;
  /** Live mirror placement in screen coordinates (inside `box`). */
  mirror: Rect;
  /** Live mirror placement in local coordinates relative to `base`. */
  baseMirror: Rect;
  /** 2D Z-axis rotation in degrees. */
  angle: number;
  /** 3D Y-axis CoverFlow tilt in degrees. */
  rotateY: number;
  /** Uniform GPU scale applied around `base` center to yield `box`. */
  scale: number;
  /** Depth/distance opacity multiplier (0..1). */
  opacity: number;
  /** Paint order (higher draws on top). */
  z: number;
  /** Reserved caption height inside `base`. */
  caption: number;
  /** Expanded preview rect on the right for the `list` layout. */
  detail?: Rect;
}

export function appLabel(appId: string): string {
  const last = appId.split(".").at(-1) || appId;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export function matches(w: WindowItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [w.title, w.appId, appLabel(w.appId)].some((s) => s.toLowerCase().includes(q));
}

export function ordered(
  windows: readonly WindowItem[],
  stack: readonly number[],
  active: number,
  scope: Scope,
  monitorScope: MonitorScope = "all",
  currentMonitor = "",
): WindowItem[] {
  const rank = new Map(stack.map((id, i) => [id, i]));
  return windows
    .filter(
      (w) =>
        (scope === "all" ||
          (scope === "other"
            ? w.workspace !== active
            : w.workspace === (scope === "current" ? active : scope))) &&
        (monitorScope === "all" || w.monitor === currentMonitor),
    )
    .sort((a, b) => (rank.get(b.id) ?? -1) - (rank.get(a.id) ?? -1));
}

/**
 * Windows to draw inside a workspace preview thumbnail, filtered to the active
 * monitor when `monitorScope === "current"` and sorted back-to-front so the
 * frontmost window renders on top.
 */
export function previewWindowsForWorkspace(
  windows: readonly WindowItem[],
  stack: readonly number[],
  workspaceId: number,
  monitorScope: MonitorScope = "all",
  currentMonitor = "",
): WindowItem[] {
  const rank = new Map(stack.map((id, i) => [id, i]));
  return windows
    .filter(
      (w) =>
        w.workspace === workspaceId &&
        (monitorScope !== "current" || !currentMonitor || w.monitor === currentMonitor),
    )
    .sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1));
}

/**
 * Normalized 0..1 frame for a window inside a workspace preview thumbnail.
 * When `monitorScope === "current"`, projects onto the single monitor's own
 * dimensions instead of the combined multi-monitor bounding box.
 */
export function workspacePreviewFrame(
  w: WindowItem,
  monitorScope: MonitorScope | undefined,
  monitorWidth: number,
  monitorHeight: number,
): Rect {
  if (monitorScope === "current" && w.box && monitorWidth > 0 && monitorHeight > 0) {
    const bx1 = w.box.x;
    const by1 = w.box.y;
    const bx2 = w.box.x + w.box.width;
    const by2 = w.box.y + w.box.height;
    const y1 = Math.max(0, Math.min(monitorHeight, by1));
    const y2 = Math.max(0, Math.min(monitorHeight, by2));
    const ny = y1 / monitorHeight;
    const nh = Math.max(0.08, (y2 - y1) / monitorHeight);
    if (bx2 <= 0) return { x: 0, y: ny, width: 0.08, height: nh };
    if (bx1 >= monitorWidth) return { x: 0.92, y: ny, width: 0.08, height: nh };
    const x1 = Math.max(0, Math.min(monitorWidth, bx1));
    const x2 = Math.max(0, Math.min(monitorWidth, bx2));
    return {
      x: x1 / monitorWidth,
      y: ny,
      width: Math.max(0.06, (x2 - x1) / monitorWidth),
      height: nh,
    };
  }
  const f = w.frame;
  const fx1 = f.x;
  const fx2 = f.x + f.width;
  const fy1 = f.y;
  const fy2 = f.y + f.height;
  if (fx1 >= 0 && fx2 <= 1 && fy1 >= 0 && fy2 <= 1) return f;
  const y1 = Math.max(0, Math.min(1, fy1));
  const y2 = Math.max(0, Math.min(1, fy2));
  const ny = y1;
  const nh = Math.max(0.08, y2 - y1);
  if (fx2 <= 0) return { x: 0, y: ny, width: 0.08, height: nh };
  if (fx1 >= 1) return { x: 0.92, y: ny, width: 0.08, height: nh };
  const x1 = Math.max(0, Math.min(1, fx1));
  const x2 = Math.max(0, Math.min(1, fx2));
  return {
    x: x1,
    y: ny,
    width: Math.max(0.06, x2 - x1),
    height: nh,
  };
}

export function slice(count: number, selected: number, max: number): { start: number; end: number } {
  const start = Math.max(0, Math.min(count - max, selected - Math.floor(max / 2)));
  return { start, end: Math.min(count, start + max) };
}

/** Whether hovering a card should move keyboard selection in LAYOUT. */
export function hoverSelects(layout: Layout): boolean {
  return layout !== "carousel" && layout !== "ring" && layout !== "stack";
}

/** Whether LAYOUT is navigated in 2D (Up/Down move between rows). */
export function isGridLayout(layout: Layout): boolean {
  return (
    layout === "grid" ||
    layout === "spread" ||
    layout === "overview" ||
    layout === "columns" ||
    layout === "compact"
  );
}

/** Whether LAYOUT arranges windows along a focused sequence where mouse scrolling naturally cycles windows. */
export function isWindowCycleLayout(layout: Layout): boolean {
  return !isGridLayout(layout);
}

/**
 * Decide how a discrete vertical mouse-wheel notch should act inside Altscape.
 *
 * - In switcher mode: always steps through windows.
 * - In overview mode with `scrollMode === "edge-switch"` (Option A):
 *   On window-cycling layouts (carousel, strip, ring, stack, fan, dock, list),
 *   scrolling steps through windows until reaching the first/last window, then
 *   crosses into the adjacent workspace in that direction (landing on its first
 *   window when scrolling forward, or its last window when scrolling backward).
 *   Ctrl+Scroll switches workspaces directly on cycle layouts, or cycles windows
 *   on grid layouts.
 * - In overview mode with `scrollMode === "ctrl-windows"` (Option B):
 *   Plain scroll always switches workspaces; Ctrl+Scroll cycles windows.
 */
export function resolveAltscapeScroll(params: {
  mode: "overview" | "switcher";
  layout: Layout;
  scrollMode: ScrollMode;
  scope: Scope;
  direction: -1 | 1;
  ctrl: boolean;
  selected: number;
  count: number;
  wsOrder: readonly number[];
  activeWs: number;
}): ScrollAction {
  const { mode, layout, scrollMode, scope, direction, ctrl, selected, count, wsOrder, activeWs } = params;
  if (mode === "switcher") return count > 0 ? { kind: "step", delta: direction } : { kind: "none" };

  const wsIdx = wsOrder.indexOf(activeWs);
  const nextWs = wsIdx >= 0 ? wsOrder[wsIdx + direction] : undefined;
  const edge: "first" | "last" = direction > 0 ? "first" : "last";

  // Option B: Ctrl + Scroll cycles windows, plain Scroll cycles workspaces.
  if (scrollMode === "ctrl-windows") {
    if (ctrl) return count > 0 ? { kind: "step", delta: direction } : { kind: "none" };
    return nextWs !== undefined ? { kind: "workspace", workspaceId: nextWs, edge: "first" } : { kind: "none" };
  }

  // Option A (default): On window-cycling layouts, scroll windows until edge, then switch workspace.
  if (isWindowCycleLayout(layout)) {
    if (ctrl) {
      return nextWs !== undefined ? { kind: "workspace", workspaceId: nextWs, edge: "first" } : { kind: "none" };
    }
    if (count <= 0) {
      return nextWs !== undefined ? { kind: "workspace", workspaceId: nextWs, edge } : { kind: "none" };
    }
    const nextIndex = selected + direction;
    if (nextIndex >= 0 && nextIndex < count) {
      return { kind: "select", index: nextIndex };
    }
    // Past the first/last window: switch workspace when viewing a single workspace;
    // when viewing all workspaces together, wrap around the carousel seamlessly.
    if (scope === "current" || typeof scope === "number") {
      return nextWs !== undefined ? { kind: "workspace", workspaceId: nextWs, edge } : { kind: "none" };
    }
    return { kind: "step", delta: direction };
  }

  // Spatial/grid layouts: plain scroll switches workspaces, Ctrl+Scroll cycles windows.
  if (ctrl) return count > 0 ? { kind: "step", delta: direction } : { kind: "none" };
  return nextWs !== undefined ? { kind: "workspace", workspaceId: nextWs, edge: "first" } : { kind: "none" };
}

/**
 * Choose which window should receive focus when clicking outside any window in
 * Overview to enter ACTIVE_WS:
 * 1. The highlighted window if it belongs to ACTIVE_WS.
 * 2. Otherwise the most recently focused (top-of-stack) window on ACTIVE_WS.
 * 3. Otherwise `undefined` (empty workspace — simply dismiss Overview).
 */
export function pickWorkspaceFocus(
  activeWs: number,
  selected: Pick<WindowItem, "id" | "workspace"> | undefined,
  windows: readonly Pick<WindowItem, "id" | "workspace">[],
  stack: readonly number[],
): number | undefined {
  if (selected && selected.workspace === activeWs) return selected.id;
  for (let i = stack.length - 1; i >= 0; i--) {
    const id = stack[i]!;
    if (windows.some((w) => w.id === id && w.workspace === activeWs)) return id;
  }
  return windows.find((w) => w.workspace === activeWs)?.id;
}

/** Shortest continuous ring turn from CURRENT toward TARGET across COUNT items. */
export function shortestTurn(current: number, target: number, count: number): number {
  if (count <= 1) return target;
  const mod = ((current % count) + count) % count;
  let delta = target - mod;
  if (delta > count / 2) delta -= count;
  if (delta < -count / 2) delta += count;
  return current + delta;
}

/** Hit-test a pointer position against workspace drop targets; returns target ID or null. */
export function dropWorkspace(targets: readonly DropTarget[], x: number, y: number): number | null {
  for (const target of targets) {
    const m = target.margin ?? 0;
    const { box } = target;
    if (
      x >= box.x - m &&
      x <= box.x + box.width + m &&
      y >= box.y - m &&
      y <= box.y + box.height + m
    ) {
      return target.id;
    }
  }
  return null;
}

export interface OutputBox {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Hit-test a drag pointer (in `source` output-local coordinates) against other monitors.
 * Returns the destination output when the pointer crosses onto a different monitor, else null.
 */
export function dropMonitor<T extends OutputBox>(
  outputs: readonly T[] | undefined,
  source: T | undefined,
  px: number,
  py: number,
): T | null {
  if (!source || !outputs || outputs.length < 2) return null;
  const gx = source.x + px;
  const gy = source.y + py;
  const hit = outputs.find(
    (o) => gx >= o.x && gx < o.x + o.width && gy >= o.y && gy < o.y + o.height,
  );
  if (!hit || hit.name === source.name) return null;
  return hit;
}

/**
 * Spatial navigation across rendered cards. In 2D layouts, Up/Down/Left/Right
 * jump to the nearest visual neighbor in that cone; returns -1 if none.
 */
export function neighbor(
  cards: readonly Pick<CardCell, "id" | "box">[],
  orderIds: readonly number[],
  selectedId: number,
  direction: Direction,
): number {
  const current = cards.find((c) => c.id === selectedId);
  if (!current) return -1;
  const cx = current.box.x + current.box.width / 2;
  const cy = current.box.y + current.box.height / 2;
  let bestId = -1;
  let bestScore = Infinity;

  for (const card of cards) {
    if (card.id === selectedId) continue;
    const x = card.box.x + card.box.width / 2;
    const y = card.box.y + card.box.height / 2;
    const dx = x - cx;
    const dy = y - cy;

    let primary = 0;
    let secondary = 0;
    if (direction === "right") {
      if (dx <= 4) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (direction === "left") {
      if (dx >= -4) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (direction === "down") {
      if (dy <= 4) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      bestId = card.id;
    }
  }
  return bestId < 0 ? -1 : orderIds.indexOf(bestId);
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function center(r: Rect, width: number, height: number): Rect {
  return { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height };
}

function clampRect(r: Rect, bounds: Rect): Rect {
  const width = Math.min(r.width, bounds.width);
  const height = Math.min(r.height, bounds.height);
  return {
    x: clamp(r.x, bounds.x, bounds.x + bounds.width - width),
    y: clamp(r.y, bounds.y, bounds.y + bounds.height - height),
    width,
    height,
  };
}

export function project(r: Rect, f: Rect): Rect {
  return {
    x: r.x + r.width * f.x,
    y: r.y + r.height * f.y,
    width: r.width * f.width,
    height: r.height * f.height,
  };
}

function fit(r: Rect, aspect: number): Rect {
  const safe = Math.max(0.1, aspect);
  const width = Math.min(r.width, r.height * safe);
  return center(r, width, width / safe);
}

/** Largest cols x rows grid of aspect-ratio boxes that fits in W x H. */
export function bestGrid(
  n: number,
  aspect: number,
  w: number,
  h: number,
  gap: number,
  head: number,
): { cols: number; rows: number; bw: number; bh: number } {
  let best = { cols: 1, rows: 1, bw: 0, bh: 0 };
  if (n <= 0 || w <= 0 || h <= 0) return best;
  const safe = Math.max(0.1, aspect);
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let bw = (w - gap * (cols - 1)) / cols;
    let bh = (h - gap * (rows - 1)) / rows - head;
    if (bw <= 0 || bh <= 0) continue;
    if (bw / bh > safe) bw = bh * safe;
    else bh = bw / safe;
    if (bw > best.bw) best = { cols, rows, bw, bh };
  }
  return best;
}

/**
 * Mission Control / Expose row packing: binary-searches the largest uniform row
 * height so every window keeps its real aspect ratio in centered rows.
 */
export function spreadRows(
  aspects: readonly number[],
  w: number,
  h: number,
  gap: number,
  maxH: number,
): { rowH: number; boxes: Rect[] } {
  const n = aspects.length;
  if (n <= 0 || w <= 0 || h <= 0) return { rowH: 0, boxes: [] };
  const rowsFor = (rh: number): number[][] => {
    const rows: number[][] = [];
    let row: number[] = [];
    let used = 0;
    for (let i = 0; i < n; i++) {
      const bw = rh * aspects[i];
      if (row.length > 0 && used + gap + bw > w) {
        rows.push(row);
        row = [];
        used = 0;
      }
      used += (row.length > 0 ? gap : 0) + bw;
      row.push(i);
    }
    if (row.length > 0) rows.push(row);
    return rows;
  };
  const fits = (rh: number): boolean => {
    const rows = rowsFor(rh);
    if (rows.length * rh + (rows.length - 1) * gap > h) return false;
    for (const r of rows) {
      if (r.length === 1 && rh * aspects[r[0]] > w) return false;
    }
    return true;
  };
  let lo = 1;
  let hi = Math.min(h, maxH > 0 ? maxH : h);
  if (!fits(lo)) lo = 0.5;
  for (let k = 0; k < 32; k++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  const rh = lo;
  const rows = rowsFor(rh);
  const boxes: Rect[] = new Array(n);
  const total = rows.length * rh + (rows.length - 1) * gap;
  let y = (h - total) / 2;
  for (const r of rows) {
    let rw = (r.length - 1) * gap;
    for (const i of r) rw += Math.min(w, rh * aspects[i]);
    let x = (w - rw) / 2;
    for (const i of r) {
      const bw = Math.min(w, rh * aspects[i]);
      boxes[i] = { x, y, width: bw, height: rh };
      x += bw + gap;
    }
    y += rh + gap;
  }
  return { rowH: rh, boxes };
}

/** Workspace desktop panels for Overview and Columns. */
export function panels(
  room: Rect,
  spaces: readonly number[],
  columns: boolean,
  gap: number,
  aspect = 16 / 9,
): PanelCell[] {
  const n = spaces.length;
  if (n === 0) return [];
  const g = Math.min(gap, (room.width / Math.max(1, n)) * 0.25, 24);
  if (columns) {
    const colGap = Math.max(g * 1.5, 16);
    const label = Math.min(28, Math.max(18, room.height * 0.07));
    const maxCol = Math.min((room.width - colGap * (n - 1)) / n, Math.max(256, room.width * 0.34));
    const totalW = n * maxCol + (n - 1) * colGap;
    const startX = room.x + (room.width - totalW) / 2;
    return spaces.map((id, i) => {
      const x = startX + i * (maxCol + colGap);
      return {
        id,
        box: { x, y: room.y, width: maxCol, height: room.height },
        content: { x, y: room.y + label, width: maxCol, height: Math.max(12, room.height - label) },
      };
    });
  }
  const label = Math.min(28, Math.max(14, room.height * 0.06));
  const best = bestGrid(n, aspect, room.width, room.height, g, label);
  const cellH = best.bh + label;
  const totalH = best.rows * cellH + (best.rows - 1) * g;
  const startY = room.y + (room.height - totalH) / 2;
  return spaces.map((id, i) => {
    const row = Math.floor(i / best.cols);
    const col = i % best.cols;
    const inRow = Math.min(best.cols, n - row * best.cols);
    const rowW = inRow * best.bw + (inRow - 1) * g;
    const x = room.x + (room.width - rowW) / 2 + col * (best.bw + g);
    const y = startY + row * (cellH + g);
    return {
      id,
      box: { x, y, width: best.bw, height: cellH },
      content: { x, y: y + label, width: best.bw, height: best.bh },
    };
  });
}

function mirrorInBox(box: Rect, aspect: number, caption: number): Rect {
  const pad = Math.min(3, box.width * 0.025, box.height * 0.025);
  const innerW = Math.max(1, box.width - 2 * pad);
  const innerH = Math.max(1, box.height - 2 * pad - caption);
  return fit({ x: box.x + pad, y: box.y + pad, width: innerW, height: innerH }, aspect);
}

/** Fit a card box tightly around a window's aspect ratio plus its caption strip. */
function hugAspect(slot: Rect, aspect: number, caption: number): Rect {
  const pad = Math.min(3, slot.width * 0.025, slot.height * 0.025);
  const availW = Math.max(1, slot.width - pad * 2);
  const availH = Math.max(1, slot.height - pad * 2 - caption);
  const safe = clamp(aspect, 0.62, 2.25);
  const mw = Math.min(availW, availH * safe);
  const mh = mw / safe;
  const w = Math.min(slot.width, mw + pad * 2);
  const h = Math.min(slot.height, mh + pad * 2 + caption);
  return center(slot, w, h);
}

function localMirror(base: Rect, aspect: number, caption: number): Rect {
  const m = mirrorInBox(base, aspect, caption);
  return { x: m.x - base.x, y: m.y - base.y, width: m.width, height: m.height };
}

/** Local thumbnail rect on the left of a `list` row card. */
function listRowMirror(base: Rect, aspect: number): Rect {
  const pad = Math.min(6, base.height * 0.12);
  const thumbH = Math.max(1, base.height - pad * 2);
  const thumbW = Math.max(1, Math.min(base.width * 0.36, thumbH * 1.65));
  return fit({ x: pad, y: pad, width: thumbW, height: thumbH }, aspect);
}

export function cells(
  items: readonly WindowItem[],
  room: Rect,
  layout: Layout,
  gap: number,
  preview: number,
  selected = 0,
  spaces: readonly number[] = [],
  titles = false,
  screenAspect = 16 / 9,
  turn?: number,
): CardCell[] {
  const n = items.length;
  if (n === 0) return [];
  const { width: W, height: H } = room;
  const g = Math.min(gap, W * 0.06, H * 0.08);
  const captionAllowed = titles && !["compact", "overview", "list", "dock"].includes(layout);
  const captionH = (w: number, h: number) => (captionAllowed && w >= 54 && h >= 68 ? 26 : 0);
  const roomAspect = Math.max(0.25, W / Math.max(1, H));

  // Precompute shared layout metrics.
  const groups =
    layout === "overview" || layout === "columns"
      ? panels(room, spaces, layout === "columns", g, screenAspect)
      : [];

  // Grid: crisp uniform 16:10 grid with aspect-balanced columns (architectural alignment).
  const gridRatio = 1.56;
  const gridFit =
    layout === "grid"
      ? (() => {
          const cap = captionAllowed ? 26 : 0;
          const want = Math.min(preview, W);
          let best = { cols: 1, w: 0, h: 0, score: Infinity };
          for (let cols = 1; cols <= n; cols++) {
            const rows = Math.ceil(n / cols);
            const maxW = (W - g * (cols - 1)) / cols;
            const maxH = (H - g * (rows - 1)) / rows - cap;
            if (maxW <= 0 || maxH <= 0) continue;
            const cardW = Math.min(want, maxW, maxH * gridRatio);
            const cardH = cardW / gridRatio + cap;
            const gridW = cols * cardW + (cols - 1) * g;
            const gridH = rows * cardH + (rows - 1) * g;
            const ratio = gridW / Math.max(1, gridH) / roomAspect;
            const balance = Math.max(ratio, 1 / Math.max(0.01, ratio));
            const empty = rows * cols - n;
            const score = balance + empty * 0.25;
            if (cardW > best.w + 0.5 || (Math.abs(cardW - best.w) <= 0.5 && score < best.score)) {
              best = { cols, w: cardW, h: cardH, score };
            }
          }
          const rows = Math.ceil(n / best.cols);
          const totalH = rows * best.h + (rows - 1) * g;
          return { ...best, rows, startY: room.y + (H - totalH) / 2 };
        })()
      : null;

  // Columns: uniform card size across all workspace columns, top-aligned beneath headers.
  const columnsFit =
    layout === "columns" && groups.length > 0
      ? (() => {
          const padX = Math.min(10, groups[0].content.width * 0.06);
          const padY = 8;
          const colInnerW = Math.max(12, groups[0].content.width - padX * 2);
          const colInnerH = Math.max(12, groups[0].content.height - padY * 2);
          let tallest = 1;
          for (const sp of spaces) {
            const c = items.filter((w) => w.workspace === sp).length;
            if (c > tallest) tallest = c;
          }
          const colGap = Math.min(g, (colInnerH * 0.18) / Math.max(1, tallest));
          const cap = captionAllowed ? 26 : 0;
          const maxH = (colInnerH - Math.max(0, tallest - 1) * colGap) / tallest;
          const cardW = Math.min(preview, colInnerW, Math.max(12, (maxH - cap) * 1.56));
          const cardH = Math.min(maxH, cardW / 1.56 + cap);
          return { cardW, cardH, colGap, padY };
        })()
      : null;

  // Compact: widescreen-balanced equal cards inside one centered glass tray (Cmd+Tab style).
  const compactRatio = 1.6;
  const compactFit =
    layout === "compact"
      ? (() => {
          const pad = Math.min(12, W * 0.04, H * 0.06);
          const titleReserve = titles ? Math.min(30, H * 0.14) : 0;
          const availW = Math.max(24, W - pad * 2);
          const availH = Math.max(24, H - pad * 2 - titleReserve);
          const want = Math.min(preview * 0.85, availW);
          const targetAspect = Math.max(1.8, roomAspect * 1.15);
          let best = { cols: Math.max(1, n), w: 0, h: 0, score: Infinity };
          for (let cols = 1; cols <= n; cols++) {
            const rows = Math.ceil(n / cols);
            const maxW = (availW - g * (cols - 1)) / cols;
            const maxH = (availH - g * (rows - 1)) / rows;
            if (maxW <= 0 || maxH <= 0) continue;
            const cardW = Math.min(want, maxW, maxH * compactRatio);
            const cardH = cardW / compactRatio;
            const gridW = cols * cardW + (cols - 1) * g;
            const gridH = rows * cardH + (rows - 1) * g;
            const ratio = gridW / Math.max(1, gridH) / targetAspect;
            const balance = Math.max(ratio, 1 / Math.max(0.01, ratio));
            const empty = rows * cols - n;
            const score = balance + empty * 0.3;
            if (cardW > best.w + 0.5 || (Math.abs(cardW - best.w) <= 0.5 && score < best.score)) {
              best = { cols, w: cardW, h: cardH, score };
            }
          }
          const rows = Math.ceil(n / best.cols);
          const totalH = rows * best.h + (rows - 1) * g;
          return { ...best, rows, startY: room.y + (H - titleReserve - totalH) / 2 };
        })()
      : null;

  // Spread: true Mission Control / Expose binary-search row packing.
  const spreadFit =
    layout === "spread"
      ? (() => {
          const spreadGap = Math.max(g, Math.min(16, W * 0.02));
          const aspects = items.map((w) => clamp(Math.max(1, w.width) / Math.max(1, w.height), 0.4, 3));
          const maxH = Math.max(48, H * (n <= 2 ? 0.62 : 0.72));
          return spreadRows(aspects, W, H, spreadGap, maxH);
        })()
      : null;

  // Dock: true macOS parabolic magnification wave packed tightly with uniform gaps.
  const dockFit =
    layout === "dock"
      ? (() => {
          const grow = 1.65;
          const mags = items.map((_, i) => 1 + (grow - 1) * Math.max(0, 1 - Math.abs(i - selected) / 2.2));
          const dockGap = Math.min(Math.max(g, 8), (W * 0.22) / Math.max(1, n));
          const ratio = 1.56;
          const sumMag = mags.reduce((a, b) => a + b, 0);
          const slotBaseW = Math.max(
            12,
            Math.min(
              preview * 0.68,
              (W - Math.max(0, n - 1) * dockGap) / Math.max(1, sumMag),
              (H * 0.82 * ratio) / grow,
            ),
          );
          const slotBaseH = slotBaseW / ratio;
          const maxW = slotBaseW * grow;
          const maxH = slotBaseH * grow;
          const huggedMaxes = items.map((w) => {
            const asp = clamp(Math.max(1, w.width) / Math.max(1, w.height), 0.62, 2.25);
            return hugAspect({ x: 0, y: 0, width: maxW, height: maxH }, asp, 0);
          });
          const visWidths = huggedMaxes.map((hm, i) => hm.width * (mags[i] / grow));
          const rowW = visWidths.reduce((a, b) => a + b, 0) + Math.max(0, n - 1) * dockGap;
          const baseline = room.y + H - Math.min(22, H * 0.07);
          const xs: number[] = [];
          let cx = room.x + (W - rowW) / 2;
          for (let i = 0; i < n; i++) {
            xs.push(cx);
            cx += visWidths[i] + dockGap;
          }
          return { mags, grow, huggedMaxes, xs, baseline };
        })()
      : null;

  // Fan: circular arc around pivot below the hand, balanced spacing for 5+ cards.
  const fanFit =
    layout === "fan"
      ? (() => {
          const step = n <= 1 ? 0 : Math.min(11, 84 / (n - 1));
          const half = ((step * Math.max(0, n - 1)) / 2) * (Math.PI / 180);
          const arm = 2.8;
          const ratio = 0.64;
          const cap = captionAllowed ? 26 : 0;
          const maxWByWidth = W / (2 * arm * Math.sin(half) + 1.24);
          const maxWByHeight = (H - cap) / (arm * (1 - Math.cos(half)) + ratio * 1.32);
          const cardW = Math.max(24, Math.min(preview * 0.96, maxWByWidth, maxWByHeight));
          const cardH = Math.min(H, cardW * ratio + cap);
          const reach = cardW * arm;
          const pull = Math.min(cardH * 0.24, Math.max(0, (H - cardH) * 0.34));
          const arcSpan = reach * (1 - Math.cos(half)) + cardH + pull;
          const topY = room.y + (H - arcSpan) / 2;
          const pivotY = topY + pull + cardH / 2 + reach;
          return { step, cardW, cardH, reach, pull, pivotY };
        })()
      : null;

  // Strip: uniform centered single horizontal row (consistent card height).
  const stripFit =
    layout === "strip"
      ? (() => {
          const cap = captionAllowed ? 26 : 0;
          const ratio = 1.56;
          const cardW = Math.max(
            18,
            Math.min(preview, (W - Math.max(0, n - 1) * g) / n, (H - cap) * ratio),
          );
          const cardH = Math.min(H, cardW / ratio + cap);
          const totalW = n * cardW + Math.max(0, n - 1) * g;
          const startX = room.x + (W - totalW) / 2;
          const y = room.y + (H - cardH) / 2;
          return { cardW, cardH, startX, y };
        })()
      : null;

  // Carousel: 3D CoverFlow with linear offset (no teleport wrap!).
  const carouselFit =
    layout === "carousel"
      ? (() => {
          const cap = captionAllowed ? 26 : 0;
          const ratio = 0.64;
          const baseW = Math.max(40, Math.min(preview * 1.48, W * 0.44, (H - cap) / ratio));
          const baseH = Math.min(H, baseW * ratio + cap);
          const maxReach = Math.max(0, (W - baseW) / 2);
          const maxD = Math.max(1, selected, n - 1 - selected);
          const rawMax = baseW * 0.66 + Math.max(0, maxD - 1) * baseW * 0.3;
          const spreadScale = rawMax > 0 && rawMax > maxReach ? maxReach / rawMax : 1;
          return { baseW, baseH, spreadScale };
        })()
      : null;

  // Stack: layered deck with left peel-off.
  const stackFit =
    layout === "stack"
      ? (() => {
          const cap = captionAllowed ? 26 : 0;
          const ratio = 0.64;
          const baseW = Math.max(44, Math.min(preview * 1.65, W * 0.52, ((H - cap) * 0.88) / ratio));
          const baseH = Math.min(H, baseW * ratio + cap);
          const baseX = room.x + (W - baseW) / 2 - Math.min(baseW * 0.14, (W - baseW) * 0.22);
          const baseY = room.y + (H - baseH) / 2 + Math.min(baseH * 0.08, (H - baseH) * 0.22);
          return { baseW, baseH, baseX, baseY };
        })()
      : null;

  // Ring: smooth circular carousel with selected at top.
  const ringFit =
    layout === "ring"
      ? (() => {
          const cap = captionAllowed ? 26 : 0;
          const ratio = 0.64;
          const side = Math.min(W, H);
          const boost = 1.12;
          const baseW = Math.max(
            24,
            Math.min(
              preview * 0.84,
              W * 0.26,
              ((H - cap) * 0.36) / ratio,
              n > 1 ? ((Math.PI * side * 0.68) / n) * 0.88 : preview,
            ),
          );
          const baseH = Math.min(H / boost, baseW * ratio + cap);
          const rx = Math.max(0, Math.min((W - baseW * boost) * 0.46, (H - baseH * boost) * 0.62));
          const ry = Math.max(0, (H - baseH * boost) * 0.44);
          return { baseW, baseH, boost, rx, ry };
        })()
      : null;

  // List: structured sidebar list on the left + framed detail preview on the right.
  const listFit =
    layout === "list"
      ? (() => {
          const colW = Math.max(44, Math.min(preview * 1.15, W * 0.25));
          const listGap = Math.min(Math.max(g * 0.65, 6), (H * 0.22) / Math.max(1, n));
          const rowH = Math.min(62, Math.max(16, (H - 16 - Math.max(0, n - 1) * listGap) / n));
          const totalH = n * rowH + Math.max(0, n - 1) * listGap;
          const startY = room.y + (H - totalH) / 2;
          const detailGap = Math.max(g * 2, Math.min(28, W * 0.03));
          const detailArea: Rect = {
            x: room.x + colW + detailGap,
            y: room.y,
            width: Math.max(24, W - colW - detailGap),
            height: H,
          };
          return { colW, rowH, listGap, startY, detailArea };
        })()
      : null;

  return items.map((w, i) => {
    const active = i === selected;
    const aspect = clamp(Math.max(1, w.width) / Math.max(1, w.height), 0.35, 3.2);
    let angle = 0;
    let rotateY = 0;
    let scale = 1;
    let opacity = 1;
    let z = active ? n + 10 : n - i;
    let box: Rect;
    let base: Rect;

    switch (layout) {
      case "overview": {
        const panel = groups.find((p) => p.id === w.workspace) ?? groups[0];
        const projected = project(panel.content, w.frame);
        const inset = Math.min(2, projected.width * 0.04, projected.height * 0.04);
        box = clampRect(
          {
            x: projected.x + inset,
            y: projected.y + inset,
            width: Math.max(10, projected.width - inset * 2),
            height: Math.max(10, projected.height - inset * 2),
          },
          panel.content,
        );
        base = box;
        break;
      }
      case "columns": {
        const panel = groups.find((p) => p.id === w.workspace) ?? groups[0];
        const cf = columnsFit!;
        const group = items.filter((v) => v.workspace === w.workspace);
        const gi = group.indexOf(w);
        const startY = panel.content.y + cf.padY;
        box = clampRect(
          {
            x: panel.content.x + (panel.content.width - cf.cardW) / 2,
            y: startY + gi * (cf.cardH + cf.colGap),
            width: cf.cardW,
            height: cf.cardH,
          },
          room,
        );
        base = box;
        break;
      }
      case "grid": {
        const gf = gridFit!;
        const row = Math.floor(i / gf.cols);
        const col = i % gf.cols;
        const inRow = Math.min(gf.cols, n - row * gf.cols);
        const rowW = inRow * gf.w + (inRow - 1) * g;
        box = clampRect(
          {
            x: room.x + (W - rowW) / 2 + col * (gf.w + g),
            y: gf.startY + row * (gf.h + g),
            width: gf.w,
            height: gf.h,
          },
          room,
        );
        base = box;
        break;
      }
      case "spread": {
        const sb = spreadFit!.boxes[i];
        box = clampRect(
          { x: room.x + sb.x, y: room.y + sb.y, width: sb.width, height: sb.height },
          room,
        );
        base = box;
        break;
      }
      case "compact": {
        const cf = compactFit!;
        const row = Math.floor(i / cf.cols);
        const col = i % cf.cols;
        const inRow = Math.min(cf.cols, n - row * cf.cols);
        const rowW = inRow * cf.w + (inRow - 1) * g;
        box = clampRect(
          {
            x: room.x + (W - rowW) / 2 + col * (cf.w + g),
            y: cf.startY + row * (cf.h + g),
            width: cf.w,
            height: cf.h,
          },
          room,
        );
        base = box;
        break;
      }
      case "strip": {
        const sf = stripFit!;
        box = clampRect(
          { x: sf.startX + i * (sf.cardW + g), y: sf.y, width: sf.cardW, height: sf.cardH },
          room,
        );
        base = box;
        break;
      }
      case "dock": {
        const df = dockFit!;
        const mag = df.mags[i];
        const huggedMax = df.huggedMaxes[i];
        scale = mag / df.grow;
        const w_i = huggedMax.width * scale;
        const h_i = huggedMax.height * scale;
        box = clampRect({ x: df.xs[i], y: df.baseline - h_i, width: w_i, height: h_i }, room);
        base = {
          x: box.x + (box.width - huggedMax.width) / 2,
          y: box.y + (box.height - huggedMax.height) / 2,
          width: huggedMax.width,
          height: huggedMax.height,
        };
        z = active ? n + 10 : Math.round(mag * 10);
        break;
      }
      case "carousel": {
        const cf = carouselFit!;
        const d = i - selected;
        const ad = Math.abs(d);
        z = n + 10 - Math.round(ad * 2);
        scale = Math.max(0.58, 1 - Math.min(ad, 3.2) * 0.13);
        rotateY = d === 0 ? 0 : clamp(-d * 34, -52, 52);
        opacity = ad <= 2.4 ? 1 : Math.max(0, 1 - (ad - 2.4) * 0.48);
        const hugged = hugAspect(
          { x: 0, y: 0, width: cf.baseW, height: cf.baseH },
          aspect,
          captionH(cf.baseW, cf.baseH),
        );
        const dx =
          Math.sign(d) *
          (Math.min(ad, 1) * cf.baseW * 0.66 + Math.max(0, ad - 1) * cf.baseW * 0.3) *
          cf.spreadScale;
        const visW = hugged.width * scale;
        const visH = hugged.height * scale;
        box = clampRect(
          {
            x: room.x + W / 2 + dx - visW / 2,
            y: room.y + (H - visH) / 2,
            width: visW,
            height: visH,
          },
          room,
        );
        base = {
          x: box.x + (box.width - hugged.width) / 2,
          y: box.y + (box.height - hugged.height) / 2,
          width: hugged.width,
          height: hugged.height,
        };
        break;
      }
      case "stack": {
        const sf = stackFit!;
        let d = i - selected;
        if (n > 2 && d < -1) d += n;
        if (d < 0) {
          z = n + 12;
          scale = 0.94;
          opacity = n <= 3 ? 0.28 : 0;
          angle = -3.5;
        } else {
          z = n + 10 - d;
          scale = Math.max(0.64, 1 - d * 0.075);
          opacity = Math.max(0, 1 - d * 0.18);
        }
        const hugged = hugAspect(
          { x: 0, y: 0, width: sf.baseW, height: sf.baseH },
          aspect,
          captionH(sf.baseW, sf.baseH),
        );
        const visW = hugged.width * scale;
        const visH = hugged.height * scale;
        const dx = d >= 0 ? d * sf.baseW * 0.17 : d * sf.baseW * 0.34;
        const dy = d >= 0 ? -d * sf.baseH * 0.065 : sf.baseH * 0.02;
        box = clampRect(
          {
            x: sf.baseX + dx + (sf.baseW - visW) / 2,
            y: sf.baseY + dy + (sf.baseH - visH) / 2,
            width: visW,
            height: visH,
          },
          room,
        );
        base = {
          x: box.x + (box.width - hugged.width) / 2,
          y: box.y + (box.height - hugged.height) / 2,
          width: hugged.width,
          height: hugged.height,
        };
        break;
      }
      case "ring": {
        const rf = ringFit!;
        const phase = turn ?? selected;
        const ang = ((i - phase) / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
        scale = active ? rf.boost : 1;
        z = active ? n + 10 : Math.round((Math.sin(ang) + 2) * 3);
        const hugged = hugAspect(
          { x: 0, y: 0, width: rf.baseW, height: rf.baseH },
          aspect,
          captionH(rf.baseW, rf.baseH),
        );
        const visW = hugged.width * scale;
        const visH = hugged.height * scale;
        const cx = n > 1 ? room.x + W / 2 + Math.cos(ang) * rf.rx : room.x + W / 2;
        const cy = n > 1 ? room.y + H / 2 + Math.sin(ang) * rf.ry : room.y + H / 2;
        box = clampRect({ x: cx - visW / 2, y: cy - visH / 2, width: visW, height: visH }, room);
        base = {
          x: box.x + (box.width - hugged.width) / 2,
          y: box.y + (box.height - hugged.height) / 2,
          width: hugged.width,
          height: hugged.height,
        };
        break;
      }
      case "fan": {
        const ff = fanFit!;
        const deg = (i - (n - 1) / 2) * ff.step;
        const rad = (deg * Math.PI) / 180;
        const out = ff.reach + (active ? ff.pull : 0);
        angle = active ? deg * 0.35 : deg;
        z = active ? n + 10 : i + 1;
        const cx = room.x + W / 2 + Math.sin(rad) * out;
        const cy = ff.pivotY - Math.cos(rad) * out;
        const slot = { x: cx - ff.cardW / 2, y: cy - ff.cardH / 2, width: ff.cardW, height: ff.cardH };
        box = clampRect(hugAspect(slot, aspect, captionH(slot.width, slot.height)), room);
        base = box;
        break;
      }
      case "list": {
        const lf = listFit!;
        box = clampRect(
          {
            x: room.x,
            y: lf.startY + i * (lf.rowH + lf.listGap),
            width: lf.colW,
            height: lf.rowH,
          },
          room,
        );
        base = box;
        break;
      }
    }

    const detail = active && layout === "list" ? fit(listFit!.detailArea, aspect) : undefined;
    const caption = captionH(base.width, base.height);
    const boxCaption = captionH(box.width, box.height);
    const baseMirror = layout === "list" ? listRowMirror(base, aspect) : localMirror(base, aspect, caption);
    const mirror =
      layout === "list"
        ? { x: box.x + baseMirror.x, y: box.y + baseMirror.y, width: baseMirror.width, height: baseMirror.height }
        : mirrorInBox(box, aspect, boxCaption);

    return {
      id: w.id,
      title: w.title || appLabel(w.appId),
      appId: w.appId,
      workspace: w.workspace,
      box,
      base,
      mirror,
      baseMirror,
      angle,
      rotateY,
      scale,
      opacity,
      z,
      caption,
      detail,
    };
  });
}
