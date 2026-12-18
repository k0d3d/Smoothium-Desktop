export type AudioDeviceKind = "sink" | "source";

export interface AudioDevicePref {
  /** Perceived slider volume (0..1.5; standard range is 0..1). */
  volume: number;
  muted: boolean;
  kind: AudioDeviceKind;
  description?: string;
  updatedAt: number;
}

export interface AudioPrefs {
  version: 1;
  /** Remembered per-device volume & mute keyed by stable PipeWire node.name. */
  devices: Record<string, AudioDevicePref>;
  /** Last explicitly chosen default output device (node.name). */
  defaultSink?: string;
  /** Last explicitly chosen default input device (node.name). */
  defaultSource?: string;
}

export interface LiveAudioDevice {
  /** Runtime PipeWire node ID (changes on reboot / reconnect). */
  id: string;
  /** Stable PipeWire node.name (persists across reboots & Bluetooth reconnects). */
  nodeName: string;
  /** Human-readable device description. */
  name: string;
  kind: AudioDeviceKind;
  active: boolean;
  volume?: number;
  muted: boolean;
}

export interface AudioRestoreAction {
  id: string;
  nodeName: string;
  kind: AudioDeviceKind;
  volume?: number;
  muted?: boolean;
}

export interface AudioDefaultAction {
  id: string;
  nodeName: string;
  kind: AudioDeviceKind;
}

export const MAX_AUDIO_DEVICES = 64;
const VOLUME_EPSILON = 0.015;

export function emptyAudioPrefs(): AudioPrefs {
  return { version: 1, devices: {} };
}

export function clampAudioVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.round(Math.max(0, Math.min(1.5, value)) * 1000) / 1000;
}

export function normalizeNodeName(name: string | undefined): string {
  return typeof name === "string" ? name.trim() : "";
}

export function parseAudioPrefs(text: string): AudioPrefs {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return emptyAudioPrefs();
    const devices: Record<string, AudioDevicePref> = {};
    if (raw.devices && typeof raw.devices === "object") {
      for (const [rawKey, rawVal] of Object.entries(raw.devices as Record<string, unknown>)) {
        const key = normalizeNodeName(rawKey);
        if (!key || !rawVal || typeof rawVal !== "object") continue;
        const entry = rawVal as Record<string, unknown>;
        const vol = Number(entry.volume);
        if (!Number.isFinite(vol)) continue;
        const kind: AudioDeviceKind = entry.kind === "source" ? "source" : "sink";
        const muted = Boolean(entry.muted);
        const description =
          typeof entry.description === "string" && entry.description.trim()
            ? entry.description.trim()
            : undefined;
        const updatedAt =
          typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) && entry.updatedAt > 0
            ? Math.round(entry.updatedAt)
            : 0;
        devices[key] = {
          volume: clampAudioVolume(vol),
          muted,
          kind,
          ...(description ? { description } : {}),
          updatedAt,
        };
      }
    }
    const defaultSink = normalizeNodeName(raw.defaultSink as string | undefined) || undefined;
    const defaultSource = normalizeNodeName(raw.defaultSource as string | undefined) || undefined;
    return pruneAudioPrefs({
      version: 1,
      devices,
      ...(defaultSink ? { defaultSink } : {}),
      ...(defaultSource ? { defaultSource } : {}),
    });
  } catch {
    return emptyAudioPrefs();
  }
}

function pruneAudioPrefs(prefs: AudioPrefs): AudioPrefs {
  const entries = Object.entries(prefs.devices);
  if (entries.length <= MAX_AUDIO_DEVICES) return prefs;
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const kept: Record<string, AudioDevicePref> = {};
  for (const [k, v] of entries.slice(0, MAX_AUDIO_DEVICES)) kept[k] = v;
  return { ...prefs, devices: kept };
}

export function setDeviceAudioPref(
  prefs: AudioPrefs,
  nodeName: string,
  patch: {
    volume?: number;
    muted?: boolean;
    kind: AudioDeviceKind;
    description?: string;
  },
  now = Date.now(),
): AudioPrefs {
  const key = normalizeNodeName(nodeName);
  if (!key) return prefs;
  const existing = prefs.devices[key];
  const nextVolume =
    patch.volume !== undefined
      ? clampAudioVolume(patch.volume)
      : (existing?.volume ?? 0.5);
  const nextMuted = patch.muted !== undefined ? Boolean(patch.muted) : (existing?.muted ?? false);
  const nextDescription =
    patch.description && patch.description.trim() ? patch.description.trim() : existing?.description;
  const nextEntry: AudioDevicePref = {
    volume: nextVolume,
    muted: nextMuted,
    kind: patch.kind,
    ...(nextDescription ? { description: nextDescription } : {}),
    updatedAt: now,
  };
  if (
    existing &&
    Math.abs(existing.volume - nextEntry.volume) < 0.001 &&
    existing.muted === nextEntry.muted &&
    existing.kind === nextEntry.kind &&
    existing.description === nextEntry.description
  ) {
    return prefs;
  }
  return pruneAudioPrefs({
    ...prefs,
    devices: { ...prefs.devices, [key]: nextEntry },
  });
}

export function setDefaultAudioDevice(
  prefs: AudioPrefs,
  kind: AudioDeviceKind,
  nodeName: string,
): AudioPrefs {
  const key = normalizeNodeName(nodeName);
  if (!key) return prefs;
  if (kind === "sink") {
    return prefs.defaultSink === key ? prefs : { ...prefs, defaultSink: key };
  }
  return prefs.defaultSource === key ? prefs : { ...prefs, defaultSource: key };
}

/**
 * Reconcile live PipeWire sinks & sources against persisted preferences:
 * - Newly appearing runtime node IDs (startup, Bluetooth reconnect, USB/HDMI hotplug)
 *   restore their remembered volume & mute when present, or seed the store if new.
 * - Already-seen runtime node IDs (not inside an active restore cooldown) capture
 *   external changes (e.g. Bluetooth hardware volume keys, pavucontrol, wpctl).
 * - On initial startup only, restores the remembered default sink/source if connected
 *   (without fighting WirePlumber's automatic switch when a user plugs in headphones mid-session).
 */
export function planAudioReconcile(
  prefs: AudioPrefs,
  liveDevices: readonly LiveAudioDevice[],
  seenNodeIds: ReadonlySet<string>,
  opts: {
    isStartup?: boolean;
    restoringNames?: ReadonlySet<string>;
    now?: number;
  } = {},
): {
  apply: AudioRestoreAction[];
  setDefault: AudioDefaultAction[];
  nextPrefs: AudioPrefs;
  nextSeenIds: Set<string>;
  changed: boolean;
} {
  const now = opts.now ?? Date.now();
  const restoring = opts.restoringNames ?? new Set<string>();
  const apply: AudioRestoreAction[] = [];
  const setDefault: AudioDefaultAction[] = [];
  let nextPrefs = prefs;
  const nextSeenIds = new Set<string>();

  for (const dev of liveDevices) {
    const key = normalizeNodeName(dev.nodeName);
    if (!key) continue;
    nextSeenIds.add(dev.id);
    const saved = nextPrefs.devices[key];
    const isNewNode = !seenNodeIds.has(dev.id);

    if (isNewNode) {
      if (saved) {
        const needsVolume =
          dev.volume === undefined || Math.abs(dev.volume - saved.volume) > VOLUME_EPSILON;
        const needsMute = dev.muted !== saved.muted;
        if (needsVolume || needsMute) {
          apply.push({
            id: dev.id,
            nodeName: key,
            kind: dev.kind,
            ...(needsVolume ? { volume: saved.volume } : {}),
            ...(needsMute ? { muted: saved.muted } : {}),
          });
        }
        // Refresh stored description if updated without changing volume/mute.
        if (dev.name && dev.name !== saved.description) {
          nextPrefs = setDeviceAudioPref(
            nextPrefs,
            key,
            { volume: saved.volume, muted: saved.muted, kind: dev.kind, description: dev.name },
            now,
          );
        }
      } else if (dev.volume !== undefined) {
        nextPrefs = setDeviceAudioPref(
          nextPrefs,
          key,
          { volume: dev.volume, muted: dev.muted, kind: dev.kind, description: dev.name },
          now,
        );
      }
      continue;
    }

    // Already seen in this session: record external volume/mute adjustments unless we just restored it.
    if (restoring.has(key) || dev.volume === undefined) continue;
    const prev = nextPrefs.devices[key];
    if (!prev || Math.abs(prev.volume - dev.volume) > VOLUME_EPSILON || prev.muted !== dev.muted) {
      nextPrefs = setDeviceAudioPref(
        nextPrefs,
        key,
        { volume: dev.volume, muted: dev.muted, kind: dev.kind, description: dev.name },
        now,
      );
    }
  }

  if (opts.isStartup) {
    for (const [kind, preferredName] of [
      ["sink", nextPrefs.defaultSink],
      ["source", nextPrefs.defaultSource],
    ] as const) {
      if (!preferredName) continue;
      const target = liveDevices.find((d) => d.kind === kind && normalizeNodeName(d.nodeName) === preferredName);
      if (target && !target.active) {
        setDefault.push({ id: target.id, nodeName: preferredName, kind });
      }
    }
  }

  return {
    apply,
    setDefault,
    nextPrefs,
    nextSeenIds,
    changed: nextPrefs !== prefs,
  };
}
