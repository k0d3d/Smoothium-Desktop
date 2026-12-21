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

/** The metadata sidecar saved beside a recording: every pen point with its
 * recording-time offset, so annotations can be replayed or burned in later. */
export function annotationsDocument(recording: string, output: string, width: number, height: number,
                                    points: readonly AnnotationPoint[]) {
  return {
    version: 1, recording, output, width, height,
    points: points.map(p => ({t: Number(p.t.toFixed(3)), x: p.x, y: p.y, stroke: p.stroke})),
  };
}

export interface Region { x: number; y: number; width: number; height: number; }

/** The rectangle between two drag points, in whole pixels. */
export function normalizeRegion(x0: number, y0: number, x1: number, y1: number): Region {
  const ax = Math.round(Math.min(x0, x1)), ay = Math.round(Math.min(y0, y1));
  return {x: ax, y: ay, width: Math.abs(Math.round(x1) - Math.round(x0)),
          height: Math.abs(Math.round(y1) - Math.round(y0))};
}

export function elapsedSeconds(state: State, now: number): number {
  return state.since === undefined ? 0 :
    Math.max(0, Math.floor(((state.pausedAt ?? now) - state.since - (state.pausedTotal ?? 0)) / 1000));
}

export function transition(state: State, message: Record<string, unknown>, now = Date.now()): State {
  switch (message.type) {
    case "picker": return {status:"picking"};
    case "countdown": return {status:"countdown", countdown:Number(message.seconds)};
    case "started": return {status:"recording", path:String(message.path), since:now, pausedTotal:0,
      audio:String(message.audio ?? ""), level:0};
    case "level": return {...state, level:Math.max(
      Math.min(1, Math.max(0, Number(message.peak) || 0)), (state.level ?? 0) * 0.75)};
    case "paused": return {...state, status:"paused", pausedAt:now};
    case "resumed": return {...state, status:"recording", pausedAt:undefined,
      pausedTotal:(state.pausedTotal ?? 0) + (state.pausedAt === undefined ? 0 : now - state.pausedAt)};
    case "saving": return {...state, status:"saving"};
    case "saved": return {status:"idle", path:String(message.path), seconds:Number(message.seconds)};
    case "exporting": return {...state, status:"exporting"};
    case "exported": return {status:"idle", path:state.path, seconds:state.seconds};
    case "cancelled": return {status:"idle"};
    case "error": return {status:"idle", error:String(message.message ?? "Recording failed") +
      (message.partial ? ` · Recovery file: ${message.partial}` : "")};
    default: return state;
  }
}
