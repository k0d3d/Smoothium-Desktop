#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(XDG_CURRENT_DESKTOP=proscenium SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/activities.drive 13)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const state = path => JSON.parse(read(path))["desktop.v1"];
const dropped = state("drop.json");
assert.equal(dropped.active, 2);
assert.equal(dropped.owner[dropped.stack[0]], 2);
assert.equal(state("settings.json").stack.length, 2);
const final = JSON.parse(read("state/proscenium/desktop.json"));
assert.ok(final["desktop.visits"]["org.gnome.Settings"]?.length);
assert.deepEqual(final["desktop.v1"].stack, []);
assert.match(read("log"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
