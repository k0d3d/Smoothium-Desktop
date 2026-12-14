#!/bin/sh
# Exercise the PAM lock helper without touching a real account's password.
set -eu
cd "$(dirname "$0")/.."
helper=desktop/system/helpers/pamcheck.py
python=${PYTHON:-/usr/bin/python3}
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

check() {
    expected=$1
    shift
    set +e
    "$python" -I "$helper" "$@" >"$scratch/out" 2>"$scratch/err"
    actual=$?
    set -e
    if [ "$actual" -ne "$expected" ]; then
        echo "pamcheck.py $*: exit $actual, expected $expected" >&2
        exit 1
    fi
    if [ -s "$scratch/out" ] || [ -s "$scratch/err" ]; then
        echo "pamcheck.py $*: wrote to stdout/stderr" >&2
        exit 1
    fi
}

check 2
check 2 proscenium-no-such-service proscenium-test-nonexistent
service=
for name in proscenium-lock common-auth system-auth; do
    for directory in /etc/pam.d /usr/lib/pam.d; do
        if [ -f "$directory/$name" ]; then service=$name; break 2; fi
    done
done
[ -n "$service" ] || { echo "No PAM auth service found" >&2; exit 1; }
status=0
printf 'not-the-password\0' | "$python" -I "$helper" "$service" proscenium-test-nonexistent \
    >"$scratch/out" 2>"$scratch/err" || status=$?
[ "$status" -eq 1 ] || { echo "wrong password exited $status, expected 1" >&2; exit 1; }
if [ -s "$scratch/out" ] || [ -s "$scratch/err" ]; then
    echo "pamcheck.py wrote output for a wrong password" >&2
    exit 1
fi
# gdm-autologin permits any non-root user without a password, so it exercises
# the success path without touching a real account. The password is still sent
# and must not reach the output.
for directory in /etc/pam.d /usr/lib/pam.d; do
    if [ -f "$directory/gdm-autologin" ]; then
        status=0
        printf 'anything\0' | "$python" -I "$helper" gdm-autologin proscenium-test-nonexistent \
            >"$scratch/out" 2>"$scratch/err" || status=$?
        [ "$status" -eq 0 ] || { echo "permitting stack exited $status, expected 0" >&2; exit 1; }
        if [ -s "$scratch/out" ] || [ -s "$scratch/err" ]; then
            echo "pamcheck.py wrote output for a permitting stack" >&2
            exit 1
        fi
        break
    fi
done
echo "PAM helper: usage and missing-service fail closed; wrong password is rejected; a permitting stack unlocks"
