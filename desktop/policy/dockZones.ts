import type { Rectangle } from "smoothium";

export type DockLayer = "desktop" | "ontop";

export interface DockZone {
  id: string;
  label: string;
  layer: DockLayer;
  /** Normalized 0..1 coordinates within output.workArea. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Optional output name restriction; undefined means available on every monitor. */
  output?: string;
}

export interface DockAssignment {
  zoneId: string;
  layer: DockLayer;
  output: string;
  activeAt: number;
}

export interface ResolvedDockZone {
  zone: DockZone;
  /** Outer zone rectangle in output-local pixels (includes header bar). */
  outer: Rectangle;
  /** Header / stacked-tab bar rectangle at top of the zone. */
  header: Rectangle;
  /** Inner rectangle for the live <Window> below the header bar. */
  content: Rectangle;
}

export const DOCK_HEADER_H = 28;
export const DOCK_TEAR_OFF_PX = 48;
export const DOCK_HEADER_DRAG_START_PX = 16;
export const DOCK_HEADER_REVEAL_SPAN_PX = 96;
export const DOCK_HANDLE_DRAG_START_PX = 6;
export const DOCK_HANDLE_REVEAL_SPAN_PX = 48;

/**
 * Progressive 0..1 reveal opacity for the Dock Drop Overlay based on pointer
 * drag distance from press origin. Returns 0 within the click deadzone so
 * clicking stacked tabs never flashes dock zones, then eases smoothly to 1
 * as the user drags further away.
 */
export function dockRevealProgress(distancePx: number, fromHeader: boolean): number {
  const start = fromHeader ? DOCK_HEADER_DRAG_START_PX : DOCK_HANDLE_DRAG_START_PX;
  const span = fromHeader ? DOCK_HEADER_REVEAL_SPAN_PX : DOCK_HANDLE_REVEAL_SPAN_PX;
  if (!Number.isFinite(distancePx) || distancePx <= start) return 0;
  const t = Math.max(0, Math.min(1, (distancePx - start) / span));
  // Smoothstep easing for tactile progressive fade-in.
  return Math.round((t * t * (3 - 2 * t)) * 1000) / 1000;
}

/**
 * Six balanced, non-overlapping default dock zones:
 * - Left & Bottom-Center: Layer 1 Desktop Docks (revealed via Super+D)
 * - Right & Top-Center: Layer 3 On-Top Docks (toggled via Super+`)
 */
export function defaultDockZones(): DockZone[] {
  return [
    {
      id: "desktop-top-left",
      label: "Top-Left",
      layer: "desktop",
      x: 0.02,
      y: 0.03,
      width: 0.3,
      height: 0.44,
    },
    {
      id: "desktop-bottom-left",
      label: "Bottom-Left",
      layer: "desktop",
      x: 0.02,
      y: 0.51,
      width: 0.3,
      height: 0.46,
    },
    {
      id: "desktop-center",
      label: "Center Widget",
      layer: "desktop",
      x: 0.34,
      y: 0.52,
      width: 0.32,
      height: 0.45,
    },
    {
      id: "ontop-top-center",
      label: "Top Scratchpad",
      layer: "ontop",
      x: 0.34,
      y: 0.03,
      width: 0.32,
      height: 0.45,
    },
    {
      id: "ontop-top-right",
      label: "Top-Right",
      layer: "ontop",
      x: 0.68,
      y: 0.03,
      width: 0.3,
      height: 0.44,
    },
    {
      id: "ontop-bottom-right",
      label: "Bottom-Right",
      layer: "ontop",
      x: 0.68,
      y: 0.51,
      width: 0.3,
      height: 0.46,
    },
  ];
}

export function zonesForOutput(
  zones: readonly DockZone[],
  outputName: string,
  layer?: DockLayer,
): DockZone[] {
  return zones.filter(
    (z) => (!z.output || z.output === outputName) && (!layer || z.layer === layer),
  );
}

export function defaultZoneForLayer(
  zones: readonly DockZone[],
  outputName: string,
  layer: DockLayer,
): DockZone {
  const candidates = zonesForOutput(zones, outputName, layer);
  const preferredId = layer === "ontop" ? "ontop-top-right" : "desktop-top-left";
  return (
    candidates.find((z) => z.id === preferredId) ??
    candidates[0] ??
    defaultDockZones().find((z) => z.layer === layer)!
  );
}

/** Resolve a normalized DockZone into whole-pixel outer/header/content rects inside workArea. */
export function resolveZoneBox(
  zone: DockZone,
  area: Rectangle,
  headerH = DOCK_HEADER_H,
): ResolvedDockZone {
  const x = Math.round(area.x + Math.max(0, Math.min(0.95, zone.x)) * area.width);
  const y = Math.round(area.y + Math.max(0, Math.min(0.95, zone.y)) * area.height);
  const maxW = Math.max(120, area.x + area.width - x);
  const maxH = Math.max(80, area.y + area.height - y);
  const width = Math.max(160, Math.min(maxW, Math.round(zone.width * area.width)));
  const height = Math.max(100, Math.min(maxH, Math.round(zone.height * area.height)));
  const clampedHeader = Math.min(headerH, Math.max(0, height - 48));
  const outer: Rectangle = { x, y, width, height };
  const header: Rectangle = { x, y, width, height: clampedHeader };
  const content: Rectangle = {
    x,
    y: y + clampedHeader,
    width,
    height: Math.max(48, height - clampedHeader),
  };
  return { zone, outer, header, content };
}

/** Hit-test output-local point (px, py) against dock zones; prefers smallest area on overlap. */
export function hitTestDockZone(
  zones: readonly DockZone[],
  area: Rectangle,
  outputName: string,
  px: number,
  py: number,
  layer?: DockLayer,
): ResolvedDockZone | null {
  let best: ResolvedDockZone | null = null;
  let bestArea = Infinity;
  for (const z of zonesForOutput(zones, outputName, layer)) {
    const resolved = resolveZoneBox(z, area);
    const { x, y, width, height } = resolved.outer;
    if (px >= x && px <= x + width && py >= y && py <= y + height) {
      const a = width * height;
      if (a < bestArea) {
        best = resolved;
        bestArea = a;
      }
    }
  }
  return best;
}

/** Group docked window IDs by zoneId for a specific output + layer, ordered by creation/stack order. */
export function dockedGroups(
  docked: Readonly<Record<number, DockAssignment>> | undefined,
  stack: readonly number[],
  outputName: string,
  layer: DockLayer,
): Map<string, { ids: number[]; activeId: number }> {
  const result = new Map<string, { ids: number[]; activeId: number }>();
  if (!docked) return result;
  const orderIndex = new Map(stack.map((id, i) => [id, i]));
  const byZone = new Map<string, number[]>();
  for (const [rawId, assign] of Object.entries(docked)) {
    const id = Number(rawId);
    if (!Number.isFinite(id) || !orderIndex.has(id)) continue;
    if (assign.output !== outputName || assign.layer !== layer) continue;
    const list = byZone.get(assign.zoneId) ?? [];
    list.push(id);
    byZone.set(assign.zoneId, list);
  }
  for (const [zoneId, ids] of byZone.entries()) {
    ids.sort((a, b) => a - b);
    let activeId = ids[0]!;
    let bestAt = -1;
    let bestRank = -1;
    for (const id of ids) {
      const at = docked[id]?.activeAt ?? 0;
      const rank = orderIndex.get(id) ?? -1;
      if (at > bestAt || (at === bestAt && rank > bestRank)) {
        bestAt = at;
        bestRank = rank;
        activeId = id;
      }
    }
    result.set(zoneId, { ids, activeId });
  }
  return result;
}

/** Whether a drag moved far enough from its start point to tear a docked window out of its zone. */
export function shouldTearOff(
  dx: number,
  dy: number,
  threshold = DOCK_TEAR_OFF_PX,
): boolean {
  return Math.hypot(dx, dy) >= threshold;
}

export function dockLayerLabel(layer: DockLayer): string {
  return layer === "desktop" ? "Desktop" : "On-Top";
}

/** Validate custom zones loaded from user settings, falling back to defaultDockZones(). */
export function normalizeDockZones(custom: unknown): DockZone[] {
  if (!Array.isArray(custom) || !custom.length) return defaultDockZones();
  const valid: DockZone[] = [];
  const seen = new Set<string>();
  for (const item of custom) {
    if (!item || typeof item !== "object") continue;
    const z = item as Record<string, unknown>;
    const id = typeof z.id === "string" ? z.id.trim() : "";
    const label = typeof z.label === "string" ? z.label.trim() : id;
    const layer = z.layer === "desktop" || z.layer === "ontop" ? z.layer : null;
    const x = Number(z.x);
    const y = Number(z.y);
    const width = Number(z.width);
    const height = Number(z.height);
    if (!id || seen.has(id) || !layer) continue;
    if (![x, y, width, height].every(Number.isFinite)) continue;
    if (width <= 0.08 || height <= 0.08) continue;
    seen.add(id);
    valid.push({
      id,
      label: label || id,
      layer,
      x: Math.max(0, Math.min(0.92, x)),
      y: Math.max(0, Math.min(0.92, y)),
      width: Math.max(0.1, Math.min(1, width)),
      height: Math.max(0.1, Math.min(1, height)),
      ...(typeof z.output === "string" && z.output.trim() ? { output: z.output.trim() } : {}),
    });
  }
  return valid.length ? valid : defaultDockZones();
}
