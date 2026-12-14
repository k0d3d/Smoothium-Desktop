#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/recovery.drive 9)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = file => readFileSync(`${process.argv[2]}/${file}`, "utf8");
// The terminal kept what it had and kept receiving keys after the desktop was rebuilt.
assert.equal(read("received"), "before\nafter\n");
const state = JSON.parse(read("recovered.json"))["desktop.v1"];
assert.equal(state.stack.length, 1, "the window did not survive the director restart");
const log = read("log");
assert.match(log, /director exited with status 137/);
assert.match(log, /starting the director again in a second/);
assert.equal(log.match(/director proscenium connected/g)?.length, 2);
assert.equal(log.match(/\[stage\] loaded desktop\.tsx/g)?.length, 2);
assert.match(log, /check: .*: 0 of [1-9]\d* frames differed/);
JS
