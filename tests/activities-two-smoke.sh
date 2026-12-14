#!/bin/sh
# The overview's workspace drop on a two-output layout whose primary is the
# RIGHT output (HEADLESS-2 at x=1920), as the live GNOME layout imports it.
#
# The gesture must use the output-local coordinates the compositor reports for
# a card inside its Screen. It fails if the drop point is taken as layout-global
# (then a fix would subtract output.x) or as the card's own corner (no grab).
set -eu
cd "$(dirname "$0")/.."
# A session of our own, whether or not the caller already started one.
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
    exec dbus-run-session -- "$0" "$@"
fi
: "${DBUS_SYSTEM_BUS_ADDRESS:=unix:path=/dev/null}"
export DBUS_SYSTEM_BUS_ADDRESS
scratch=$(mktemp -d "/tmp/prosc-${TAG:+$TAG-}two-XXXXXX")
mkdir -p "$scratch/run" "$scratch/state/proscenium" "$scratch/config" "$scratch/pictures"
chmod 700 "$scratch/run"
# Seed the layout the live session imported from GNOME's monitors.xml before the world starts.
cat > "$scratch/state/proscenium/desktop.json" <<'JSON'
{
  "desktop.primary": "HEADLESS-2",
  "desktop.displays": {
    "HEADLESS-1": {"x": 0, "y": 0, "enabled": true, "scale": 1},
    "HEADLESS-2": {"x": 1920, "y": 0, "enabled": true, "scale": 1}
  }
}
JSON
export PROSCENIUM_TEST_SCRATCH="$scratch"
export XDG_RUNTIME_DIR="$scratch/run" XDG_STATE_HOME="$scratch/state"
export XDG_CONFIG_HOME="$scratch/config" XDG_PICTURES_DIR="$scratch/pictures"
export XDG_CURRENT_DESKTOP=proscenium WAYLAND_DISPLAY=wayland-0
# Never let a drive reach the desktop this one runs in.
unset DISPLAY PROSCENIUM_SOCKET PROSCENIUM_PARENT PROSCENIUM_WORLD
result=$(OUTPUTS=2 SIZE=1920x1080 tests/headless.sh examples/desktop.tsx tests/activities-two.drive 14)
echo "$result"
node --input-type=module - "$scratch" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(`${process.argv[2]}/${path}`, "utf8");
const saved = JSON.parse(read("drop.json"));
assert.equal(saved["desktop.primary"], "HEADLESS-2", "the right-hand output was not the primary");
const state = saved["desktop.v1"];
const ids = Object.keys(state.owner).map(Number);
const moved = ids.find(id => state.owner[id] === state.active);
const stayed = ids.find(id => state.owner[id] !== state.active);
assert.equal(state.order.indexOf(state.active), 1, "the drop did not switch to the second workspace");
assert.ok(moved !== undefined, "the dropped window did not follow the drop");
assert.equal(state.monitor[moved], "HEADLESS-2", "the dropped window was not on the primary");
assert.equal(state.stack.at(-1), moved, "the dropped window was not focused");
assert.ok(stayed !== undefined, "the untouched window left its workspace");
assert.equal(state.owner[stayed], state.order[0], "the untouched window left its workspace");
const log = read("log");
assert.match(log, /check: HEADLESS-2: 0 of [1-9]\d* frames differed from a full redraw/);
assert.match(log, /check: HEADLESS-1: 0 of [1-9]\d* frames differed from a full redraw/);
assert.doesNotMatch(log, /TypeError|ReferenceError|Uncaught|failed to load/i);
JS
