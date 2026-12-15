#!/bin/sh
# KDE Connect's fourth device action sends a local file or a URL through GSConnect.
set -eu
cd "$(dirname "$0")/.."
printf 'share test\n' > /tmp/opencode/kde-share-test.txt
trap 'rm -f /tmp/opencode/kde-share-test.txt' EXIT
result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 SIZE=1280x720 TAG=kde-share \
    DESKTOP_OPTIONS='{}' tests/headless.sh desktop/desktop.tsx tests/kdeconnect-share.drive 12)
echo "$result"
dir=${result##* }
test -f "$dir/sheet.png"
test -f "$dir/share.png"
test -s "$dir/actions.txt"
grep -q '^shareFile:' "$dir/actions.txt"
grep -q '/tmp/opencode/kde-share-test.txt' "$dir/actions.txt"
! grep -q 'kde-share-missing' "$dir/actions.txt"
grep -q '^shareUri:https://example.com/smoothium$' "$dir/actions.txt"
! grep -q '\[plugin:kdeconnect\]' "$dir/log"
! grep -q 'desktop.tsx failed' "$dir/log"
