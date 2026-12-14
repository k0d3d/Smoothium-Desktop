#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DESKTOP_OPTIONS='{}' DESKTOP_FAVORITES="['foot.desktop']" DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null SIZE=1024x768 tests/headless.sh desktop/desktop.tsx tests/displays.drive 7)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = file => readFileSync(`${process.argv[2]}/${file}`, "utf8");
const saved = JSON.parse(read("displays.json"));
assert.equal(saved["desktop.primary"], "HEADLESS-1", "the Displays panel did not open or set a primary");
const scale = name => JSON.parse(read(name))["desktop.displays"]["HEADLESS-1"].scale;
assert.equal(scale("scale125.json"), 1.25, "125% was not saved");
assert.equal(scale("scale150.json"), 1.5, "150% was not saved");
assert.equal(scale("scale200.json"), 2, "200% was not saved");
assert.equal(JSON.parse(read("scale125.json"))["desktop.displays"]["HEADLESS-1"].mode.width, 1024,
  "scale changed the mode");
const log = read("log");
assert.match(log, /\[displays\] applied .*HEADLESS-1/, "no scale was applied");
assert.doesNotMatch(log, /\[displays\] rejected/, "the compositor rejected a scale");
assert.match(log, /check: .*: 0 of [1-9]\d* frames differed/);
JS
