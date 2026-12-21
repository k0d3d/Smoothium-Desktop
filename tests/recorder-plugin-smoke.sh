#!/bin/sh
# Starts and stops a recording through the recorder plugin's shortcut and
# checks that the plugin saved a playable file.
set -eu
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
videos=$(mktemp -d)
trap 'rm -rf "$fixture" "$videos"' EXIT
portals="$fixture/portals"
mkdir -p "$portals"
for descriptor in /usr/share/xdg-desktop-portal/portals/*.portal; do
    ln -sf "$descriptor" "$portals/"
done
cp data/smoothium.portal "$portals/"
runtime="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export XDG_DESKTOP_PORTAL_DIR="$portals" XDG_CURRENT_DESKTOP=smoothium XDG_VIDEOS_DIR="$videos"
export PIPEWIRE_RUNTIME_DIR="${PIPEWIRE_RUNTIME_DIR:-$runtime}"
export PULSE_SERVER="${PULSE_SERVER:-unix:$runtime/pulse/native}"
export SMOOTHIUM_CAPTURE="$PWD/build/meson/smoothium-capture"
export SHARING=1 SIZE=1024x768 OUTPUTS=1 ONCE=1
result=$(tests/headless.sh desktop/desktop.tsx tests/recorder-plugin.drive 32)
echo "$result"
dir=${result##* }
echo "--- plugin report ---"
cat "$dir/run/smoothium-plugins.json"
echo "--- saved files ---"
find "$videos" -type f -printf '%s %p\n'
file=$(find "$videos" -name '*.mp4' | head -1)
test -n "$file"
test -s "$file"
/usr/bin/python3 - "$videos" "$dir/run/smoothium-plugins.json" <<'PY'
import json, pathlib, subprocess, sys
report = json.loads(pathlib.Path(sys.argv[2]).read_text())
assert not report["errors"], report
assert set(report["bound"]["recorder"]) == {"toggle", "pause"}, report
files = list(pathlib.Path(sys.argv[1]).rglob("*.mp4"))
assert len(files) == 2, files
assert not list(pathlib.Path(sys.argv[1]).rglob("*.part"))
for file in files:
    probe = json.loads(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(file)]))
    streams = {s["codec_type"]: s for s in probe["streams"]}
    assert streams["video"]["codec_name"] == "h264", streams
    assert (streams["video"]["width"], streams["video"]["height"]) == (1024, 768)
    assert streams["audio"]["codec_name"] == "aac", streams
    assert 2 <= float(probe["format"]["duration"]) <= 7, probe["format"]
    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(file), "-f", "null", "-"], check=True)
    print("verified:", file.name, probe["format"]["duration"])
PY
