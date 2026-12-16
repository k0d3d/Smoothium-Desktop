#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
opts='{"tiling":{"mode":"floating","auto":true,"innerGap":16,"outerGap":16,"edge":12,"ratios":[0.33,0.67],"defaultWidth":"half","centerActive":false}}'
result=$(DESKTOP_OPTIONS="$opts" OUTPUTS=2 SIZE=1280x800 tests/headless.sh desktop/desktop.tsx tests/layouts.drive 24)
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
assert.equal(before.stack.length, 4, "expected 4 windows open across 2 monitors");
const mon1Wins = before.stack.filter(id => before.monitor[id] === "HEADLESS-1");
const mon2Wins = before.stack.filter(id => before.monitor[id] === "HEADLESS-2");
assert.equal(mon1Wins.length, 3, "expected 3 windows on HEADLESS-1");
assert.equal(mon2Wins.length, 1, "expected 1 window on HEADLESS-2");
const [w1, w2, w3] = mon1Wins;
const [m2] = mon2Wins;
assert.ok(before.boxes[w1], "window 1 should have an explicit dragged floating box");
assert.ok(before.boxes[m2], "monitor 2 window should have an explicit dragged floating box");
assert.equal(before.modes[w3]?.maximized, true, "window 3 on monitor 1 should start maximized");

const col1 = wm("columns-1.json");
assert.equal(col1.workspaceModes[1]?.["HEADLESS-1"], "columns");
assert.equal(col1.workspaceModes[1]?.["HEADLESS-2"], undefined, "monitor 2 must retain its layout when mouse is on monitor 1");
assert.equal(col1.boxes[w1], undefined);
assert.equal(col1.boxes[w2], undefined);
assert.equal(col1.boxes[w3], undefined);
assert.deepEqual(col1.boxes[m2], before.boxes[m2], "monitor 2 window geometry must stay untouched");
assert.equal(col1.modes[w3]?.maximized, undefined, "monitor 1 window 3 unmaximized for tiling");
assert.deepEqual(col1.floatingBackup[w1]?.box, before.boxes[w1], "window 1 floating box backed up");
assert.ok(col1.floatingBackup[w2]?.box, "window 2 floating box backed up");
assert.equal(col1.floatingBackup[w3]?.maximized, true, "window 3 maximized state backed up");
assert.equal(col1.floatingBackup[m2], undefined, "monitor 2 window must not be backed up or touched");

const stackedState = raw("sliding-stacked.json");
const stackedWm = stackedState["desktop.v1"];
assert.equal(stackedWm.workspaceModes[1]?.["HEADLESS-1"], "sliding");
assert.equal(stackedWm.workspaceModes[1]?.["HEADLESS-2"], undefined);
assert.deepEqual(stackedWm.boxes[m2], before.boxes[m2], "monitor 2 window remains floating during monitor 1 Sliding Tiles");
const stackedStrip = stackedState["desktop.sliding.v1"]?.["1:HEADLESS-1"];
assert.ok(stackedStrip, "expected persisted sliding strip state for HEADLESS-1");
assert.ok(
  stackedStrip.columns.some(col => col.windows.length >= 2),
  `expected a vertically stacked column after Super+[, got ${JSON.stringify(stackedStrip.columns)}`,
);

const slidingWm = wm("sliding.json");
const slidingStrip = strips("sliding.json")["1:HEADLESS-1"];
assert.equal(slidingWm.workspaceModes[1]?.["HEADLESS-1"], "sliding");
assert.equal(slidingStrip.columns.length, 3, "expected 3 columns after unstacking with Super+]");
assert.deepEqual(slidingWm.floatingBackup[w1]?.box, before.boxes[w1]);
assert.deepEqual(slidingWm.floatingBackup[w2]?.box, col1.floatingBackup[w2].box);
assert.equal(slidingWm.floatingBackup[w3]?.maximized, true);

const after = wm("floating-after.json");
assert.equal(after.workspaceModes[1]?.["HEADLESS-1"], "floating");
assert.equal(after.workspaceModes[1]?.["HEADLESS-2"], undefined);
assert.deepEqual(after.boxes[w1], before.boxes[w1], "window 1 restored exact floating geometry");
assert.deepEqual(after.boxes[w2], col1.floatingBackup[w2].box, "window 2 restored exact floating geometry");
assert.equal(after.modes[w3]?.maximized, true, "window 3 restored maximized state");
assert.deepEqual(after.boxes[w3], before.boxes[w3], "window 3 restored exact pre-maximize floating geometry");
assert.deepEqual(after.boxes[m2], before.boxes[m2], "monitor 2 window never moved");
assert.deepEqual(after.floatingBackup, {}, "consumed floating backups should be cleared");

const settled = wm("floating-settled.json");
assert.deepEqual(settled.boxes, after.boxes, "floating boxes must not drift after settling");
assert.deepEqual(settled.modes, after.modes, "floating modes must not drift after settling");

const mon2Col = wm("monitor2-columns.json");
assert.equal(mon2Col.workspaceModes[1]?.["HEADLESS-1"], "floating", "monitor 1 stays Floating when mouse toggles monitor 2");
assert.equal(mon2Col.workspaceModes[1]?.["HEADLESS-2"], "columns", "monitor 2 switches to Columns when mouse is on monitor 2");
assert.equal(mon2Col.boxes[m2], undefined, "monitor 2 window is now tiled in Columns");
assert.deepEqual(mon2Col.floatingBackup[m2]?.box, before.boxes[m2], "monitor 2 window backed up its floating box");
assert.deepEqual(mon2Col.boxes[w1], before.boxes[w1], "monitor 1 window 1 untouched when monitor 2 toggles");
assert.equal(mon2Col.modes[w3]?.maximized, true, "monitor 1 window 3 stays maximized when monitor 2 toggles");

const final = wm("state/smoothium/desktop.json");
assert.deepEqual(final.stack, [], "all windows should be closed at end of run");

const log = read("log");
assert.equal(log.match(/check: .*: 0 of [1-9]\d* frames differed/g)?.length, 2, "expected 0 frame diffs across both monitors");
assert.doesNotMatch(log, /TypeError|ReferenceError|Uncaught|failed to load/i);
console.log("layouts-smoke: PASS (2-monitor independent Floating <-> Columns <-> Sliding Tiles)");
JS
