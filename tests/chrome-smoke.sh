#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(DESKTOP_FAVORITES="['foot.desktop']" SIZE=1024x768 tests/headless.sh examples/desktop.tsx tests/chrome.drive 10)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const selected = JSON.parse(read("selected.json"));
assert.deepEqual(selected["desktop.favorites"], ["foot"]);
assert.equal(selected["desktop.clock24"], false);
const state = selected["desktop.v1"];
assert.equal(state.stack.length, 2);
assert.equal(state.stack.at(-1), Math.min(...state.stack));
const final = JSON.parse(read("state/proscenium/desktop.json"));
assert.deepEqual(final["desktop.v1"].stack, []);
assert.match(read("log"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
