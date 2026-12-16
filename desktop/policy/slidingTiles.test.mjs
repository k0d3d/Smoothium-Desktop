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
