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
result=$(tests/headless.sh desktop/desktop.tsx tests/recorder-plugin.drive 20)
echo "$result"
dir=${result##* }
echo "--- plugin report ---"
cat "$dir/run/smoothium-plugins.json" 2>/dev/null || true
echo "--- saved files ---"
find "$videos" -type f -printf '%s %p\n'
file=$(find "$videos" -name '*.mp4' | head -1)
test -n "$file"
test -s "$file"
ffprobe -hide_banner -v error -show_entries \
    stream=codec_name,codec_type,width,height,sample_rate,channels \
    -show_entries format=duration -of default=nw=1 "$file"
