#!/bin/sh
# Moving the pointer into the top-left hot corner must open the same
# Overview the Super key shows.
set -eu
cd "$(dirname "$0")/.."
result=$(SHARING=1 SIZE=1024x768 OUTPUTS=1 ONCE=1 tests/headless.sh desktop/desktop.tsx tests/hotcorner.drive 14)
echo "$result"
dir=${result##* }
/usr/bin/python3 - "$dir" <<'PY'
import subprocess, sys, pathlib
d = pathlib.Path(sys.argv[1])
def raw(name):
    return subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(d / name),
                                    "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
before, after = raw("before.png"), raw("after.png")
assert before and len(before) == len(after), (len(before), len(after))
changed = sum(x != y for x, y in zip(before, after)) / len(before)
assert changed > 0.05, f"screen barely changed ({changed:.3f}); hot corner did not open Overview"
print("hot corner ok:", round(changed, 3), "of pixels changed")
PY
