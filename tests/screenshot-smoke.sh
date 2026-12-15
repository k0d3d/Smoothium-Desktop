#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
export DESKTOP_WALLPAPER="$fixture/test.png" XDG_CURRENT_DESKTOP=smoothium
export XDG_DESKTOP_PORTAL_DIR="$fixture" SHARING=1 SIZE=1024x768 OUTPUTS=2 ONCE=1
cp data/smoothium.portal "$fixture/"
export XDG_DATA_HOME="$fixture"
mkdir "$fixture/applications"
cp data/org.smoothium.Plugins.desktop "$fixture/applications/"
/usr/bin/python3 - <<'PY'
from PIL import Image, ImageDraw, ImageFont
import os
im = Image.new("RGB", (1024,768), "#193547")
ImageDraw.Draw(im).text((140,160), "Hello Smoothium\nSettings and shortcuts", fill="white",
                        font=ImageFont.truetype("DejaVuSans.ttf", 13))
im.save(os.environ["DESKTOP_WALLPAPER"])
PY
result=$(tests/headless.sh desktop/desktop.tsx tests/screenshot.drive 21)
echo "$result"
/usr/bin/python3 - "${result##* }" <<'PY'
from pathlib import Path
from PIL import Image
import sys
d = Path(sys.argv[1])
assert (d/"copy.png").stat().st_size, "clicking Copy after release did not provide a PNG"
copy = Image.open(d/"copy.png")
assert copy.size == (400,200), copy.size
saved, = (d/"pictures/Screenshots").glob("*.png")
assert Image.open(saved).tobytes() == copy.tobytes()
assert (d/"unchanged.png").read_bytes() == (d/"copy.png").read_bytes()
text = (d/"text").read_text()
assert "Hello Smoothium" in text and "Settings and shortcuts" in text, text
assert Image.open(d/"screen.png").size == (1024,768)
assert "/screenshot" not in (d/"disabled").read_text()
assert "/screenshot" in (d/"enabled").read_text()
assert "bound: region, screen" in (d/"doctor").read_text()
PY
