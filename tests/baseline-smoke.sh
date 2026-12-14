#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export DESKTOP_BASELINE=1 OUTPUTS=2 SIZE=1920x1080 DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
export XDG_CURRENT_DESKTOP=smoothium
# The capture shortcuts launch Enquadre; a stand-in records the command they run.
bin=$(mktemp -d "${TMPDIR:-/tmp}/smoothium-enquadre.XXXXXX")
trap 'rm -rf "$bin"' EXIT
cat > "$bin/enquadre" <<'SH'
#!/bin/sh
printf '%s\n' "$*" >> "${SMOOTHIUM_TEST_SCRATCH:?}/enquadre.log"
SH
chmod +x "$bin/enquadre"
export PATH="$bin:$PATH"
result=$(tests/headless.sh desktop/desktop.tsx tests/baseline.drive 20)
echo "$result"
node --input-type=module - "${result##*screenshots: }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = name => readFileSync(`${process.argv[2]}/${name}`, "utf8");
const state = name => JSON.parse(read(`${name}.json`))["desktop.v1"];
const header = state("header");
const [id] = header.stack;
assert.equal(header.monitor[id], "HEADLESS-2", "GTK title bar crosses seam");
const right = state("right");
assert.equal(right.monitor[id], "HEADLESS-2");
assert.ok(right.boxes[id].x > header.boxes[id].x, "Super drag updates floating placement");
assert.equal(right.active, 1, "holding over other display does not switch workspace");
assert.ok(right.boxes[id].x >= 0 && right.boxes[id].x < 830);
const left = state("left");
assert.equal(left.monitor[id], "HEADLESS-1", "overview drag crosses back");
const both = state("both");
assert.equal(both.monitor[id], "HEADLESS-2");
assert.equal(both.owner[id], both.active);
assert.equal(both.active, 2, "drop on remote thumbnail switches workspace");
assert.deepEqual(both.order, [2,3]);
assert.deepEqual(read("enquadre.log").trim().split("\n"), ["--screen", "--capture"],
  "capture shortcuts launched Enquadre");
assert.doesNotMatch(read("log"), /TypeError|ReferenceError|Uncaught|failed to load/i);
JS
