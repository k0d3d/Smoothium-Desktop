import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { useEffect, useState, useSyncExternalStore } from "react";
import { copyToClipboard } from "smoothium";
import helper from "../../system/helpers/recorderd.py?url";
import type { ServiceProps } from "../../shell/Plugins.js";
import {
  annotationsDocument,
  canStart,
  elapsedSeconds,
  shapesToLegacyPoints,
  transition,
  type AnnotationShape,
  type Region,
  type State,
} from "./state.js";

export interface RecordingItem {
  path: string;
  name: string;
  bytes: number;
  mtime: number;
  annotations: number;
}

export const recordingsDir = join(process.env.XDG_VIDEOS_DIR || join(homedir(), "Videos"), "Smoothium");

/* ---- Recorder state store ---- */
let state: State = { status: "idle" };
const listeners = new Set<() => void>();
let notifyUser: ServiceProps["notify"] | null = null;
let libraryVersion = 0;
const libraryListeners = new Set<() => void>();

function emitState(): void {
  for (const listener of listeners) listener();
}

function bumpLibrary(): void {
  libraryVersion++;
  for (const listener of libraryListeners) listener();
}

export function setNotifyChannel(notify: ServiceProps["notify"] | null): void {
  notifyUser = notify;
}

export function update(patch: Partial<State>): void {
  state = { ...state, ...patch };
  emitState();
}

export function useRecorder(): State {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function useLibraryVersion(): number {
  return useSyncExternalStore(
    listener => {
      libraryListeners.add(listener);
      return () => libraryListeners.delete(listener);
    },
    () => libraryVersion,
  );
}

export function useElapsed(recorder: State): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (recorder.status !== "recording") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [recorder.status]);
  return elapsedSeconds(recorder, now);
}

/* ---- Annotation store (survives HUD remounts, supports Undo/Redo) ---- */
export interface AnnotationStoreState {
  shapes: AnnotationShape[];
  redoStack: AnnotationShape[];
}

let annotationState: AnnotationStoreState = { shapes: [], redoStack: [] };
let shapeSeq = 0;
let annotationFrame = { output: "", width: 0, height: 0 };
const annotationListeners = new Set<() => void>();

function emitAnnotations(): void {
  for (const l of annotationListeners) l();
}

export function useAnnotations(): AnnotationStoreState {
  return useSyncExternalStore(
    l => {
      annotationListeners.add(l);
      return () => annotationListeners.delete(l);
    },
    () => annotationState,
  );
}

export function setAnnotationFrame(output: string, width: number, height: number): void {
  annotationFrame = { output, width, height };
}

export function nextShapeId(): number {
  shapeSeq += 1;
  return shapeSeq;
}

export function commitShape(shape: AnnotationShape): void {
  annotationState = {
    shapes: [...annotationState.shapes, shape],
    redoStack: [],
  };
  emitAnnotations();
}

export function undoAnnotation(): void {
  if (!annotationState.shapes.length) return;
  const last = annotationState.shapes[annotationState.shapes.length - 1]!;
  annotationState = {
    shapes: annotationState.shapes.slice(0, -1),
    redoStack: [...annotationState.redoStack, last],
  };
  emitAnnotations();
}

export function redoAnnotation(): void {
  if (!annotationState.redoStack.length) return;
  const restored = annotationState.redoStack[annotationState.redoStack.length - 1]!;
  annotationState = {
    shapes: [...annotationState.shapes, restored],
    redoStack: annotationState.redoStack.slice(0, -1),
  };
  emitAnnotations();
}

export function clearAnnotations(): void {
  if (!annotationState.shapes.length && !annotationState.redoStack.length) return;
  annotationState = { shapes: [], redoStack: [] };
  shapeSeq = 0;
  emitAnnotations();
}

function saveAnnotationMetadata(recording: string): void {
  if (!annotationState.shapes.length) return;
  const file = recording.replace(/\.mp4$/i, ".annotations.json");
  const legacyPoints = shapesToLegacyPoints(annotationState.shapes);
  const doc = annotationsDocument(
    recording,
    annotationFrame.output,
    annotationFrame.width,
    annotationFrame.height,
    legacyPoints,
    annotationState.shapes,
  );
  try {
    writeFileSync(file, JSON.stringify(doc, null, 2) + "\n", { mode: 0o600 });
  } catch (error) {
    console.warn("[recorder] could not save annotation metadata:", error);
  }
  clearAnnotations();
}

/* ---- Region selection state ---- */
let selectingRegion = false;
const regionListeners = new Set<() => void>();

export function setSelectingRegion(value: boolean): void {
  selectingRegion = value;
  for (const listener of regionListeners) listener();
}

export function useSelectingRegion(): boolean {
  return useSyncExternalStore(
    listener => {
      regionListeners.add(listener);
      return () => regionListeners.delete(listener);
    },
    () => selectingRegion,
  );
}

/* ---- Library actions ---- */
export function listRecordings(limit = 30): RecordingItem[] {
  try {
    return readdirSync(recordingsDir)
      .filter(name => name.endsWith(".mp4"))
      .map(name => {
        const path = join(recordingsDir, name);
        const { size, mtimeMs } = statSync(path);
        let annotations = 0;
        try {
          const sidecar = JSON.parse(readFileSync(path.replace(/\.mp4$/i, ".annotations.json"), "utf8"));
          annotations = Array.isArray(sidecar.shapes)
            ? sidecar.shapes.length
            : Array.isArray(sidecar.points)
              ? sidecar.points.length
              : 0;
        } catch {}
        return { path, name, bytes: size, mtime: mtimeMs, annotations };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit);
  } catch {
    return [];
  }
}

export function openInSystem(targetPath: string): void {
  try {
    if (targetPath === recordingsDir && !existsSync(recordingsDir)) {
      mkdirSync(recordingsDir, { recursive: true, mode: 0o700 });
    }
    const child = spawn("xdg-open", [targetPath], { stdio: "ignore", detached: true });
    child.unref();
  } catch (error) {
    console.warn("[recorder] could not open path:", error);
  }
}

export function copyRecordingPath(path: string): void {
  copyToClipboard(path);
  notifyUser?.({ title: "Path copied", body: path, transient: true }, { always: true });
}

export function deleteRecording(path: string): void {
  try {
    if (existsSync(path)) unlinkSync(path);
    const sidecar = path.replace(/\.mp4$/i, ".annotations.json");
    if (existsSync(sidecar)) unlinkSync(sidecar);
    if (state.path === path) update({ path: undefined, seconds: undefined });
    bumpLibrary();
  } catch (error) {
    notifyUser?.({ title: "Could not delete recording", body: String(error) }, { always: true });
  }
}

/* ---- Daemon IPC ---- */
let daemonProcess: ChildProcessWithoutNullStreams | null = null;

function daemon(): ChildProcessWithoutNullStreams {
  if (daemonProcess && daemonProcess.exitCode === null) return daemonProcess;
  const child = spawn("/usr/bin/python3", ["-I", helper], { stdio: ["pipe", "pipe", "pipe"] });
  daemonProcess = child;
  child.stdout.setEncoding("utf8");
  createInterface({ input: child.stdout }).on("line", line => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    state = transition(state, message);
    emitState();
    if (message.type === "started") {
      clearAnnotations();
    } else if (message.type === "saved") {
      const path = String(message.path);
      saveAnnotationMetadata(path);
      bumpLibrary();
      notifyUser?.({ title: "Recording saved", body: path }, { always: true });
    } else if (message.type === "exported") {
      bumpLibrary();
      notifyUser?.({ title: "Export saved", body: String(message.path) }, { always: true });
    } else if (message.type === "warning") {
      console.debug("[recorder]", message.message);
    } else if (message.type === "error") {
      notifyUser?.({ title: "Recording failed", body: state.error }, { always: true });
    }
  });
  child.stderr.setEncoding("utf8");
  createInterface({ input: child.stderr }).on("line", line => {
    console.debug("[recorder]", line);
  });
  const failed = (error: Error) => {
    if (daemonProcess !== child) return;
    state = transition(state, { type: "error", message: error.message });
    emitState();
  };
  child.on("error", failed);
  child.stdin.on("error", failed);
  child.on("exit", () => {
    if (daemonProcess !== child) return;
    daemonProcess = null;
    if (state.status !== "idle") {
      update({ status: "idle", since: undefined, error: "The recorder stopped unexpectedly." });
    }
  });
  return child;
}

function send(command: Record<string, unknown>): void {
  daemon().stdin.write(JSON.stringify(command) + "\n");
}

export function shutdownDaemon(): void {
  daemonProcess?.stdin.end('{"cmd":"quit"}\n');
}

export function startRecording(settings: Record<string, unknown>): void {
  if (!canStart(state)) return;
  update({ status: "picking", error: undefined });
  const region = settings.region as Region | undefined;
  send({
    cmd: "start",
    audio: settings.audio ?? "system",
    fps: settings.fps ?? 30,
    source: settings.source ?? "monitor",
    countdown: settings.countdown ?? 3,
    encoder: settings.encoder ?? "auto",
    ...(region ? { region } : {}),
  });
}

export function stopRecording(): void {
  if (state.status === "idle" || state.status === "saving") return;
  update({ status: "saving" });
  send({ cmd: "stop" });
}

export function toggleRecording(settings: Record<string, unknown>): void {
  if (state.status === "exporting") return;
  if (state.status !== "idle") stopRecording();
  else startRecording(settings);
}

export function exportRecording(format: "webm" | "gif", trimStart: number, path: string | undefined = state.path): void {
  if (state.status !== "idle" || !path) return;
  update({ status: "exporting", error: undefined });
  send({ cmd: "export", path, format, start: trimStart });
}

/** Pause/resume only: when idle (or busy) this is a no-op and never starts the engine. */
export function togglePause(): void {
  if (state.status === "recording") send({ cmd: "pause" });
  else if (state.status === "paused") send({ cmd: "resume" });
}
