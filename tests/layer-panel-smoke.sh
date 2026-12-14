#!/bin/sh
# A layer-shell panel with an 80px exclusive zone shrinks the work area the world
# sees, and its popup is slid back onto the output instead of hanging off the edge.
set -eu
cd "$(dirname "$0")/.."
export DESKTOP_BASELINE=1 SIZE=1024x768 DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
export XDG_CURRENT_DESKTOP=smoothium
result=$(tests/headless.sh tests/layer-panel.tsx tests/layer-panel.drive 7)
echo "$result"
dir=${result##*screenshots: }
node --input-type=module - "$dir" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const dir = process.argv[2];
const read = name => readFileSync(`${dir}/${name}`, "utf8");
const log = read("log");
const out = read("panel.out");
assert.match(log, /\[workarea\] HEADLESS-1 \{"x":0,"y":0,/,
  "the world did not see the initial work area");
assert.match(log, /\[workarea\] HEADLESS-1 \{"x":0,"y":80,/,
  "the exclusive zone did not shrink the work area");
assert.match(out, /^configured 1024x80$/m, "the panel was not configured as the top bar");
const popup = out.match(/^popup (-?\d+) (-?\d+) (\d+)x(\d+)$/m);
assert.ok(popup, "the panel popup was never configured");
const [x, y, width, height] = popup.slice(1).map(Number);
assert.deepEqual([width, height], [200, 100], "the popup was not configured at its size");
assert.ok(x >= 0 && y >= 0 && x + width <= 1024 && y + height <= 768,
  `the popup hangs off the output at ${x},${y}`);
assert.ok(x < 900, `the popup was not slid back onto the output (x=${x})`);
assert.doesNotMatch(read("panel.err"), /error|failed/i,
  "the layer-shell client reported a failure");
JS
