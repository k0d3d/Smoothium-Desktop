import assert from "node:assert/strict";
import test from "node:test";
import {
  consumeIntoColumn,
  cycleColumnWidth,
  emptyStrip,
  expelFromColumn,
  focusAdjacentColumn,
  focusInColumn,
  layoutStrip,
  moveColumn,
  nextLayoutMode,
  panStripCamera,
  resizeColumnPixelWidth,
  resizeStackWindow,
  scrollStripToWindow,
  stripsEqual,
  syncStrip,
} from "./slidingTiles.ts";

const area = { x: 0, y: 0, width: 1200, height: 800 };

test("syncStrip inserts new windows right of focused column and prunes closed ones", () => {
  let strip = syncStrip(emptyStrip, [1, 2], null, 0.5);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [2]]);

  // Focusing window 1 and adding window 3 inserts column [3] right after [1]
  strip = syncStrip(strip, [1, 2, 3], 1, 0.5);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [3], [2]]);

  // Closing window 3 removes its column cleanly
  strip = syncStrip(strip, [1, 2], 1, 0.5);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [2]]);
});

test("layoutStrip fits two 50% columns cleanly into viewport and pans smoothly for off-screen columns", () => {
  const strip = syncStrip(emptyStrip, [1, 2, 3], null, 0.5);
  const laid1 = layoutStrip(strip, area, 16, 16, 1, false);
  assert.equal(laid1.span, 1168);
  // Two 50% columns + 16px inner gap should fit 1168px exactly: 576 + 16 + 576 = 1168
  assert.equal(laid1.widths[0], 576);
  assert.equal(laid1.widths[1], 576);
  assert.equal(laid1.camera, 0);
  assert.equal(laid1.screenBoxes[1].x, 16);
  assert.equal(laid1.screenBoxes[2].x, 16 + 576 + 16);

  // Focusing the 3rd column pans camera just enough to bring it fully inside viewport
  const laid3 = layoutStrip({ ...strip, camera: laid1.camera }, area, 16, 16, 3, false);
  assert.equal(laid3.camera, laid3.maxCamera);
  assert.equal(laid3.screenBoxes[3].x + laid3.screenBoxes[3].width, 16 + 1168);

  // Center-active mode centers column 2 horizontally
  const centered = layoutStrip(strip, area, 16, 16, 2, true);
  assert.equal(centered.screenBoxes[2].x + centered.screenBoxes[2].width / 2, area.width / 2);
});

test("column navigation, reorder, width cycling, and live resize work deterministically", () => {
  let strip = syncStrip(emptyStrip, [1, 2, 3], null, 0.5);
  assert.equal(focusAdjacentColumn(strip, 1, 1), 2);
  assert.equal(focusAdjacentColumn(strip, 2, -1), 1);
  assert.equal(focusAdjacentColumn(strip, 1, -1), null);

  strip = moveColumn(strip, 2, -1);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[2], [1], [3]]);

  // Cycle width: 0.5 -> 2/3 -> 1 -> 1/3
  let r = cycleColumnWidth(strip, 2);
  assert.ok(Math.abs(r.width - 2 / 3) < 0.01);
  r = cycleColumnWidth(r.strip, 2);
  assert.equal(r.width, 1);
  r = cycleColumnWidth(r.strip, 2);
  assert.ok(Math.abs(r.width - 1 / 3) < 0.01);

  const resized = resizeColumnPixelWidth(r.strip, 2, 700, area, 16, 16);
  assert.ok(resized.columns[0].width > 0.55 && resized.columns[0].width < 0.65);

  const panned = panStripCamera(strip, area, 16, 16, 240);
  assert.equal(panned.camera, 240);
  assert.equal(nextLayoutMode("floating"), "columns");
  assert.equal(nextLayoutMode("columns"), "sliding");
  assert.equal(nextLayoutMode("sliding"), "floating");
});

test("consumeIntoColumn and expelFromColumn stack and unstack windows vertically", () => {
  let strip = syncStrip(emptyStrip, [1, 2, 3], null, 0.5);
  strip = consumeIntoColumn(strip, 2, -1);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1, 2], [3]]);

  // Vertical focus inside stacked column
  assert.equal(focusInColumn(strip, 1, 1), 2);
  assert.equal(focusInColumn(strip, 2, -1), 1);

  const laid = layoutStrip(strip, area, 16, 16, 1, false);
  assert.equal(laid.stripBoxes[1].x, laid.stripBoxes[2].x);
  assert.equal(laid.stripBoxes[2].y, laid.stripBoxes[1].y + laid.stripBoxes[1].height + 16);
  assert.equal(laid.stripBoxes[2].y + laid.stripBoxes[2].height, area.height - 16);

  // Expel pops window 2 back out into its own column right after column 0
  strip = expelFromColumn(strip, 2);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [2], [3]]);
});

test("scrollStripToWindow scrolls right/left to off-screen windows and persists camera when focus leaves", () => {
  // 4 half-width columns: [1] and [2] are visible at camera=0; [3] and [4] are off-screen right.
  const base = syncStrip(emptyStrip, [1, 2, 3, 4], null, 0.5);
  assert.equal(base.camera, 0);

  // Scrolling right to off-screen window 4 updates persisted camera to reveal column 3.
  const scrolledRight = scrollStripToWindow(base, 4, area, 16, 16, false);
  assert.ok(scrolledRight.camera > 0);
  const laidAtRight = layoutStrip(scrolledRight, area, 16, 16, null, false);
  assert.equal(laidAtRight.camera, scrolledRight.camera, "camera persists when focus becomes null (e.g. another monitor)");
  assert.equal(laidAtRight.screenBoxes[4].x + laidAtRight.screenBoxes[4].width, 16 + laidAtRight.span);
  assert.ok(laidAtRight.screenBoxes[4].x >= 16);

  // Scrolling left to off-screen window 1 updates persisted camera back to 0.
  const scrolledLeft = scrollStripToWindow(scrolledRight, 1, area, 16, 16, false);
  assert.equal(scrolledLeft.camera, 0);
  const laidAtLeft = layoutStrip(scrolledLeft, area, 16, 16, null, false);
  assert.equal(laidAtLeft.camera, 0, "camera stays at 0 when focus later moves elsewhere");
  assert.equal(laidAtLeft.screenBoxes[1].x, 16);

  // Already-visible window does not jump when centerActive is false.
  const alreadyVisible = scrollStripToWindow(scrolledLeft, 2, area, 16, 16, false);
  assert.equal(alreadyVisible, scrolledLeft, "already-visible window returns identical strip without jumping");

  // Already-visible window centers smoothly when centerActive is true.
  const centered = scrollStripToWindow(scrolledLeft, 2, area, 16, 16, true);
  assert.notEqual(centered.camera, scrolledLeft.camera);
  const laidCentered = layoutStrip(centered, area, 16, 16, null, true);
  assert.equal(laidCentered.camera, centered.camera);
  assert.equal(
    laidCentered.screenBoxes[2].x + laidCentered.screenBoxes[2].width / 2,
    area.width / 2,
  );
});

test("scrollStripToWindow reveals stacked column members and recovers from manual pan", () => {
  // Columns: [1], [2], [3, 4] (4 is stacked below 3 in off-screen column 2)
  let strip = syncStrip(emptyStrip, [1, 2, 3, 4], null, 0.5);
  strip = consumeIntoColumn(strip, 4, -1);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [2], [3, 4]]);
  assert.equal(strip.camera, 0);

  // Selecting stacked member 4 scrolls its column cleanly into view
  const revealed = scrollStripToWindow(strip, 4, area, 16, 16, false);
  const laid = layoutStrip(revealed, area, 16, 16, null, false);
  assert.equal(laid.camera, laid.maxCamera);
  assert.ok(laid.screenBoxes[4].x >= 16);
  assert.equal(laid.screenBoxes[4].x + laid.screenBoxes[4].width, 16 + laid.span);
  assert.equal(laid.screenBoxes[3].x, laid.screenBoxes[4].x);

  // Manual pan away from window 1, then explicitly re-selecting window 1 scrolls it back into full view
  const panned = panStripCamera(strip, area, 16, 16, 300);
  assert.equal(panned.camera, 300);
  const backTo1 = scrollStripToWindow(panned, 1, area, 16, 16, false);
  assert.equal(backTo1.camera, 0);

  // Missing window ID or null leaves strip untouched
  assert.equal(scrollStripToWindow(panned, null, area, 16, 16, false), panned);
  assert.equal(scrollStripToWindow(panned, 999, area, 16, 16, false), panned);
});

test("syncStrip inserts additions after the anchor window, not the (new) focused one", () => {
  let strip = syncStrip(emptyStrip, [1, 2, 3], null, 0.5);
  // Window 4 opens and takes focus; the previously focused window 1 is the anchor.
  strip = syncStrip(strip, [1, 2, 3, 4], 4, 0.5, 1);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [4], [2], [3]]);
  // Unknown anchor falls back to append-at-end.
  strip = syncStrip(strip, [1, 2, 3, 4, 5], 5, 0.5, 999);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1], [4], [2], [3], [5]]);
});

test("resizeStackWindow redistributes column height by weight", () => {
  let strip = syncStrip(emptyStrip, [1, 2, 3], null, 0.5);
  strip = consumeIntoColumn(strip, 2, -1);
  assert.deepEqual(strip.columns.map((c) => c.windows), [[1, 2], [3]]);
  // Grow window 1 to ~75% of the column height (768px usable): weights 3:1.
  const resized = resizeStackWindow(strip, 1, 576, area, 16, 16);
  const laid = layoutStrip(resized, area, 16, 16, 1, false);
  assert.ok(Math.abs(laid.stripBoxes[1].height - 576) <= 2, laid.stripBoxes[1]);
  assert.equal(laid.stripBoxes[2].y + laid.stripBoxes[2].height, area.height - 16);
  // Single-window columns ignore vertical resize; unknown windows are untouched.
  const single = syncStrip(emptyStrip, [1, 2], null, 0.5);
  assert.equal(resizeStackWindow(single, 1, 300, area, 16, 16), single);
  assert.equal(resizeStackWindow(resized, 999, 300, area, 16, 16), resized);
});

test("stripsEqual compares columns, weights, and camera structurally", () => {
  const a = syncStrip(emptyStrip, [1, 2], null, 0.5);
  const b = syncStrip(emptyStrip, [1, 2], null, 0.5);
  assert.equal(stripsEqual(a, b), true);
  assert.equal(stripsEqual(a, { ...b, camera: 120 }), false);
  assert.equal(stripsEqual(a, consumeIntoColumn(b, 2, -1)), false);
  assert.equal(stripsEqual(undefined, a), false);
  assert.equal(stripsEqual(undefined, undefined), true);
});
