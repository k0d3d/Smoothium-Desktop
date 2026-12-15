#!/bin/sh
# The GSConnect ydotool/wtype command names drive Smoothium's virtual seat.
set -eu
cd "$(dirname "$0")/.."
bin=$(mktemp -d)
trap 'rm -rf "$bin"' EXIT
ln -s "$PWD/build/meson/smoothium-input" "$bin/ydotool"
ln -s "$PWD/build/meson/smoothium-input" "$bin/wtype"
result=$(PATH="$bin:$PATH" SIZE=1024x768 tests/headless.sh tests/input-probe.tsx tests/input-probe.drive 9)
echo "$result"
dir=${result##* }
/usr/bin/python3 - "$dir" <<'PY'
import re
import sys
from pathlib import Path
d = Path(sys.argv[1])
log = (d/"log").read_text()
assert re.search(r"\[input-probe\] down 272 280 240", log), "relative motion + left click did not arrive"
assert re.search(r"\[input-probe\] down 273 ", log), "right click did not arrive"
assert re.search(r"\[input-probe\] down 274 ", log), "middle click did not arrive"
assert len(re.findall(r"\[input-probe\] up 272", log)) >= 2, "hold/release did not arrive"
assert re.search(r"\[input-probe\] wheel 12", log), "ydotool scroll did not arrive"
assert re.search(r"\[input-probe\] key h \"h\"", log), "wtype did not type h"
assert re.search(r"\[input-probe\] key i \"i\"", log), "wtype did not type i"
assert re.search(r"\[input-probe\] key Shift_L ", log), "ydotool modifiers did not arrive"
assert re.search(r"\[input-probe\] key A \"A\"", log), "ydotool shifted key did not arrive"
PY
