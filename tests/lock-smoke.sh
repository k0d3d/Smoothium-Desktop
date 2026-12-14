#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-manual}" in
    manual) drive=lock; timeout=0 ;;
    idle) drive=idle; timeout=3 ;;
    auth) drive=auth; timeout=0; export OMARCHY_POLKIT_PREVIEW=1 ;;
    restart) drive=lock-recovery; timeout=0 ;;
    *) exit 2 ;;
esac
result=$(DESKTOP_IDLE_SECONDS=$timeout OUTPUTS=2 SIZE=1024x768 tests/headless.sh examples/desktop.tsx "tests/$drive.drive" 9)
echo "$result"
node --input-type=module - "${result##* }" "$drive" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = file => readFileSync(`${process.argv[2]}/${file}`, "utf8");
const auth = process.argv[3] === "auth";
const restart = process.argv[3] === "lock-recovery";
assert.equal(read("received"), auth ? "after\n" : "before\n");
const log = read("log");
if (!auth) assert.match(log, /input\.c:\d+\] session locked/);
assert.doesNotMatch(log, /desktop: session unlocked|TypeError|ReferenceError/);
assert.equal(log.match(/check: .*: 0 of [1-9]\d* frames differed/g)?.length,2);
if (restart) {
  // The compositor held the lock itself through the crash, and the new director locked again.
  assert.match(log, /director exited with status 137/);
  assert.equal(log.match(/desktop: session locked/g)?.length, 2);
  assert.equal(log.match(/director proscenium connected/g)?.length, 2);
}
const saved = read("state/proscenium/desktop.json");
assert.doesNotMatch(saved,/blocked|hidden|leaked/);
assert.equal(JSON.parse(saved)["desktop.v1"].stack.length,1);
JS
