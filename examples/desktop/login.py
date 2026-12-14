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
sleeping = False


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
    global sleeping
    sleeping = bool(active)
    if sleeping:
        print("sleep", flush=True)
        if locked:
            release()
    else:
        inhibit()


def command(stream, condition):
    global locked
    line = sys.stdin.readline()
    if not line:
        loop.quit()
        return False
    if line.strip() == "release":
        release()
        return True
    locked = line.strip() == "locked"
    if locked and sleeping:
        release()
    try:
        session.SetLockedHint(locked)
    except dbus.DBusException as error:
        print("desktop: could not update lock hint:", error, file=sys.stderr)
    return True


manager.connect_to_signal("PrepareForSleep", prepare)
session.connect_to_signal("Lock", lambda: print("lock", flush=True))
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, command)
inhibit()
try:
    loop.run()
finally:
    release()
