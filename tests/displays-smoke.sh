#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/displays.drive 7)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = file => readFileSync(`${process.argv[2]}/${file}`, "utf8");
const saved = JSON.parse(read("displays.json"));
assert.equal(saved["desktop.primary"], "HEADLESS-1", "the Displays panel did not open or set a primary");
assert.match(read("log"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
