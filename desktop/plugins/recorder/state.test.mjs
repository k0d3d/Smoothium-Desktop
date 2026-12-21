import test from "node:test";
import assert from "node:assert/strict";
import { transition, elapsedSeconds, canStart, normalizeRegion } from "./state.ts";

test("region normalizes any drag direction to whole pixels", () => {
  assert.deepEqual(normalizeRegion(50.2, 40.6, 10.1, 90.4), {x:10, y:41, width:40, height:49});
  assert.deepEqual(normalizeRegion(10, 10, 10, 10), {x:10, y:10, width:0, height:0});
});

test("pause freezes elapsed time and resume excludes the pause", () => {
  let state = transition({status:"picking"}, {type:"started",path:"video.mp4"}, 1000);
  state = transition(state, {type:"paused"}, 4000);
  assert.equal(elapsedSeconds(state, 9000), 3);
  state = transition(state, {type:"resumed"}, 9000);
  assert.equal(elapsedSeconds(state, 10000), 4);
});

test("saving and countdown cannot start another recording", () => {
  for (const status of ["picking","countdown","recording","paused","saving"])
    assert.equal(canStart({status}), false);
  assert.equal(canStart({status:"idle"}), true);
});

test("exporting blocks starting and keeps the source recording", () => {
  let state = transition({status:"idle", path:"a.mp4", seconds:12}, {type:"exporting"}, 0);
  assert.equal(state.status, "exporting");
  assert.equal(canStart(state), false);
  state = transition(state, {type:"exported", path:"a.webm"}, 0);
  assert.deepEqual(state, {status:"idle", path:"a.mp4", seconds:12});
});

test("level events smooth-decay and started remembers the audio mode", () => {
  let state = transition({status:"picking"}, {type:"started", path:"v.mp4", audio:"both"}, 1000);
  assert.equal(state.audio, "both");
  state = transition(state, {type:"level", peak:0.8}, 1100);
  assert.equal(state.level, 0.8);
  state = transition(state, {type:"level", peak:0.1}, 1200);
  assert.ok(state.level > 0.1 && state.level <= 0.8, state.level);
  state = transition(state, {type:"level", peak:2}, 1300);
  assert.equal(state.level, 1);
});

test("cancellation clears busy state without a failure", () => {
  assert.deepEqual(transition({status:"picking"}, {type:"cancelled"}, 0), {status:"idle"});
});

test("errors clear the timer and retain recovery path", () => {
  const state = transition({status:"saving",since:1000}, {type:"error",message:"disk full",partial:"a.part"}, 3000);
  assert.equal(state.status, "idle");
  assert.equal(state.since, undefined);
  assert.match(state.error, /disk full/);
  assert.match(state.error, /a.part/);
});
