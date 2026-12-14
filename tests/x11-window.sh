#!/bin/sh
# Show an X11 client through the session's Xwayland. The drive inherits DISPLAY
# from the session's startup line; the compositor's /proc environ is from exec time.
set -eu
printf '%s' "${DISPLAY:-}" > "$PROSCENIUM_TEST_SCRATCH/x11-display"
[ -n "${DISPLAY:-}" ]
exec xmessage -timeout 8 -center "X11 window"
