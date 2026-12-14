#!/bin/sh
# Kill the director of the headless session the drive is talking to, as a crash would.
set -eu
pid=${PROSCENIUM_SOCKET##*-}
pid=${pid%.sock}
director=$(pgrep -P "$pid" -f 'sdk/bin/proscenium.mjs' | head -1)
[ -n "$director" ] || { echo "no director under $pid" >&2; exit 1; }
kill -9 "$director"
