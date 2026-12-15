#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(SHARING=1 DESKTOP_OPTIONS='{}' DESKTOP_FAVORITES='[]' SIZE=1024x768 tests/headless.sh desktop/desktop.tsx tests/services.drive 13)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
const root = process.argv[2];
const read = file => readFileSync(`${root}/${file}`,"utf8");
assert.equal(read("action").trim(),"default");
assert.equal(JSON.parse(read("state/smoothium/desktop.json"))["desktop.quiet"],true);
assert.equal(read("selection"),"first sample");
assert.ok(existsSync(`${root}/activated`),"indicator did not activate");
assert.match(read("log"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
