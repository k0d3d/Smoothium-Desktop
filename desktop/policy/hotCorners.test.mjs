import test from "node:test";
import assert from "node:assert/strict";
import { defaultHotCorners, normalizeHotCorners, cornerBox, HOT_CORNER_SIZE } from "./hotCorners.ts";

test("top-left defaults to the Super/overview action, others are off", () => {
  assert.deepEqual(defaultHotCorners, {
    "top-left": "overview", "top-right": "none", "bottom-left": "none", "bottom-right": "none"});
});

test("corner boxes sit in their corners and vanish when off", () => {
  const cfg = {"top-left":"overview","top-right":"apps","bottom-left":"none","bottom-right":"overview"};
  assert.deepEqual(cornerBox("top-left", cfg, 1920, 1080),
    {x:0, y:0, width:HOT_CORNER_SIZE, height:HOT_CORNER_SIZE});
  assert.deepEqual(cornerBox("top-right", cfg, 1920, 1080),
    {x:1920-HOT_CORNER_SIZE, y:0, width:HOT_CORNER_SIZE, height:HOT_CORNER_SIZE});
  assert.deepEqual(cornerBox("bottom-right", cfg, 1920, 1080),
    {x:1920-HOT_CORNER_SIZE, y:1080-HOT_CORNER_SIZE, width:HOT_CORNER_SIZE, height:HOT_CORNER_SIZE});
  assert.equal(cornerBox("bottom-left", cfg, 1920, 1080), null);
  assert.deepEqual(cornerBox("top-left", cfg, 4, 3), {x:0, y:0, width:4, height:3});
});

test("persisted configs are normalized over the defaults", () => {
  assert.deepEqual(normalizeHotCorners({"top-right":"apps", bogus:"overview"}),
    {...defaultHotCorners, "top-right":"apps"});
  assert.deepEqual(normalizeHotCorners(null), defaultHotCorners);
  assert.deepEqual(normalizeHotCorners({"top-left":"explode"}), defaultHotCorners);
});
