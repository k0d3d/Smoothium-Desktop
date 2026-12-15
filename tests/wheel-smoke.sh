#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 SIZE=1280x720 TAG=wheel \
    DESKTOP_OPTIONS='{}' tests/headless.sh desktop/desktop.tsx tests/wheel.drive 10)
echo "$result"
dir=${result##* }
node --input-type=module - "$dir" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const dir = process.argv[2];
const active = name => JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8"))["desktop.v1"].active;
assert.equal(active("before"), 1);
assert.equal(active("super-wheel"), 2, "Super+wheel should switch workspace");
assert.equal(active("overview-wheel"), 1, "wheel in Overview should switch workspace back");
JS
