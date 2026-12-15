#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 SIZE=1280x720 TAG=tray-menu \
    DESKTOP_OPTIONS='{}' tests/headless.sh desktop/desktop.tsx tests/tray-menu.drive 11)
echo "$result"
dir=${result##* }
test -f "$dir/tray.png"
test -f "$dir/menu.png"
test -f "$dir/after.png"
test "$(cat "$dir/tray-about")" = "0"
test "$(cat "$dir/tray-menu-event")" = "1:clicked"
! grep -q '\[plugin:kdeconnect\]' "$dir/log"
! grep -q 'desktop.tsx failed' "$dir/log"
