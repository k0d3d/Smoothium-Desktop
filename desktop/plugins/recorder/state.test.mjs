import test from "node:test";
import assert from "node:assert/strict";
import {
  annotationsDocument,
  arrowPoints,
  canStart,
  elapsedSeconds,
  formatElapsed,
  formatFileSize,
  friendlyRecordingName,
  linePoints,
  normalizeRegion,
  shapesToLegacyPoints,
  smoothedPoints,
  transition,
} from "./state.ts";

test("smoothedPoints densifies gaps and preserves endpoints", () => {
  const raw = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const out = smoothedPoints(raw);
  assert.deepEqual(out[0], { x: 0, y: 0 });
  assert.deepEqual(out[out.length - 1], { x: 100, y: 0 });
  for (let i = 1; i < out.length; i++) {
    const d = Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
    assert.ok(d <= 3.1, `gap ${d} at ${i}`);
  }
  assert.ok(out.length > 30);
});

test("smoothedPoints rounds corners instead of spiking (Chaikin)", () => {
  const raw = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }];
  const out = smoothedPoints(raw);
  const corner = raw[1];
  const nearest = Math.min(...out.map(p => Math.hypot(p.x - corner.x, p.y - corner.y)));
  assert.ok(nearest > 4, `corner not cut: ${nearest}`);
  assert.deepEqual(out[out.length - 1], { x: 50, y: 50 });
  assert.deepEqual(smoothedPoints([]), []);
  assert.deepEqual(smoothedPoints([{ x: 3, y: 4 }]), [{ x: 3, y: 4 }]);
});

test("linePoints and arrowPoints sample shaft and symmetric arrowheads", () => {
  const line = linePoints({ x: 0, y: 0 }, { x: 30, y: 0 }, 5);
  assert.equal(line[0].x, 0);
  assert.equal(line[line.length - 1].x, 30);
  assert.ok(line.length >= 7);

  const arrow = arrowPoints({ x: 0, y: 50 }, { x: 100, y: 50 }, 6);
  assert.ok(arrow.length > line.length);
  // Wings should extend both above and below y=50
  assert.ok(arrow.some(p => p.y < 42));
  assert.ok(arrow.some(p => p.y > 58));
});

test("annotations document carries timestamps for replay and optional rich shapes", () => {
  const doc = annotationsDocument("a/b.mp4", "DP-1", 1920, 1080, [
    { t: 1.23456, x: 10, y: 20, stroke: 0 },
    { t: 1.3, x: 16, y: 24, stroke: 0 },
    { t: 4, x: 5, y: 5, stroke: 1 },
  ]);
  assert.deepEqual(doc, {
    version: 1,
    recording: "a/b.mp4",
    output: "DP-1",
    width: 1920,
    height: 1080,
    points: [
      { t: 1.235, x: 10, y: 20, stroke: 0 },
      { t: 1.3, x: 16, y: 24, stroke: 0 },
      { t: 4, x: 5, y: 5, stroke: 1 },
    ],
  });

  const shapes = [
    { id: 1, tool: "arrow", color: "#F7768E", width: 7, opacity: 1, t: 2, points: [{ x: 10, y: 20 }, { x: 80, y: 40 }] },
  ];
  const legacy = shapesToLegacyPoints(shapes);
  assert.equal(legacy.length, 2);
  const richDoc = annotationsDocument("a/b.mp4", "DP-1", 1920, 1080, legacy, shapes);
  assert.equal(richDoc.shapes.length, 1);
  assert.equal(richDoc.shapes[0].tool, "arrow");
});

test("formatting helpers produce readable durations, sizes, and recording titles", () => {
  assert.equal(formatElapsed(0), "00:00");
  assert.equal(formatElapsed(75), "01:15");
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(2048), "2 KB");
  assert.equal(formatFileSize(2 * 1024 * 1024), "2.0 MB");
  assert.equal(friendlyRecordingName("Smoothium-20261222T174500-abcd1234.mp4"), "Dec 22 · 17:45");
  assert.equal(friendlyRecordingName("custom-clip.mp4"), "custom-clip");
});

test("region normalizes any drag direction to whole pixels", () => {
  assert.deepEqual(normalizeRegion(50.2, 40.6, 10.1, 90.4), { x: 10, y: 41, width: 40, height: 49 });
  assert.deepEqual(normalizeRegion(10, 10, 10, 10), { x: 10, y: 10, width: 0, height: 0 });
});

test("pause freezes elapsed time and resume excludes the pause", () => {
  let state = transition({ status: "picking" }, { type: "started", path: "video.mp4" }, 1000);
  state = transition(state, { type: "paused" }, 4000);
  assert.equal(elapsedSeconds(state, 9000), 3);
  state = transition(state, { type: "resumed" }, 9000);
  assert.equal(elapsedSeconds(state, 10000), 4);
});

test("saving and countdown cannot start another recording", () => {
  for (const status of ["picking", "countdown", "recording", "paused", "saving"]) {
    assert.equal(canStart({ status }), false);
  }
  assert.equal(canStart({ status: "idle" }), true);
});

test("exporting blocks starting and keeps the source recording", () => {
  let state = transition({ status: "idle", path: "a.mp4", seconds: 12 }, { type: "exporting" }, 0);
  assert.equal(state.status, "exporting");
  assert.equal(canStart(state), false);
  state = transition(state, { type: "exported", path: "a.webm" }, 0);
  assert.deepEqual(state, { status: "idle", path: "a.mp4", seconds: 12 });
});

test("level events smooth-decay and started remembers the audio mode", () => {
  let state = transition({ status: "picking" }, { type: "started", path: "v.mp4", audio: "both" }, 1000);
  assert.equal(state.audio, "both");
  state = transition(state, { type: "level", peak: 0.8 }, 1100);
  assert.equal(state.level, 0.8);
  state = transition(state, { type: "level", peak: 0.1 }, 1200);
  assert.ok(state.level > 0.1 && state.level <= 0.8, state.level);
  state = transition(state, { type: "level", peak: 2 }, 1300);
  assert.equal(state.level, 1);
});

test("cancellation clears busy state without a failure", () => {
  assert.deepEqual(transition({ status: "picking" }, { type: "cancelled" }, 0), { status: "idle" });
});

test("errors clear the timer and retain recovery path", () => {
  const state = transition({ status: "saving", since: 1000 }, { type: "error", message: "disk full", partial: "a.part" }, 3000);
  assert.equal(state.status, "idle");
  assert.equal(state.since, undefined);
  assert.match(state.error, /disk full/);
  assert.match(state.error, /a.part/);
});
