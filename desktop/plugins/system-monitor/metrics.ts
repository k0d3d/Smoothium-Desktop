export interface CpuTimes {
  idle: number;
  total: number;
  threads: number;
}

export interface MemoryStats {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  cachedBytes: number;
  percent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
}

export interface GpuStats {
  available: boolean;
  name: string;
  percent: number;
  vramUsedBytes: number;
  vramTotalBytes: number;
  vramPercent: number;
  tempC?: number;
}

export interface ProcessEntry {
  pid: number;
  name: string;
  cpu: number;
  rssBytes: number;
}

export interface SystemSnapshot {
  cpuPercent: number;
  cpuThreads: number;
  cpuTempC?: number;
  loadAvg: [number, number, number];
  uptimeSeconds: number;
  memory: MemoryStats;
  gpu: GpuStats;
  cpuHistory: number[];
  memHistory: number[];
  gpuHistory: number[];
}

export type Severity = "normal" | "warn" | "critical";

/** Parse aggregate CPU jiffies and logical thread count from `/proc/stat`. */
export function parseProcStat(raw: string): CpuTimes | null {
  let aggregate: CpuTimes | null = null;
  let threads = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("cpu ")) {
      const nums = line.trim().split(/\s+/).slice(1).map(Number);
      if (nums.length >= 4 && nums.every(Number.isFinite)) {
        const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
        const total = nums.reduce((acc, n) => acc + n, 0);
        aggregate = { idle, total, threads: 0 };
      }
    } else if (/^cpu\d+\s/.test(line)) {
      threads++;
    }
  }
  if (!aggregate) return null;
  return { ...aggregate, threads: Math.max(1, threads) };
}

/** Compute CPU usage percentage (0..100) between two `/proc/stat` snapshots. */
export function computeCpuPercent(prev: CpuTimes | null, next: CpuTimes | null): number {
  if (!prev || !next) return 0;
  const totalDelta = next.total - prev.total;
  const idleDelta = next.idle - prev.idle;
  if (totalDelta <= 0) return 0;
  const busy = Math.max(0, totalDelta - Math.max(0, idleDelta));
  return Math.max(0, Math.min(100, Math.round((busy / totalDelta) * 100)));
}

/** Parse memory and swap statistics from `/proc/meminfo`. */
export function parseMemInfo(raw: string): MemoryStats {
  const fields: Record<string, number> = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_()]+):\s+(\d+)/.exec(line);
    if (match) fields[match[1]!] = Number(match[2]) * 1024;
  }
  const totalBytes = fields.MemTotal ?? 0;
  const availableBytes = fields.MemAvailable ?? ((fields.MemFree ?? 0) + (fields.Buffers ?? 0) + (fields.Cached ?? 0));
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const cachedBytes = fields.Cached ?? 0;
  const percent = totalBytes > 0 ? Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 100))) : 0;
  const swapTotalBytes = fields.SwapTotal ?? 0;
  const swapFreeBytes = fields.SwapFree ?? 0;
  const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);
  return { totalBytes, usedBytes, availableBytes, cachedBytes, percent, swapTotalBytes, swapUsedBytes };
}

/** Parse 1m, 5m, 15m load averages from `/proc/loadavg`. */
export function parseLoadAvg(raw: string): [number, number, number] {
  const parts = raw.trim().split(/\s+/);
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  const c = Number(parts[2]);
  return [
    Number.isFinite(a) ? a : 0,
    Number.isFinite(b) ? b : 0,
    Number.isFinite(c) ? c : 0,
  ];
}

/** Parse `ps -eo pid=,comm=,%cpu=,rss=` output into process entries. */
export function parsePsOutput(raw: string): ProcessEntry[] {
  const out: ProcessEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^(\d+)\s+(.+?)\s+([0-9.]+)\s+(\d+)$/.exec(trimmed);
    if (!match) continue;
    const pid = Number(match[1]);
    const name = match[2]!.trim();
    const cpu = Number(match[3]);
    const rssKb = Number(match[4]);
    if (!Number.isFinite(pid) || !Number.isFinite(cpu) || !Number.isFinite(rssKb)) continue;
    out.push({ pid, name, cpu, rssBytes: rssKb * 1024 });
  }
  return out;
}

/** Sort processes by CPU or memory descending and return top N. */
export function topProcesses(
  list: readonly ProcessEntry[],
  sortBy: "cpu" | "memory",
  limit = 12,
): ProcessEntry[] {
  return [...list]
    .sort((a, b) => (sortBy === "cpu" ? b.cpu - a.cpu || b.rssBytes - a.rssBytes : b.rssBytes - a.rssBytes || b.cpu - a.cpu))
    .slice(0, limit);
}

/** Append a sample to a fixed-length sparkline ring buffer. */
export function pushHistory(history: readonly number[], value: number, maxLen = 28): number[] {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const next = [...history, clamped];
  return next.length > maxLen ? next.slice(next.length - maxLen) : next;
}

/** Classify percentage load into normal / warn / critical based on configured threshold. */
export function usageSeverity(percent: number, criticalThreshold = 85): Severity {
  const crit = Math.max(50, Math.min(95, criticalThreshold));
  const warn = Math.max(35, crit - 20);
  if (percent >= crit) return "critical";
  if (percent >= warn) return "warn";
  return "normal";
}

/** Format byte counts cleanly as MB or GB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** Format uptime seconds into a compact string like "4h 12m" or "2d 5h". */
export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}
