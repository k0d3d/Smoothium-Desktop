#!/bin/sh
# Records a headless desktop through the real ScreenCast portal and checks that
# the saved file is a playable video with an audio track.
set -eu
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
portals="$fixture/portals"
mkdir -p "$portals"
for descriptor in /usr/share/xdg-desktop-portal/portals/*.portal; do
    ln -sf "$descriptor" "$portals/"
done
cp data/smoothium.portal "$portals/"
runtime="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export XDG_DESKTOP_PORTAL_DIR="$portals" XDG_CURRENT_DESKTOP=smoothium
export PIPEWIRE_RUNTIME_DIR="${PIPEWIRE_RUNTIME_DIR:-$runtime}"
export PULSE_SERVER="${PULSE_SERVER:-unix:$runtime/pulse/native}"
export SHARING=1 SIZE=1024x768 OUTPUTS=1 ONCE=1
result=$(tests/headless.sh desktop/desktop.tsx tests/recorder.drive 22)
echo "$result"
dir=${result##* }
echo "--- recorder log ---"
cat "$dir/recorder.log"
grep -q '"type": "started"' "$dir/recorder.log"
grep -q '"type": "saved"' "$dir/recorder.log"
grep -q '"type": "exported"' "$dir/recorder.log"
test -s "$dir/recording.webm"
ffprobe -hide_banner -v error -show_entries stream=codec_name -of csv=p=0 "$dir/recording.webm" | grep -qx vp9
! grep -q '"type": "error"' "$dir/recorder.log"
test -s "$dir/recording.mp4"
# No half-written file is left behind.
! ls "$dir"/.recording.mp4.part >/dev/null 2>&1
ffprobe -hide_banner -v error -show_entries \
    stream=codec_name,codec_type,width,height,sample_rate,channels \
    -show_entries format=duration -of default=nw=1 "$dir/recording.mp4"
/usr/bin/python3 - "$dir/recording.mp4" <<'PY'
import json, subprocess, sys
path = sys.argv[1]
probe = json.loads(subprocess.check_output(
    ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path]))
kinds = {stream["codec_type"]: stream for stream in probe["streams"]}
video, audio = kinds.get("video"), kinds.get("audio")
assert video, "no video stream"
assert video["codec_name"] == "h264", video["codec_name"]
assert (video["width"], video["height"]) == (1024, 768), (video["width"], video["height"])
assert audio, "no audio stream"
assert audio["codec_name"] == "aac", audio["codec_name"]
assert int(audio["sample_rate"]) == 48000 and audio["channels"] == 2, audio
duration = float(probe["format"]["duration"])
assert 2.5 <= duration <= 8, duration
# The frame decodes and is not a blank frame.
raw = subprocess.check_output(
    ["ffmpeg", "-v", "error", "-i", path, "-frames:v", "1", "-f", "rawvideo",
     "-pix_fmt", "rgb24", "-"])
assert len(raw) == 1024 * 768 * 3, len(raw)
assert len(set(raw)) > 8, "the picture is a flat colour"
print("recording ok:", round(duration, 2), "s,", video["codec_name"], "+", audio["codec_name"])
PY
