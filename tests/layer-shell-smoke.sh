#!/bin/sh
# A layer-shell client (slurp) takes the pointer over the scene and returns a selection.
set -eu
cd "$(dirname "$0")/.."
export DESKTOP_BASELINE=1 SIZE=1024x768 DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
export XDG_CURRENT_DESKTOP=smoothium
result=$(tests/headless.sh desktop/desktop.tsx tests/layer-shell.drive 9)
echo "$result"
dir=${result##*screenshots: }
node --input-type=module - "$dir" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const dir = process.argv[2];
const read = name => readFileSync(`${dir}/${name}`, "utf8");
assert.match(read("slurp.out").trim(), /^\d+,\d+ \d+x\d+$/,
  "slurp did not return a layer-shell selection");
assert.doesNotMatch(read("slurp.err"), /error|not supported|failed/i,
  "slurp reported a layer-shell error");
assert.match(read("log"), /check: .*: 0 of \d+ frames differed/);
JS
