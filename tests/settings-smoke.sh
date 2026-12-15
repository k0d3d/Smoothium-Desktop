#!/bin/sh
# The native Desktop Settings sheet: edit, save, live reload, plugin toggle.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export DESKTOP_CONFIG="$tmp/desktop.json" DESKTOP_EDITOR="$PWD/scripts/desktop-config"
export DESKTOP_BASELINE=0 SIZE=1024x768 SHARING=1
export DESKTOP_CAPTURE="${DESKTOP_CAPTURE:-${XDG_DATA_HOME:-$HOME/.local/share}/smoothium/baseline/phase8}"
scripts/desktop-config reset
export XDG_CURRENT_DESKTOP=smoothium XDG_DESKTOP_PORTAL_DIR="$tmp" XDG_DATA_HOME="$tmp"
mkdir "$tmp/applications"
cp data/smoothium.portal "$tmp/"
cp data/org.smoothium.Plugins.desktop "$tmp/applications/"
result=$(tests/headless.sh desktop/desktop.tsx tests/settings.drive 25)
echo "$result"
dir=${result##* }
/usr/bin/python3 - "$dir" <<'PY'
import json
import sys
from pathlib import Path
d = Path(sys.argv[1])
from PIL import Image, ImageChops
expected = Image.open(d/"toggled.png").convert("RGB").crop((160,80,800,480))
actual = Image.open(d/"region.png").convert("RGB")
assert ImageChops.difference(expected, actual).getbbox() is None, "capture omitted Settings"
after_save = Image.open(d/"after-save.png").convert("RGB").crop((112,64,912,704))
closed = Image.open(d/"closed.png").convert("RGB").crop((112,64,912,704))
assert ImageChops.difference(after_save, closed).getbbox(), "Save closed Settings or explicit close did not close it"
saved = json.loads((d/"saved.json").read_text())["tiling"]
assert saved["auto"] is False, "editing a switch did not save"
log = (d/"log").read_text()
assert "[settings] opened" in log and "[settings] closed" in log
assert "(reload" in log, "saving did not reload the running world"
assert "TypeError" not in log and "failed" not in log
plugins = {p["id"]:p for p in json.loads((d/"plugins.json").read_text())}
assert not plugins["screenshot"]["enabled"], "plugin toggle did not disable Screenshot"
assert plugins["screenshot"]["values"]["language"]=="fra", "OCR language was not saved verbatim"
for shot in ("desktop.png","plugins.png","altscape-detail.png","screenshot-detail.png","after-save.png","closed.png"):
    assert (d/shot).stat().st_size > 10000, shot
PY
