#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
opts='{"tiling":{"mode":"floating","auto":true,"innerGap":16,"outerGap":16,"edge":12,"ratios":[0.33,0.67],"defaultWidth":"half","centerActive":false}}'
result=$(DESKTOP_OPTIONS="$opts" OUTPUTS=1 SIZE=1280x800 tests/headless.sh desktop/desktop.tsx tests/docks.drive 18)
echo "$result"
scratch=${result##* }
node --input-type=module - "$scratch" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const wm = path => JSON.parse(read(path))["desktop.v1"];

const before = wm("before-dock.json");
assert.equal(before.stack.length, 1);
const [w1] = before.stack;
assert.ok(before.boxes[w1], "window 1 should have an explicit floating box before docking");

const ontop = wm("docked-ontop.json");
assert.equal(ontop.docked[w1]?.layer, "ontop");
assert.equal(ontop.docked[w1]?.zoneId, "ontop-top-right");
assert.equal(ontop.boxes[w1], undefined, "docked window should not hold workspace box");
assert.deepEqual(ontop.floatingBackup[w1]?.box, before.boxes[w1], "pre-dock floating box backed up");

const both = wm("docked-both.json");
assert.equal(both.stack.length, 2);
const w2 = both.stack.find(id => id !== w1);
assert.equal(both.docked[w1]?.layer, "ontop");
assert.equal(both.docked[w2]?.layer, "desktop");
assert.equal(both.docked[w2]?.zoneId, "desktop-top-left");

const after = wm("after-undock.json");
assert.equal(after.docked[w1], undefined, "window 1 should be undocked after Super+P");
assert.deepEqual(after.boxes[w1], before.boxes[w1], "window 1 restored exact pre-dock floating geometry");
assert.equal(after.docked[w2]?.layer, "desktop", "window 2 remains docked on Desktop layer");

const final = wm("state/smoothium/desktop.json");
assert.deepEqual(final.stack, [], "all windows should be closed at end of run");

const log = read("log");
assert.equal(log.match(/check: .*: 0 of [1-9]\d* frames differed/g)?.length, 1, "expected 0 frame diffs");
assert.doesNotMatch(log, /TypeError|ReferenceError|Uncaught|failed to load/i);
console.log("docks-smoke: PASS (On-Top Dock, Desktop Dock, Show Desktop, Toggle On-Top, Super+Right-Click Menu, Undock)");
JS
