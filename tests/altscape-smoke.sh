#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for language in lens form; do
    result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 TAG="altscape-$language" \
        DESKTOP_OPTIONS="{\"theme\":{\"language\":\"$language\"}}" \
        tests/headless.sh desktop/desktop.tsx tests/altscape.drive 17)
    echo "$result"
    dir=${result##* }
    grep -q '^altscape 1.0.0 API 1 enabled panel, overview, overlay, actions, shortcuts' "$dir/doctor"
    grep -q 'bound: open, previous' "$dir/doctor"
    ! grep -q '\[plugin:altscape\]' "$dir/log"
    ! grep -q 'desktop.tsx failed' "$dir/log"
    node --input-type=module - "$dir" "$language" <<'JS'
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const dir = process.argv[2];
const state = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"))["desktop.v1"];
const config = JSON.parse(readFileSync(`${dir}/config/smoothium/plugins.json`, "utf8"));
assert.equal(state.order.length, 3);
assert.equal(state.stack.length, 3);
assert.equal(config.settings.altscape.layout, "stack");
// Started on workspace 2, filtered to other workspaces, released Alt onto workspace 1.
assert.equal(state.active, 1, "Alt release should switch away from workspace 2");
for (const shot of ["gallery", "overview", "after-super", "other", "after", "super-overview"])
    assert.ok(existsSync(`${dir}/${shot}.png`), `${shot} screenshot`);
JS
done
