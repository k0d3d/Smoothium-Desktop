#!/bin/sh
# Cancelling a capture overlay must not dismiss the shell sheet underneath.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/applications"
cp data/smoothium.portal "$tmp/"
cp data/org.smoothium.Plugins.desktop "$tmp/applications/"
export XDG_CURRENT_DESKTOP=smoothium XDG_DESKTOP_PORTAL_DIR="$tmp"
export XDG_DATA_HOME="$tmp" SHARING=1 SIZE=1024x768 ONCE=1
export DESKTOP_OPTIONS='{}' DESKTOP_FAVORITES='[]'
result=$(tests/headless.sh desktop/desktop.tsx tests/overlays.drive 9 2>/dev/null)
echo "$result"
dir=${result##* }
/usr/bin/python3 - "$dir" <<'PY'
import sys
from pathlib import Path
from PIL import Image, ImageChops
d = Path(sys.argv[1])
box = (560, 360, 960, 760)
def crop(name):
    return Image.open(d/name).convert("RGB").crop(box)
quick, capturing, kept, closed = map(crop, ("quick.png", "capturing.png", "kept.png", "closed.png"))
assert ImageChops.difference(quick, capturing).getbbox(), "capture overlay did not open over Quick Settings"
assert not ImageChops.difference(quick, kept).getbbox(), "cancelling capture closed or changed Quick Settings"
assert ImageChops.difference(quick, closed).getbbox(), "Escape no longer closes Quick Settings"
log = (d/"log").read_text()
assert "[screenshot] portal bound: screen region" in log
PY
