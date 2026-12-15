#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DESKTOP_OPTIONS='{}' OUTPUTS=2 SIZE=1024x768 tests/headless.sh desktop/desktop.tsx tests/desktop.drive 22)
echo "$result"
scratch=${result##* }
node --input-type=module - "$scratch" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const state = path => JSON.parse(read(path))["desktop.v1"];
const full = state("full.json");
assert.deepEqual(full.modes[full.stack.at(-1)], {maximized:true, fullscreen:true});
const detached = state("detached.json");
const box = detached.boxes[detached.stack.at(-1)];
// Right rail reserves 56px. Two outer gaps and one divider leave 920px.
assert.equal(box.width, 920 - Math.round(920*.33));
assert.equal(box.height, 768 - 2*16);
assert.ok(box.x < 354);
const resized = state("resize.json");
assert.ok(resized.splits[1]?.[resized.monitor[resized.stack.at(-1)]] > 0.35);
assert.deepEqual(resized.boxes, {});
const snapped = state("snap.json");
assert.equal(snapped.pinned[snapped.stack.at(-1)], 0);
const second = state("second-monitor.json");
assert.deepEqual(second.boxes, {});
assert.deepEqual(second.layouts, {1: {[second.monitor[second.stack[0]]]: 1}});
assert.equal(new Set(Object.values(second.monitor)).size, 2);
const moved = state("moved.json");
assert.equal(new Set(Object.values(moved.monitor)).size, 1);
assert.equal(moved.stack.length, 2);
assert.equal(moved.order.length, 3);
assert.equal(moved.active, moved.order[1]);
assert.equal(moved.owner[moved.stack.at(-1)], moved.active);
const back = state("back.json");
assert.equal(back.active, moved.order[0]);
assert.equal(back.owner[back.stack.at(-1)], back.active);
const final = state("state/smoothium/desktop.json");
assert.deepEqual(final.stack, []);
assert.equal(final.order.length, 1);
const log = read("log");
assert.equal(log.match(/check: .*: 0 of [1-9]\d* frames differed/g)?.length, 2);
assert.doesNotMatch(log, /TypeError|ReferenceError|Uncaught|failed to load/i);
JS
