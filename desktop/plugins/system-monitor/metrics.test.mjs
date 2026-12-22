import test from "node:test";
import assert from "node:assert/strict";
import {
  computeCpuPercent,
  formatBytes,
  formatUptime,
  parseLoadAvg,
  parseMemInfo,
  parseProcStat,
  parsePsOutput,
  pushHistory,
  topProcesses,
  usageSeverity,
} from "./metrics.ts";

test("parseProcStat and computeCpuPercent calculate accurate CPU delta and thread count", () => {
  const sample1 = [
    "cpu  100 0 50 850 0 0 0 0 0 0",
    "cpu0 50 0 25 425 0 0 0 0 0 0",
    "cpu1 50 0 25 425 0 0 0 0 0 0",
  ].join("\n");
  const sample2 = [
    "cpu  150 0 75 875 0 0 0 0 0 0",
    "cpu0 75 0 38 437 0 0 0 0 0 0",
    "cpu1 75 0 37 438 0 0 0 0 0 0",
  ].join("\n");

  const t1 = parseProcStat(sample1);
  const t2 = parseProcStat(sample2);
  assert.equal(t1.threads, 2);
  // Delta total = 100 (50+25+25), idle delta = 25 -> 75% busy
  assert.equal(computeCpuPercent(t1, t2), 75);
  assert.equal(computeCpuPercent(null, t2), 0);
});

test("parseMemInfo computes used, available, cached, and swap stats", () => {
  const raw = [
    "MemTotal:       16777216 kB",
    "MemFree:         2097152 kB",
    "MemAvailable:    4194304 kB",
    "Cached:          3145728 kB",
    "SwapTotal:       8388608 kB",
    "SwapFree:        6291456 kB",
  ].join("\n");
  const mem = parseMemInfo(raw);
  assert.equal(mem.totalBytes, 16 * 1024 ** 3);
  assert.equal(mem.availableBytes, 4 * 1024 ** 3);
  assert.equal(mem.usedBytes, 12 * 1024 ** 3);
  assert.equal(mem.percent, 75);
  assert.equal(mem.swapTotalBytes, 8 * 1024 ** 3);
  assert.equal(mem.swapUsedBytes, 2 * 1024 ** 3);
});

test("parseLoadAvg, parsePsOutput, and topProcesses sort cleanly", () => {
  assert.deepEqual(parseLoadAvg("1.50 2.25 3.10 4/512 9999"), [1.5, 2.25, 3.1]);
  const psRaw = [
    "  101 brave 12.4 1048576",
    "  202 node 45.2 524288",
    "  303 Web Content 8.1 2097152",
  ].join("\n");
  const procs = parsePsOutput(psRaw);
  assert.equal(procs.length, 3);
  assert.equal(procs[2].name, "Web Content");
  assert.equal(topProcesses(procs, "cpu", 2)[0].pid, 202);
  assert.equal(topProcesses(procs, "memory", 2)[0].pid, 303);
});

test("pushHistory, usageSeverity, formatBytes, and formatUptime behave predictably", () => {
  let hist = [];
  for (let i = 0; i < 35; i++) hist = pushHistory(hist, i * 3, 28);
  assert.equal(hist.length, 28);
  assert.equal(hist[hist.length - 1], 100);

  assert.equal(usageSeverity(30, 85), "normal");
  assert.equal(usageSeverity(70, 85), "warn");
  assert.equal(usageSeverity(88, 85), "critical");

  assert.equal(formatBytes(512 * 1024 * 1024), "512 MB");
  assert.equal(formatBytes(2.5 * 1024 ** 3), "2.5 GB");
  assert.equal(formatUptime(90061), "1d 1h");
  assert.equal(formatUptime(3900), "1h 5m");
  assert.equal(formatUptime(420), "7m");
});
