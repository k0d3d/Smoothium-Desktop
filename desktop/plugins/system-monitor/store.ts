import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { useSyncExternalStore } from "react";
import type { ServiceProps } from "../../shell/Plugins.js";
import {
  computeCpuPercent,
  parseLoadAvg,
  parseMemInfo,
  parseProcStat,
  parsePsOutput,
  pushHistory,
  type CpuTimes,
  type GpuStats,
  type ProcessEntry,
  type SystemSnapshot,
} from "./metrics.js";

const exec = promisify(execFile);

interface HardwarePaths {
  gpuBusy?: string;
  vramUsed?: string;
  vramTotal?: string;
  gpuName: string;
  cpuTemp?: string;
  gpuTemp?: string;
}

function readTrim(path?: string): string | null {
  if (!path) return null;
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
}

function readNumber(path?: string): number | null {
  const raw = readTrim(path);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function discoverHardware(): HardwarePaths {
  const hw: HardwarePaths = { gpuName: "GPU" };

  // 1. Discover DRM GPU telemetry (AMD / Intel)
  try {
    const drmCards = readdirSync("/sys/class/drm")
      .filter(name => /^card\d+$/.test(name))
      .sort();
    for (const card of drmCards) {
      const dev = join("/sys/class/drm", card, "device");
      const busy = join(dev, "gpu_busy_percent");
      if (existsSync(busy)) {
        hw.gpuBusy = busy;
        const used = join(dev, "mem_info_vram_used");
        const total = join(dev, "mem_info_vram_total");
        if (existsSync(used) && existsSync(total)) {
          hw.vramUsed = used;
          hw.vramTotal = total;
        }
        const uevent = readTrim(join(dev, "uevent")) ?? "";
        const drvMatch = /^DRIVER=(.+)$/m.exec(uevent);
        const drv = drvMatch?.[1]?.trim().toLowerCase() ?? "";
        hw.gpuName = drv === "amdgpu" ? "AMDGPU" : drv === "i915" || drv === "xe" ? "Intel GPU" : drv ? drv.toUpperCase() : "GPU";
        break;
      }
    }
  } catch {}

  // 2. Discover hwmon temperature sensors (CPU & GPU)
  try {
    const hwmons = readdirSync("/sys/class/hwmon").sort();
    const cpuPriority = ["k10temp", "zenpower", "coretemp", "acpitz"];
    let bestCpuRank = 999;
    for (const entry of hwmons) {
      const dir = join("/sys/class/hwmon", entry);
      const name = (readTrim(join(dir, "name")) ?? "").toLowerCase();
      const temp1 = join(dir, "temp1_input");
      if (!existsSync(temp1)) continue;
      const rank = cpuPriority.indexOf(name);
      if (rank >= 0 && rank < bestCpuRank) {
        bestCpuRank = rank;
        hw.cpuTemp = temp1;
      }
      if (!hw.gpuTemp && (name === "amdgpu" || name === "nouveau" || name === "i915" || name === "xe")) {
        hw.gpuTemp = temp1;
      }
    }
  } catch {}

  return hw;
}

const hw = discoverHardware();
let prevCpu: CpuTimes | null = null;
let notifyUser: ServiceProps["notify"] | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let currentIntervalMs = 1500;
let hudOpen = false;
let hudInitialized = false;

let snapshot: SystemSnapshot = {
  cpuPercent: 0,
  cpuThreads: 1,
  loadAvg: [0, 0, 0],
  uptimeSeconds: 0,
  memory: {
    totalBytes: 0,
    usedBytes: 0,
    availableBytes: 0,
    cachedBytes: 0,
    percent: 0,
    swapTotalBytes: 0,
    swapUsedBytes: 0,
  },
  gpu: {
    available: !!hw.gpuBusy,
    name: hw.gpuName,
    percent: 0,
    vramUsedBytes: 0,
    vramTotalBytes: 0,
    vramPercent: 0,
  },
  cpuHistory: [],
  memHistory: [],
  gpuHistory: [],
};

const listeners = new Set<() => void>();
const hudListeners = new Set<() => void>();

function emitSnapshot(): void {
  for (const fn of listeners) fn();
}

function emitHud(): void {
  for (const fn of hudListeners) fn();
}

export function setNotifyChannel(notify: ServiceProps["notify"] | null): void {
  notifyUser = notify;
}

function readGpuSync(): GpuStats {
  if (!hw.gpuBusy) {
    return { available: false, name: hw.gpuName, percent: 0, vramUsedBytes: 0, vramTotalBytes: 0, vramPercent: 0 };
  }
  const busy = readNumber(hw.gpuBusy) ?? 0;
  const vramUsed = readNumber(hw.vramUsed) ?? 0;
  const vramTotal = readNumber(hw.vramTotal) ?? 0;
  const vramPercent = vramTotal > 0 ? Math.max(0, Math.min(100, Math.round((vramUsed / vramTotal) * 100))) : 0;
  const tempMilli = readNumber(hw.gpuTemp);
  const tempC = tempMilli !== null && tempMilli > 0 ? Math.round(tempMilli / 1000) : undefined;
  return {
    available: true,
    name: hw.gpuName,
    percent: Math.max(0, Math.min(100, Math.round(busy))),
    vramUsedBytes: vramUsed,
    vramTotalBytes: vramTotal,
    vramPercent,
    tempC,
  };
}

export function sampleNow(): void {
  const statRaw = readTrim("/proc/stat") ?? "";
  const curCpu = parseProcStat(statRaw);
  const cpuPercent = computeCpuPercent(prevCpu, curCpu);
  if (curCpu) prevCpu = curCpu;

  const memRaw = readTrim("/proc/meminfo") ?? "";
  const memory = parseMemInfo(memRaw);

  const loadRaw = readTrim("/proc/loadavg") ?? "";
  const loadAvg = parseLoadAvg(loadRaw);

  const uptimeRaw = readTrim("/proc/uptime") ?? "0";
  const uptimeSeconds = Math.floor(Number(uptimeRaw.split(/\s+/)[0]) || 0);

  const cpuTempMilli = readNumber(hw.cpuTemp);
  const cpuTempC = cpuTempMilli !== null && cpuTempMilli > 0 ? Math.round(cpuTempMilli / 1000) : undefined;

  const gpu = readGpuSync();

  snapshot = {
    cpuPercent,
    cpuThreads: curCpu?.threads ?? snapshot.cpuThreads,
    cpuTempC,
    loadAvg,
    uptimeSeconds,
    memory,
    gpu,
    cpuHistory: pushHistory(snapshot.cpuHistory, cpuPercent),
    memHistory: pushHistory(snapshot.memHistory, memory.percent),
    gpuHistory: pushHistory(snapshot.gpuHistory, gpu.percent),
  };
  emitSnapshot();
}

export function startSampler(intervalMs: number): void {
  const clamped = Math.max(500, Math.min(5000, Math.round(intervalMs || 1500)));
  if (timer && currentIntervalMs === clamped) return;
  if (timer) clearInterval(timer);
  currentIntervalMs = clamped;
  if (!prevCpu) sampleNow();
  timer = setInterval(sampleNow, clamped);
}

export function stopSampler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export function initHudDefault(showOnStartup: boolean): void {
  if (hudInitialized) return;
  hudInitialized = true;
  if (showOnStartup) {
    hudOpen = true;
    emitHud();
  }
}

export function setHudOpen(open: boolean): void {
  if (hudOpen === open) return;
  hudOpen = open;
  emitHud();
}

export function toggleHud(): void {
  setHudOpen(!hudOpen);
}

export function useSystemSnapshot(): SystemSnapshot {
  return useSyncExternalStore(
    fn => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => snapshot,
  );
}

export function useHudOpen(): boolean {
  return useSyncExternalStore(
    fn => {
      hudListeners.add(fn);
      return () => hudListeners.delete(fn);
    },
    () => hudOpen,
  );
}

export async function fetchProcesses(): Promise<ProcessEntry[]> {
  try {
    const { stdout } = await exec("/usr/bin/ps", ["-eo", "pid=,comm=,%cpu=,rss="], { timeout: 2000, maxBuffer: 2 * 1024 * 1024 });
    return parsePsOutput(stdout);
  } catch {
    return [];
  }
}

export function terminateProcess(pid: number, name: string): void {
  try {
    process.kill(pid, "SIGTERM");
    notifyUser?.({ title: "Signal sent", body: `Sent SIGTERM to ${name} (PID ${pid})`, transient: true }, { always: true });
  } catch (error) {
    notifyUser?.({ title: "Could not end process", body: String(error) }, { always: true });
  }
}
