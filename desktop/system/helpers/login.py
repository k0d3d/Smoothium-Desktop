"""Relay this seat's logind lock requests and delay sleep until the director locks."""
import os
import sys

import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
try:
    bus = dbus.SystemBus()
    manager = dbus.Interface(bus.get_object("org.freedesktop.login1", "/org/freedesktop/login1"),
                             "org.freedesktop.login1.Manager")
    session = dbus.Interface(bus.get_object("org.freedesktop.login1", manager.GetSessionByPID(os.getpid())),
                             "org.freedesktop.login1.Session")
except dbus.DBusException as error:
    # A session not registered with logind (a test compositor, say) still runs;
    # it just cannot ask for lock requests or delay sleep.
    print("desktop: no logind session; lock and sleep requests are off:", error, file=sys.stderr)
    raise SystemExit(0)
loop = GLib.MainLoop()
inhibitor = None
locked = False
# A sleep request holds the delay inhibitor until the director acknowledges a
# lock for this request. The cached lock state is not enough: the director may
# have unlocked since it last wrote, and suspending before the lock is on screen
# would expose the session.
waiting = False
buffer = b""


def inhibit():
    global inhibitor
    if inhibitor is None:
        try:
            inhibitor = manager.Inhibit("sleep", "Proscenium", "Lock the desktop", "delay").take()
        except dbus.DBusException as error:
            print("desktop: cannot delay sleep:", error, file=sys.stderr)


def release():
    global inhibitor
    if inhibitor is not None:
        os.close(inhibitor)
        inhibitor = None


def prepare(active):
    global waiting
    if active:
        waiting = True
        print("sleep", flush=True)
    else:
        waiting = False
        inhibit()


def handle(line):
    global locked, waiting
    if line == "release":
        waiting = False
        release()
        return
    if line not in ("locked", "unlocked"):
        return
    locked = line == "locked"
    if locked and waiting:
        waiting = False
        release()
    elif not locked and waiting:
        # Unlocked while a sleep is pending: ask the director to lock again
        # rather than letting the inhibitor time out and suspend unlocked.
        print("sleep", flush=True)
    try:
        session.SetLockedHint(locked)
    except dbus.DBusException as error:
        print("desktop: could not update lock hint:", error, file=sys.stderr)


def command(fd, condition):
    global buffer
    data = os.read(fd, 4096)
    if not data:
        release()
        loop.quit()
        return False
    buffer += data
    while b"\n" in buffer:
        raw, buffer = buffer.split(b"\n", 1)
        handle(raw.decode(errors="replace").strip())
    return True


manager.connect_to_signal("PrepareForSleep", prepare)
session.connect_to_signal("Lock", lambda: print("lock", flush=True))
GLib.io_add_watch(sys.stdin.fileno(), GLib.IO_IN | GLib.IO_HUP, command)
inhibit()
try:
    loop.run()
finally:
    release()
