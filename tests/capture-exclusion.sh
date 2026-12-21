#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
result=$(SIZE=1024x768 OUTPUTS=1 ONCE=1 sh tests/headless.sh tests/capture-exclusion.tsx tests/capture-exclusion.drive 7)
echo "$result"
dir=${result##* }
test -f "$dir/excluded.ok"
