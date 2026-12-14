#!/bin/sh
# Exercise the logind sleep/lock bridge against a stand-in login1 service.
set -eu
cd "$(dirname "$0")/.."
exec dbus-run-session -- /usr/bin/python3 tests/logind-smoke.py
