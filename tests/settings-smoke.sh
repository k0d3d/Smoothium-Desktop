#!/bin/sh
# The native Desktop Settings sheet: edit, save, live reload, plugin toggle.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export DESKTOP_CONFIG="$tmp/desktop.json" DESKTOP_EDITOR="$PWD/scripts/desktop-config"
export DESKTOP_BASELINE=0 SIZE=1024x768 SHARING=1
scripts/desktop-config reset
result=$(tests/headless.sh desktop/desktop.tsx tests/settings.drive 13)
echo "$result"
dir=${result##* }
/usr/bin/python3 - "$dir" <<'PY'
import json
import sys
from pathlib import Path
d = Path(sys.argv[1])
saved = json.loads((d/"saved.json").read_text())["tiling"]
assert saved["auto"] is False, "editing a switch did not save"
log = (d/"log").read_text()
assert "[settings] opened" in log and "[settings] closed" in log
assert "(reload" in log, "saving did not reload the running world"
assert "TypeError" not in log and "failed" not in log
plugins = {p["id"]:p for p in json.loads((d/"plugins.json").read_text())}
assert not plugins["screenshot"]["enabled"], "plugin toggle did not disable Screenshot"
for shot in ("desktop.png","plugins.png"):
    assert (d/shot).stat().st_size > 10000, shot
PY
