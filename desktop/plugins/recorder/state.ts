export type Status = "idle" | "picking" | "countdown" | "recording" | "paused" | "saving" | "exporting";

export interface State {
  status: Status;
  path?: string;
  since?: number;
  pausedAt?: number;
  pausedTotal?: number;
  countdown?: number;
  seconds?: number;
  audio?: string;
  level?: number;
  error?: string;
}

export const canStart = (state: State): boolean => state.status === "idle";

export interface AnnotationPoint { t: number; x: number; y: number; stroke: number; }

export type AnnotationTool = "pen" | "highlighter" | "arrow" | "rect" | "ellipse";

export interface Pt { x: number; y: number; }

export interface AnnotationShape {
  id: number;
  tool: AnnotationTool;
  color: string;
  width: number;
  opacity: number;
  t: number;
  /** Freehand samples (pen/highlighter) or [start, end] endpoints (arrow/rect/ellipse). */
  points: Pt[];
}

export const ANNOTATION_COLORS = [
  { id: "coral", label: "Coral", hex: "#F7768E" },
  { id: "amber", label: "Amber", hex: "#E5A50A" },
  { id: "mint", label: "Mint", hex: "#9ECE6A" },
  { id: "cyan", label: "Cyan", hex: "#7DCFFF" },
  { id: "snow", label: "Snow", hex: "#F2F4F8" },
] as const;

export const ANNOTATION_WIDTHS = [
  { id: "fine", label: "S", size: 4 },
  { id: "medium", label: "M", size: 7 },
  { id: "bold", label: "L", size: 12 },
] as const;

/** The metadata sidecar saved beside a recording: every pen point with its
 * recording-time offset, so annotations can be replayed or burned in later. */
export function annotationsDocument(
  recording: string,
  output: string,
  width: number,
  height: number,
  points: readonly AnnotationPoint[],
  shapes?: readonly AnnotationShape[],
) {
  const base = {
    version: 1,
    recording,
    output,
    width,
    height,
    points: points.map(p => ({ t: Number(p.t.toFixed(3)), x: p.x, y: p.y, stroke: p.stroke })),
  };
  if (shapes && shapes.length) {
    return { ...base, shapes };
  }
  return base;
}

export interface Region { x: number; y: number; width: number; height: number; }

/** The rectangle between two drag points, in whole pixels. */
export function normalizeRegion(x0: number, y0: number, x1: number, y1: number): Region {
  const ax = Math.round(Math.min(x0, x1)), ay = Math.round(Math.min(y0, y1));
  return {
    x: ax,
    y: ay,
    width: Math.abs(Math.round(x1) - Math.round(x0)),
    height: Math.abs(Math.round(y1) - Math.round(y0)),
  };
}

/**
 * Render-ready stroke geometry from raw drag samples: two Chaikin
 * corner-cutting passes soften direction changes, then the polyline is
 * densified to at most SPACING px between points so separated samples
 * render as one continuous line. Endpoints are preserved; the raw samples
 * (kept in metadata) are untouched.
 */
export function smoothedPoints(raw: readonly Pt[], spacing = 2.5): Pt[] {
  if (!raw.length) return [];
  let pts: Pt[] = raw.map(p => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < 2 && pts.length > 2; pass++) {
    const next: Pt[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  const out: Pt[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.floor(dist / spacing));
    for (let s = 1; s <= steps; s++) {
      out.push({ x: a.x + (b.x - a.x) * s / steps, y: a.y + (b.y - a.y) * s / steps });
    }
  }
  return out;
}

/** Sample a straight line segment (used for arrow shaft and arrowheads). */
export function linePoints(a: Pt, b: Pt, spacing = 3): Pt[] {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 1) return [{ x: a.x, y: a.y }];
  const steps = Math.max(1, Math.ceil(dist / spacing));
  const out: Pt[] = [];
  for (let s = 0; s <= steps; s++) {
    out.push({ x: a.x + (b.x - a.x) * (s / steps), y: a.y + (b.y - a.y) * (s / steps) });
  }
  return out;
}

/** Sample an arrow (shaft + two angled wing tips) as renderable dots. */
export function arrowPoints(start: Pt, end: Pt, strokeWidth = 7): Pt[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return [{ x: start.x, y: start.y }];
  const spacing = Math.max(2.5, strokeWidth * 0.42);
  const headLen = Math.max(16, Math.min(34, len * 0.28 + strokeWidth * 1.4));
  const angle = Math.atan2(dy, dx);
  const spread = 0.48; // ~27.5 degrees
  const wingA: Pt = {
    x: end.x - headLen * Math.cos(angle - spread),
    y: end.y - headLen * Math.sin(angle - spread),
  };
  const wingB: Pt = {
    x: end.x - headLen * Math.cos(angle + spread),
    y: end.y - headLen * Math.sin(angle + spread),
  };
  return [
    ...linePoints(start, end, spacing),
    ...linePoints(end, wingA, spacing),
    ...linePoints(end, wingB, spacing),
  ];
}

/** Flatten rich annotation shapes into legacy AnnotationPoint[] for sidecar replay. */
export function shapesToLegacyPoints(shapes: readonly AnnotationShape[]): AnnotationPoint[] {
  const out: AnnotationPoint[] = [];
  for (const shape of shapes) {
    for (const p of shape.points) {
      out.push({ t: shape.t, x: Math.round(p.x), y: Math.round(p.y), stroke: shape.id });
    }
  }
  return out;
}

/** Format recording duration as MM:SS. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(s / 60);
  return `${String(minutes).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Human-friendly file size readout. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Parse Smoothium-<YYYYMMDD>T<HHMMSS>-<id>.mp4 into a readable title, falling back to basename. */
export function friendlyRecordingName(filename: string): string {
  const match = /^Smoothium-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/i.exec(filename);
  if (!match) return filename.replace(/\.mp4$/i, "");
  const [, y, m, d, hh, mm] = match;
  const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
  const month = dt.toLocaleString("en-US", { month: "short" });
  return `${month} ${Number(d)} · ${hh}:${mm}`;
}

export function elapsedSeconds(state: State, now: number): number {
  return state.since === undefined
    ? 0
    : Math.max(0, Math.floor(((state.pausedAt ?? now) - state.since - (state.pausedTotal ?? 0)) / 1000));
}

export function transition(state: State, message: Record<string, unknown>, now = Date.now()): State {
  switch (message.type) {
    case "picker": return { status: "picking" };
    case "countdown": return { status: "countdown", countdown: Number(message.seconds) };
    case "started": return {
      status: "recording",
      path: String(message.path),
      since: now,
      pausedTotal: 0,
      audio: String(message.audio ?? ""),
      level: 0,
    };
    case "level": return {
      ...state,
      level: Math.max(Math.min(1, Math.max(0, Number(message.peak) || 0)), (state.level ?? 0) * 0.75),
    };
    case "paused": return { ...state, status: "paused", pausedAt: now };
    case "resumed": return {
      ...state,
      status: "recording",
      pausedAt: undefined,
      pausedTotal: (state.pausedTotal ?? 0) + (state.pausedAt === undefined ? 0 : now - state.pausedAt),
    };
    case "saving": return { ...state, status: "saving" };
    case "saved": return { status: "idle", path: String(message.path), seconds: Number(message.seconds) };
    case "exporting": return { ...state, status: "exporting" };
    case "exported": return { status: "idle", path: state.path, seconds: state.seconds };
    case "cancelled": return { status: "idle" };
    case "error": return {
      status: "idle",
      error: String(message.message ?? "Recording failed") +
        (message.partial ? ` · Recovery file: ${message.partial}` : ""),
    };
    default: return state;
  }
}
