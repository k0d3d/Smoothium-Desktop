#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
dir=$(mktemp -d /tmp/prosc-design-XXXXXX)
trap 'rm -rf "$dir"' EXIT
result=$(DESIGN_SHOT="$dir" DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null SIZE=1200x900 \
    tests/headless.sh examples/design.tsx tests/design.drive 3)
echo "$result"
node --input-type=module - "$dir/design.png" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const png = readFileSync(process.argv[2]);
assert.equal(png.toString("ascii", 1, 4), "PNG");
assert.equal(png.readUInt32BE(16), 1200);
assert.equal(png.readUInt32BE(20), 900);
assert.ok(png.length > 20000, "the board looks empty");
JS
