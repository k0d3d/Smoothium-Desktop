#!/bin/sh
# Sample the session's compositor and director for five seconds into $name.
set -eu
pid=${SMOOTHIUM_SOCKET##*-}
pid=${pid%.sock}
director=$(pgrep -P "$pid" -f 'sdk/bin/smoothium.mjs' | head -1)
[ -n "$director" ] || { echo "no director under $pid" >&2; exit 1; }
LC_ALL=C pidstat -u -r -p "$pid,$director" 1 5 > "$SMOOTHIUM_TEST_SCRATCH/$1"
