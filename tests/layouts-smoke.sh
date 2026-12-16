#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
opts='{"tiling":{"mode":"floating","auto":true,"innerGap":16,"outerGap":16,"edge":12,"ratios":[0.33,0.67],"defaultWidth":"half","centerActive":false}}'
result=$(DESKTOP_OPTIONS="$opts" OUTPUTS=1 SIZE=1280x800 tests/headless.sh desktop/desktop.tsx tests/layouts.drive 20)
echo "$result"
scratch=${result##* }
node --input-type=module - "$scratch" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const raw = path => JSON.parse(read(path));
const wm = path => raw(path)["desktop.v1"];
const strips = path => raw(path)["desktop.sliding.v1"] ?? {};

const before = wm("floating-before.json");
assert.equal(before.stack.length, 3, "expected 3 windows open in Floating mode");
const [w1, w2, w3] = before.stack;
assert.ok(before.boxes[w1], "window 1 should have an explicit dragged floating box");
assert.equal(before.modes[w3]?.maximized, true, "window 3 should start maximized");

const col1 = wm("columns-1.json");
assert.equal(col1.workspaceModes[1], "columns");
assert.deepEqual(col1.boxes, {}, "Columns mode should clear active floating boxes so windows tile");
assert.equal(col1.modes[w3]?.maximized, undefined, "Columns mode should unmaximize windows so they tile");
assert.deepEqual(col1.floatingBackup[w1]?.box, before.boxes[w1], "window 1 floating box backed up");
assert.ok(col1.floatingBackup[w2]?.box, "window 2 floating box backed up");
if (before.boxes[w2]) assert.deepEqual(col1.floatingBackup[w2]?.box, before.boxes[w2]);
assert.equal(col1.floatingBackup[w3]?.maximized, true, "window 3 maximized state backed up");
if (before.boxes[w3]) assert.deepEqual(col1.floatingBackup[w3]?.box, before.boxes[w3]);
else assert.equal(col1.floatingBackup[w3]?.box, undefined, "maximized untouched window should not snapshot workArea as floating box");

const stackedState = raw("sliding-stacked.json");
const stackedWm = stackedState["desktop.v1"];
assert.equal(stackedWm.workspaceModes[1], "sliding");
const stackedStrip = Object.values(stackedState["desktop.sliding.v1"] ?? {})[0];
assert.ok(stackedStrip, "expected persisted sliding strip state");
assert.ok(
  stackedStrip.columns.some(col => col.windows.length >= 2),
  `expected a vertically stacked column after Super+[, got ${JSON.stringify(stackedStrip.columns)}`,
);

const slidingWm = wm("sliding.json");
const slidingStrip = Object.values(strips("sliding.json"))[0];
assert.equal(slidingWm.workspaceModes[1], "sliding");
assert.equal(slidingStrip.columns.length, 3, "expected 3 columns after unstacking with Super+]");
assert.deepEqual(slidingWm.floatingBackup[w1]?.box, before.boxes[w1], "Sliding mode preserved window 1 floating backup");
assert.deepEqual(slidingWm.floatingBackup[w2]?.box, col1.floatingBackup[w2].box, "Sliding mode preserved window 2 floating backup");
assert.equal(slidingWm.floatingBackup[w3]?.maximized, true, "Sliding mode preserved window 3 maximized backup");

const after = wm("floating-after.json");
assert.equal(after.workspaceModes[1], "floating");
assert.deepEqual(after.boxes[w1], before.boxes[w1], "window 1 restored exact floating geometry");
assert.deepEqual(after.boxes[w2], col1.floatingBackup[w2].box, "window 2 restored exact floating geometry");
assert.equal(after.modes[w3]?.maximized, true, "window 3 restored maximized state");
assert.deepEqual(after.boxes[w3], before.boxes[w3], "window 3 restored exact pre-maximize floating geometry");
assert.deepEqual(after.floatingBackup, {}, "consumed floating backups should be cleared");

const settled = wm("floating-settled.json");
assert.deepEqual(settled.boxes, after.boxes, "floating boxes must not drift after settling");
assert.deepEqual(settled.modes, after.modes, "floating modes must not drift after settling");

const col2 = wm("columns-2.json");
assert.equal(col2.workspaceModes[1], "columns");
assert.deepEqual(col2.boxes, {}, "returning to Columns re-tiles windows cleanly");
assert.deepEqual(col2.floatingBackup[w1]?.box, before.boxes[w1], "second cycle preserves window 1 backup");
assert.deepEqual(col2.floatingBackup[w2]?.box, col1.floatingBackup[w2].box, "second cycle preserves window 2 backup");
assert.equal(col2.floatingBackup[w3]?.maximized, true, "second cycle preserves window 3 backup");

const final = wm("state/smoothium/desktop.json");
assert.deepEqual(final.stack, [], "all windows should be closed at end of run");

const log = read("log");
assert.equal(log.match(/check: .*: 0 of [1-9]\d* frames differed/g)?.length, 1, "expected 0 frame diffs");
assert.doesNotMatch(log, /TypeError|ReferenceError|Uncaught|failed to load/i);
console.log("layouts-smoke: PASS (Floating -> Columns -> Sliding Tiles -> Floating -> Columns)");
JS
