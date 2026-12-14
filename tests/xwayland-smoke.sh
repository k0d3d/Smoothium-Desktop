#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null XWAYLAND=1 SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/xwayland.drive 8)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = file => readFileSync(`${process.argv[2]}/${file}`, "utf8");
assert.match(read("x11-display"), /^:[0-9]+$/);
const open = JSON.parse(read("x11.json"))["desktop.v1"];
assert.equal(open.stack.length, 1, "the X11 window was not managed");
const closed = JSON.parse(read("closed.json"))["desktop.v1"];
assert.deepEqual(closed.stack, [], "the X11 window did not close");
const log = read("log");
assert.match(log, /Starting Xwayland on :[0-9]+/);
assert.match(log, /check: .*: 0 of [1-9]\d* frames differed/);
JS
