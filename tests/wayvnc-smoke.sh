#!/bin/sh
# wayvnc is allowed to see the virtual input devices and starts a VNC server on a headless seat.
set -eu
cd "$(dirname "$0")/.."
export DESKTOP_BASELINE=1 SIZE=1024x768 SHARING=1 DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
export XDG_CURRENT_DESKTOP=smoothium
result=$(tests/headless.sh desktop/desktop.tsx tests/wayvnc.drive 8)
echo "$result"
dir=${result##*screenshots: }
node --input-type=module - "$dir" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const dir = process.argv[2];
const read = name => readFileSync(`${dir}/${name}`, "utf8");
assert.match(read("listen.txt"), /127\.0\.0\.1:5900|\[::1\]:5900|\*:5900/,
  "wayvnc did not listen on 5900");
const errors = read("wayvnc.err").split("\n")
  .filter(line => !/Compositor has gone away/.test(line)).join("\n");
assert.doesNotMatch(errors, /failed|error|cannot|not supported/i,
  "wayvnc reported a failure");
JS
