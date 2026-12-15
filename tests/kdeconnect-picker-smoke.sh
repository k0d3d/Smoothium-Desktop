#!/bin/sh
# The picker icon in Send File / URL uses the default FileChooser portal.
set -eu
cd "$(dirname "$0")/.."
printf 'picked file\n' > /tmp/opencode/kde-share-picked.txt
trap 'rm -f /tmp/opencode/kde-share-picked.txt' EXIT
result=$(XDG_CURRENT_DESKTOP=smoothium CHECK=0 ONCE=1 SHARING=1 SIZE=1280x720 TAG=kde-picker \
    DESKTOP_OPTIONS='{}' tests/headless.sh desktop/desktop.tsx tests/kdeconnect-picker.drive 12)
echo "$result"
dir=${result##* }
test -f "$dir/composer.png"
test -f "$dir/picked.png"
test -s "$dir/actions.txt"
grep -q '^shareFile:' "$dir/actions.txt"
grep -q '/tmp/opencode/kde-share-picked.txt' "$dir/actions.txt"
grep -q '^Choose a file to send$' "$dir/chooser.txt"
! grep -q '\[plugin:kdeconnect\]' "$dir/log"
! grep -q 'desktop.tsx failed' "$dir/log"
