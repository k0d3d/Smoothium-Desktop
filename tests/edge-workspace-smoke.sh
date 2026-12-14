#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/edge-workspace.drive 6)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const state = JSON.parse(readFileSync(`${process.argv[2]}/edge.json`, "utf8"))["desktop.v1"];
assert.equal(state.active, 2, "holding at the edge did not switch workspace");
assert.equal(state.owner[1], 2, "the dragged window did not follow to the new workspace");
assert.deepEqual(state.stack, [1]);
assert.match(readFileSync(`${process.argv[2]}/log`, "utf8"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
