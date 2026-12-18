import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { useSyncExternalStore } from "react";
import { latestOnly, run, Source } from "./source.js";

export interface BrightnessInfo {
  /** 0..100. */
  percent: number;
  device: string;
}

/** Each backlight's maximum, read with its brightness. */
const brightnessMaximum = new Map<string, number>();

const prefsDir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "smoothium");
const prefsPath = join(prefsDir, "brightness.json");

function loadBrightnessPrefs(): Record<string, number> {
  try {
    if (!existsSync(prefsPath)) return {};
    const raw = JSON.parse(readFileSync(prefsPath, "utf8")) as Record<string, unknown>;
    const out: Record<string, number> = {};
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        const n = Number(v);
        if (k.trim() && Number.isFinite(n)) out[k.trim()] = Math.min(100, Math.max(0, Math.round(n)));
      }
    }
    return out;
  } catch {
    return {};
  }
}

let brightnessPrefs: Record<string, number> = loadBrightnessPrefs();
let brightnessRestored = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function rememberBrightness(device: string, percent: number): void {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  if (brightnessPrefs[device] === clamped) return;
  brightnessPrefs = { ...brightnessPrefs, [device]: clamped };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      mkdirSync(prefsDir, { recursive: true, mode: 0o700 });
      const temp = `${prefsPath}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(brightnessPrefs, null, 2), { mode: 0o600 });
      renameSync(temp, prefsPath);
    } catch (error) {
      console.warn("[brightness] failed to save brightness preferences:", error);
    }
  }, 250);
}

function readBrightness(): BrightnessInfo | null {
  try {
    const device = readdirSync("/sys/class/backlight")[0];
    if (!device) return null;
    const value = (file: string) =>
      Number(readFileSync(`/sys/class/backlight/${device}/${file}`, "utf8"));
    const maximum = Math.max(1, value("max_brightness"));
    brightnessMaximum.set(device, maximum);
    return { device, percent: Math.round((100 * value("brightness")) / maximum) };
  } catch {
    return null;
  }
}

const brightness = new Source<BrightnessInfo | null>(readBrightness(), (source) => {
  const live = readBrightness();
  source.set(live);
  if (live && !brightnessRestored) {
    brightnessRestored = true;
    const saved = brightnessPrefs[live.device];
    if (saved !== undefined && Math.abs(saved - live.percent) > 1) {
      setBrightness(saved, 1);
    } else if (saved === undefined) {
      rememberBrightness(live.device, live.percent);
    }
  }
  return () => undefined;
});

/** The first backlight's brightness; null without one. */
export function useBrightness(): BrightnessInfo | null {
  return useSyncExternalStore(brightness.subscribe, brightness.read);
}

const applyBrightness = latestOnly(({ device, value }: { device: string; value: number }) =>
  run("busctl", [
    "call",
    "org.freedesktop.login1",
    "/org/freedesktop/login1/session/auto",
    "org.freedesktop.login1.Session",
    "SetBrightness",
    "ssu",
    "backlight",
    device,
    String(value),
  ]),
);

/**
 * Set the backlight to PERCENT through logind, which allows the session's own
 * user; clamped to FLOOR..100 (0..100 by default). Rapid calls keep only the latest.
 */
export function setBrightness(percent: number, floor = 0): void {
  const current = brightness.value ?? readBrightness();
  const maximum = current && brightnessMaximum.get(current.device);
  if (!current || !maximum) return;
  const target = Math.min(Math.max(Math.round(percent), floor), 100);
  brightness.set({ ...current, percent: target });
  rememberBrightness(current.device, target);
  applyBrightness({ device: current.device, value: Math.round((maximum * target) / 100) });
}

/** Step the backlight by DELTA percent; the brightness keys step it all the way down to off. */
export function changeBrightness(delta: number): void {
  const current = brightness.value ?? readBrightness();
  if (current) setBrightness(current.percent + delta, 0);
}
