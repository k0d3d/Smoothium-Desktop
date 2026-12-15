#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
port="${PORT_ROOT:-$HOME/Projects/ShellWorkspacePort}"
export DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export DESKTOP_CONFIG="$tmp/desktop.json"
cp "$port/baseline/phase8/defaults.json" "$DESKTOP_CONFIG"
export DESKTOP_EDITOR="$PWD/scripts/desktop-config" DESKTOP_FAVORITES="['foot.desktop']"
DESKTOP_OPTIONS=$("$DESKTOP_EDITOR" show)
export DESKTOP_OPTIONS
result=$(SIZE=1024x768 tests/headless.sh desktop/desktop.tsx tests/preferences.drive 10)
echo "$result"
node --input-type=module - "${result##* }" <<'JS'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = file=>readFileSync(`${process.argv[2]}/${file}`,"utf8");
const editor = JSON.parse(read("preferences.json"))["desktop.v1"].stack;
assert.equal(editor.length,0,"native settings must not create a second window");
assert.match(read("log"), /\[settings\] opened/);
assert.match(read("log"), /\[settings\] closed/);
const apps = JSON.parse(read("apps.json"))["desktop.v1"].stack;
assert.equal(apps.length,1,"app grid did not launch a terminal");
assert.notEqual(apps[0],editor[0]);
const restored = JSON.parse(read("restored.json"))["desktop.v1"];
assert.equal(restored.stack.at(-1),apps[0]);
assert.ok(!restored.modes[apps[0]]?.maximized,"Super+Down did not unmaximize");
assert.match(read("log"), /check: .*: 0 of [1-9]\d* frames differed/);
JS
