#!/usr/bin/env python3
"""Exercise desktop/system/helpers/login.py against a stand-in logind.

logind only offers PrepareForSleep when a real suspend is about to happen, so the
helper's ordering is tested against a stub on a private bus: a sleep request
must hold its delay inhibitor until the director acknowledges a fresh lock, a
resume must take a new inhibitor, and closing the bridge must release it.

Run through tests/logind-smoke.sh, which supplies the private bus.
"""

import os
import subprocess
import sys
import time

import dbus
import dbus.service
import dbus.types
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

MANAGER = "org.freedesktop.login1.Manager"
SESSION = "org.freedesktop.login1.Session"
MANAGER_PATH = "/org/freedesktop/login1"
SESSION_PATH = "/org/freedesktop/login1/session/_31"
PYTHON = "/usr/bin/python3"
HELPER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..",
                      "desktop/system/helpers/login.py")


class State:
    def __init__(self):
        self.inhibits = 0
        self.releases = 0
        self.hints = []
        self.out = []
        self.out_buffer = b""
        self.err = []
        self.err_buffer = b""


state = State()
connections = []


class Manager(dbus.service.Object):
    @dbus.service.method(MANAGER, in_signature="u", out_signature="o")
    def GetSessionByPID(self, pid):
        return dbus.ObjectPath(SESSION_PATH)

    @dbus.service.method(MANAGER, in_signature="ssss", out_signature="h")
    def Inhibit(self, what, who, why, mode):
        read_fd, write_fd = os.pipe()
        state.inhibits += 1
        # A delay inhibitor is released by closing the read end logind handed out.
        GLib.io_add_watch(write_fd, GLib.IO_ERR | GLib.IO_HUP, self._released)
        fd = dbus.types.UnixFd(read_fd)
        # Keep the stub's own copy only until the reply has copied it onto the bus,
        # or the write end never sees the helper close its end.
        GLib.idle_add(lambda: (os.close(read_fd), False)[1])
        return fd

    def _released(self, fd, condition):
        if condition & (GLib.IO_ERR | GLib.IO_HUP):
            state.releases += 1
            return False
        return True

    @dbus.service.signal(MANAGER, signature="b")
    def PrepareForSleep(self, active):
        pass


class Session(dbus.service.Object):
    @dbus.service.method(SESSION, in_signature="b", out_signature="")
    def SetLockedHint(self, locked):
        state.hints.append(bool(locked))

    @dbus.service.signal(SESSION, signature="")
    def Lock(self):
        pass


def fail(message):
    print(f"FAIL: {message}", file=sys.stderr)
    print(f"  output: {state.out}", file=sys.stderr)
    print(f"  errors: {state.err}", file=sys.stderr)
    sys.exit(1)


def pump_until(predicate, timeout=5.0, what="condition"):
    context = GLib.MainContext.default()
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        while context.pending():
            context.iteration(False)
        if predicate():
            return
        time.sleep(0.005)
    fail(f"timed out waiting for {what}")


def expect(word, timeout=5.0):
    pump_until(lambda: word in state.out, timeout, f"output {word!r}")
    state.out = state.out[state.out.index(word) + 1:]


def settle(seconds=0.15):
    context = GLib.MainContext.default()
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        while context.pending():
            context.iteration(False)
        time.sleep(0.005)


def read_lines(buffer, data, lines):
    buffer += data
    while b"\n" in buffer:
        raw, buffer = buffer.split(b"\n", 1)
        lines.append(raw.decode(errors="replace").strip())
    return buffer


def watch_output(fd, condition):
    try:
        data = os.read(fd, 4096)
    except OSError:
        return False
    if not data:
        return False
    state.out_buffer = read_lines(state.out_buffer, data, state.out)
    return True


def watch_errors(fd, condition):
    try:
        data = os.read(fd, 4096)
    except OSError:
        return False
    if not data:
        return False
    state.err_buffer = read_lines(state.err_buffer, data, state.err)
    return True


def spawn_helper(address):
    environment = dict(os.environ, DBUS_SYSTEM_BUS_ADDRESS=address)
    child = subprocess.Popen([PYTHON, "-I", HELPER], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             bufsize=0, env=environment)
    for stream, watch in ((child.stdout, watch_output), (child.stderr, watch_errors)):
        os.set_blocking(stream.fileno(), False)
        GLib.io_add_watch(stream.fileno(), GLib.IO_IN | GLib.IO_HUP, watch)
    return child


def send(child, line):
    child.stdin.write((line + "\n").encode())
    child.stdin.flush()


def main():
    address = os.environ["DBUS_SESSION_BUS_ADDRESS"]
    DBusGMainLoop(set_as_default=True)
    bus = dbus.bus.BusConnection(address)
    name = dbus.service.BusName("org.freedesktop.login1", bus)
    manager = Manager(bus, MANAGER_PATH)
    session = Session(bus, SESSION_PATH)
    connections.extend([name, manager, session])
    child = spawn_helper(address)

    # Startup takes a delay inhibitor before the first request.
    pump_until(lambda: state.inhibits == 1, what="the startup inhibitor")

    # A sleep request waits for the lock; the cached "unlocked" is not enough.
    manager.PrepareForSleep(dbus.Boolean(True))
    expect("sleep")
    settle(0.2)
    if state.releases != 0:
        fail("the sleep inhibitor was released before the director locked")
    send(child, "locked")
    pump_until(lambda: state.releases == 1, what="the inhibitor to close on lock")
    if state.hints != [True]:
        fail(f"LockedHint was {state.hints}, expected [True]")

    # Resume takes a fresh inhibitor; the session is still locked.
    manager.PrepareForSleep(dbus.Boolean(False))
    pump_until(lambda: state.inhibits == 2, what="the inhibitor after resume")

    # A logind lock request reaches the director.
    session.Lock()
    expect("lock")

    # Unlocking updates the hint.
    send(child, "unlocked")
    pump_until(lambda: state.hints == [True, False], what="LockedHint false after unlock")

    # An already-locked session still acknowledges a sleep request.
    send(child, "locked")
    pump_until(lambda: state.hints == [True, False, True], what="LockedHint true again")
    manager.PrepareForSleep(dbus.Boolean(True))
    expect("sleep")
    send(child, "locked")
    pump_until(lambda: state.releases == 2, what="the second sleep to be acknowledged")

    # Locking is disabled: the director releases the inhibitor directly.
    manager.PrepareForSleep(dbus.Boolean(False))
    pump_until(lambda: state.inhibits == 3, what="the inhibitor before the release case")
    manager.PrepareForSleep(dbus.Boolean(True))
    expect("sleep")
    send(child, "release")
    pump_until(lambda: state.releases == 3, what="the release command to close the inhibitor")

    # An unlock racing a sleep request asks the director to lock again.
    manager.PrepareForSleep(dbus.Boolean(False))
    pump_until(lambda: state.inhibits == 4, what="the inhibitor before the race case")
    manager.PrepareForSleep(dbus.Boolean(True))
    expect("sleep")
    send(child, "unlocked")
    expect("sleep")
    send(child, "locked")
    pump_until(lambda: state.releases == 4, what="the race case to end locked")

    # Closing the bridge releases a held inhibitor and exits cleanly.
    manager.PrepareForSleep(dbus.Boolean(False))
    pump_until(lambda: state.inhibits == 5, what="the inhibitor before shutdown")
    child.stdin.close()
    if child.wait(timeout=5) != 0:
        fail(f"the helper exited with status {child.returncode}")
    pump_until(lambda: state.releases == 5, what="the inhibitor to close on shutdown")

    # Without a logind name, the helper reports why and exits without touching
    # the seat.
    no_logind = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address=1"],
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    try:
        other = no_logind.stdout.readline().strip()
        bare = spawn_helper(other)
        if bare.wait(timeout=5) != 0:
            fail(f"the helper without logind exited with status {bare.returncode}")
    finally:
        no_logind.kill()
    pump_until(lambda: any("no logind session" in line for line in state.err),
               what="the no-logind explanation")

    print("PASS logind bridge: sleep waits for the lock, resume reinhibits, "
          "release and shutdown close the inhibitor")


if __name__ == "__main__":
    main()
