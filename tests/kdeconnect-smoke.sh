#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 SIZE=1280x720 TAG=kdeconnect \
    DESKTOP_OPTIONS='{}' tests/headless.sh desktop/desktop.tsx tests/kdeconnect.drive 14)
echo "$result"
dir=${result##* }
test -f "$dir/sheet.png"
test -f "$dir/after.png"
grep -q '^ring$' "$dir/actions.txt"
grep -q '^ping:' "$dir/actions.txt"
grep -q '^shareText:hello from desktop$' "$dir/actions.txt"
grep -q '^keyboard$' "$dir/actions.txt"
! grep -q '\[plugin:kdeconnect\]' "$dir/log"
! grep -q 'desktop.tsx failed' "$dir/log"
