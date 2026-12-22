import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { useSyncExternalStore } from "react";
import { coalesced, follow, latestOnly, run, Source } from "./source.js";
import { parseMicrophones, type MicrophoneInfo } from "../policy/microphones.js";
import { audioNodes } from "../policy/mixer.js";
import {
  clampAudioVolume,
  emptyAudioPrefs,
  parseAudioPrefs,
  planAudioReconcile,
  setDefaultAudioDevice,
  setDeviceAudioPref,
  type AudioDeviceKind,
  type AudioDevicePref,
  type AudioPrefs,
  type LiveAudioDevice,
} from "../policy/audioPrefs.js";

export interface VolumeInfo {
  /** Default output volume, 0..1 (may exceed 1 when amplified). */
  volume: number;
  muted: boolean;
  /** The default output's description, e.g. "Built-in Audio Analog Stereo". */
  device: string;
  /** Stable PipeWire node.name, e.g. "alsa_output.pci-0000_e5_00.6.analog-stereo". */
  nodeName?: string;
}

const sink = "@DEFAULT_AUDIO_SINK@";
const sourceNode = "@DEFAULT_AUDIO_SOURCE@";

const prefsDir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "smoothium");
const prefsPath = join(prefsDir, "audio-devices.json");

function loadAudioPrefs(): AudioPrefs {
  try {
    if (!existsSync(prefsPath)) return emptyAudioPrefs();
    return parseAudioPrefs(readFileSync(prefsPath, "utf8"));
  } catch {
    return emptyAudioPrefs();
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function writeAudioPrefsNow(prefs: AudioPrefs): void {
  try {
    mkdirSync(prefsDir, { recursive: true, mode: 0o700 });
    const temp = `${prefsPath}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(prefs, null, 2), { mode: 0o600 });
    renameSync(temp, prefsPath);
  } catch (error) {
    console.warn("[sound] failed to save audio device preferences:", error);
  }
}

let audioPrefs: AudioPrefs = loadAudioPrefs();
let seenNodeIds = new Set<string>();
let startupReconciled = false;
let reconcileInFlight = false;
const restoringUntil = new Map<string, number>();

function commitAudioPrefs(next: AudioPrefs, immediate = false): void {
  if (next === audioPrefs) return;
  audioPrefs = next;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (immediate) {
    writeAudioPrefsNow(audioPrefs);
  } else {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeAudioPrefsNow(audioPrefs);
    }, 250);
  }
}

function markRestoring(nodeName: string, ms = 1200): void {
  if (!nodeName) return;
  restoringUntil.set(nodeName, Date.now() + ms);
}

function activeRestoringNames(now = Date.now()): Set<string> {
  const names = new Set<string>();
  for (const [name, until] of restoringUntil.entries()) {
    if (until > now) names.add(name);
    else restoringUntil.delete(name);
  }
  return names;
}

/** Read remembered preference for a PipeWire node.name, if any. */
export function rememberedAudioDevice(nodeName: string): AudioDevicePref | undefined {
  return audioPrefs.devices[nodeName.trim()];
}

async function readVolume(): Promise<VolumeInfo | null> {
  const [level, details] = await Promise.all([
    run("wpctl", ["get-volume", sink]),
    run("wpctl", ["inspect", sink]),
  ]);
  const match = level?.match(/Volume:\s*([\d.]+)/);
  if (!match) return null;
  return {
    volume: Number(match[1]),
    muted: level!.includes("[MUTED]"),
    device: details?.match(/node\.description = "([^"]*)"/)?.[1] ?? "Output",
    nodeName: details?.match(/node\.name = "([^"]*)"/)?.[1],
  };
}

async function readDefaultSourceMeta(): Promise<{ nodeName?: string; device: string; volume?: number; muted: boolean } | null> {
  const [level, details] = await Promise.all([
    run("wpctl", ["get-volume", sourceNode]),
    run("wpctl", ["inspect", sourceNode]),
  ]);
  const match = level?.match(/Volume:\s*([\d.]+)/);
  if (!match) return null;
  return {
    volume: Number(match[1]),
    muted: level!.includes("[MUTED]"),
    device: details?.match(/node\.description = "([^"]*)"/)?.[1] ?? "Input",
    nodeName: details?.match(/node\.name = "([^"]*)"/)?.[1],
  };
}

async function reconcileAudioDevices(): Promise<void> {
  if (reconcileInFlight) return;
  reconcileInFlight = true;
  try {
    const [graph, sinkDetails, sourceDetails] = await Promise.all([
      run("pw-dump", []),
      run("wpctl", ["inspect", sink]),
      run("wpctl", ["inspect", sourceNode]),
    ]);
    if (!graph) return;
    let parsed: ReturnType<typeof audioNodes>;
    try {
      parsed = audioNodes(JSON.parse(graph), sinkDetails ?? "", sourceDetails ?? "");
    } catch {
      return;
    }
    const liveDevices: LiveAudioDevice[] = parsed
      .filter((n) => n.kind === "Output" || n.kind === "Input")
      .map((n) => ({
        id: n.id,
        nodeName: n.nodeName,
        name: n.name,
        kind: n.kind === "Input" ? "source" : "sink",
        active: n.active,
        volume: n.volume,
        muted: n.muted,
      }));
    if (!liveDevices.length) return;

    const isStartup = !startupReconciled;
    startupReconciled = true;
    const plan = planAudioReconcile(audioPrefs, liveDevices, seenNodeIds, {
      isStartup,
      restoringNames: activeRestoringNames(),
    });
    seenNodeIds = plan.nextSeenIds;

    if (plan.changed) {
      commitAudioPrefs(plan.nextPrefs);
    }

    for (const action of plan.apply) {
      markRestoring(action.nodeName);
      if (action.volume !== undefined) {
        await run("wpctl", ["set-volume", action.id, action.volume.toFixed(3)]);
      }
      if (action.muted !== undefined) {
        await run("wpctl", ["set-mute", action.id, action.muted ? "1" : "0"]);
      }
    }

    for (const def of plan.setDefault) {
      markRestoring(def.nodeName);
      await run("wpctl", ["set-default", def.id]);
    }
  } finally {
    reconcileInFlight = false;
  }
}

const volume = new Source<VolumeInfo | null>(null, (source) => {
  const refresh = coalesced(() => void readVolume().then((value) => source.set(value)), 80);
  const reconcile = coalesced(() => void reconcileAudioDevices(), 180);
  refresh();
  reconcile();
  // pw-mon prints the graph once, then one block per change.
  const stop = follow("pw-mon", ["-N"], (line) => {
    if (line.startsWith("changed:")) {
      refresh();
      reconcile();
    } else if (line.startsWith("added:") || line.startsWith("removed:")) {
      refresh();
      reconcile();
    }
  });
  return () => {
    refresh.cancel();
    reconcile.cancel();
    stop();
  };
});

/** The default output's volume; null until known or without PipeWire. */
export function useVolume(): VolumeInfo | null {
  return useSyncExternalStore(volume.subscribe, volume.read);
}

const applyVolume = latestOnly((level: number) =>
  run("wpctl", ["set-volume", sink, level.toFixed(3)]),
);

function rememberDefaultSink(patch: { volume?: number; muted?: boolean }): void {
  const cur = volume.value;
  if (cur?.nodeName) {
    markRestoring(cur.nodeName, 900);
    commitAudioPrefs(
      setDeviceAudioPref(audioPrefs, cur.nodeName, {
        ...patch,
        kind: "sink",
        description: cur.device,
      }),
    );
    return;
  }
  void readVolume().then((info) => {
    if (!info?.nodeName) return;
    markRestoring(info.nodeName, 900);
    commitAudioPrefs(
      setDeviceAudioPref(audioPrefs, info.nodeName, {
        volume: patch.volume ?? info.volume,
        muted: patch.muted ?? info.muted,
        kind: "sink",
        description: info.device,
      }),
    );
  });
}

/** Set the default output's volume, 0..1. Rapid calls (a dragged slider) keep only the latest. */
export function setVolume(level: number): void {
  const clamped = Math.min(Math.max(level, 0), 1);
  if (volume.value) volume.set({ ...volume.value, volume: clamped });
  rememberDefaultSink({ volume: clamped });
  applyVolume(clamped);
}

export function toggleMute(): void {
  const nextMuted = !(volume.value?.muted ?? false);
  if (volume.value) volume.set({ ...volume.value, muted: nextMuted });
  rememberDefaultSink({ muted: nextMuted });
  void run("wpctl", ["set-mute", sink, "toggle"]);
}

/** Change the default output's volume by DELTA (0..1 scale), capped at full volume. */
export function changeVolume(delta: number): void {
  let nextLevel: number | undefined;
  if (volume.value) {
    nextLevel = Math.min(Math.max(volume.value.volume + delta, 0), 1);
    volume.set({
      ...volume.value,
      muted: delta > 0 ? false : volume.value.muted,
      volume: nextLevel,
    });
    rememberDefaultSink({
      volume: nextLevel,
      ...(delta > 0 ? { muted: false } : {}),
    });
  }
  const step = `${Math.round(Math.abs(delta) * 100)}%${delta >= 0 ? "+" : "-"}`;
  void run("wpctl", ["set-volume", "-l", "1.0", sink, step]);
  if (delta > 0) void run("wpctl", ["set-mute", sink, "0"]);
}

/** Set a specific audio device's volume and remember it by its stable PipeWire node.name. */
export function setAudioDeviceVolume(
  id: string,
  nodeName: string,
  kind: AudioDeviceKind,
  description: string,
  level: number,
): void {
  const clamped = clampAudioVolume(level);
  markRestoring(nodeName, 900);
  commitAudioPrefs(
    setDeviceAudioPref(audioPrefs, nodeName, { volume: clamped, kind, description }),
  );
  void run("wpctl", ["set-volume", id, clamped.toFixed(3)]);
}

/** Toggle mute on a specific audio device and remember it by its stable PipeWire node.name. */
export function toggleAudioDeviceMute(
  id: string,
  nodeName: string,
  kind: AudioDeviceKind,
  description: string,
  currentMuted: boolean,
): void {
  const nextMuted = !currentMuted;
  markRestoring(nodeName, 900);
  commitAudioPrefs(
    setDeviceAudioPref(audioPrefs, nodeName, { muted: nextMuted, kind, description }),
  );
  void run("wpctl", ["set-mute", id, nextMuted ? "1" : "0"]);
}

/** Make a specific audio device the default, remember it, and ensure its saved volume/mute are applied. */
export async function setAudioDeviceDefault(
  id: string,
  kind: AudioDeviceKind,
  nodeName: string,
  liveVolume?: number,
  liveMuted?: boolean,
): Promise<boolean> {
  markRestoring(nodeName, 1200);
  commitAudioPrefs(setDefaultAudioDevice(audioPrefs, kind, nodeName), true);
  const saved = audioPrefs.devices[nodeName.trim()];
  const switched = await run("wpctl", ["set-default", id]);
  if (switched === null) return false;
  if (saved) {
    if (liveVolume === undefined || Math.abs(liveVolume - saved.volume) > 0.015) {
      await run("wpctl", ["set-volume", id, saved.volume.toFixed(3)]);
    }
    if (liveMuted === undefined || liveMuted !== saved.muted) {
      await run("wpctl", ["set-mute", id, saved.muted ? "1" : "0"]);
    }
  }
  if (kind === "sink") {
    const fresh = await readVolume();
    if (fresh) volume.set(fresh);
  }
  return true;
}

export type { MicrophoneInfo };

export async function readMicrophones(): Promise<MicrophoneInfo[]> {
  const status = await run("wpctl", ["status"]);
  return status ? parseMicrophones(status) : [];
}

const microphones = new Source<MicrophoneInfo[] | null>(null, (source) => {
  const refresh = coalesced(() => void readMicrophones().then(list => source.set(list)), 120);
  refresh();
  const stop = follow("pw-mon", ["-N"], (line) => {
    if (line.startsWith("changed:") || line.startsWith("added:") || line.startsWith("removed:")) refresh();
  });
  return () => {
    refresh.cancel();
    stop();
  };
});

/** The Audio sources; null until known or without PipeWire. The default comes first. */
export function useMicrophones(): MicrophoneInfo[] | null {
  return useSyncExternalStore(microphones.subscribe, microphones.read);
}

/** Make SOURCE the default microphone, as Sound settings and calls use it. */
export function setMicrophone(source: string): void {
  void (async () => {
    const details = await run("wpctl", ["inspect", source]);
    const nodeName = details?.match(/node\.name = "([^"]*)"/)?.[1];
    if (nodeName) {
      setAudioDeviceDefault(source, "source", nodeName);
    } else {
      await run("wpctl", ["set-default", source]);
    }
  })();
}

function rememberDefaultSourceMute(muted: boolean): void {
  void readDefaultSourceMeta().then((meta) => {
    if (!meta?.nodeName) return;
    markRestoring(meta.nodeName, 900);
    commitAudioPrefs(
      setDeviceAudioPref(audioPrefs, meta.nodeName, {
        volume: meta.volume,
        muted,
        kind: "source",
        description: meta.device,
      }),
    );
  });
}

/** Mute or unmute the default microphone. */
export function setMicrophoneMute(muted: boolean): void {
  rememberDefaultSourceMute(muted);
  void run("wpctl", ["set-mute", sourceNode, muted ? "1" : "0"]);
}

/** Toggle mute on the default microphone and return the expected next state. */
export function toggleMicrophoneMute(): boolean {
  const current = microphones.value?.[0]?.muted ?? false;
  const next = !current;
  if (microphones.value?.[0]) {
    microphones.set([{ ...microphones.value[0], muted: next }, ...microphones.value.slice(1)]);
  }
  rememberDefaultSourceMute(next);
  void run("wpctl", ["set-mute", sourceNode, "toggle"]);
  return next;
}
