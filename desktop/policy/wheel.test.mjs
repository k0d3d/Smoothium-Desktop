import test from "node:test";
import assert from "node:assert/strict";
import { wheelDirections, wheelState } from "./wheel.ts";

test("a mouse wheel notch steps one workspace with a cooldown", () => {
  const state = wheelState();
  assert.deepEqual(wheelDirections(state, { delta: 120, discrete: 120, source: "wheel" }, 1000), [1]);
  assert.deepEqual(wheelDirections(state, { delta: 120, discrete: 120, source: "wheel" }, 1030), []);
  assert.deepEqual(wheelDirections(state, { delta: 120, discrete: 120, source: "wheel" }, 1080), [1]);
});

test("opposite and high-resolution scrolls accumulate into notches", () => {
  const state = wheelState();
  assert.deepEqual(wheelDirections(state, { delta: -40, source: "finger" }, 1000), []);
  assert.deepEqual(wheelDirections(state, { delta: -40, source: "finger" }, 1010), []);
  assert.deepEqual(wheelDirections(state, { delta: -40, source: "finger" }, 1020), [-1]);
  assert.deepEqual(wheelDirections(state, { delta: 120, discrete: 120 }, 1200), [1]);
});

test("horizontal scroll does not switch workspaces", () => {
  const state = wheelState();
  assert.deepEqual(wheelDirections(state, { delta: 120, discrete: 120, orientation: "horizontal" }, 1000), []);
});
