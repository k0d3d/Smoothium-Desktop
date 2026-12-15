"""Own a single GlobalShortcuts session for the lifetime of the plugin."""
import json
import sys
from gi.repository import Gio, GLib

name = "org.freedesktop.portal.Desktop"
path = "/org/freedesktop/portal/desktop"
interface = "org.freedesktop.portal.GlobalShortcuts"
plugin = sys.argv[1]
keys = json.loads(sys.argv[2])
loop = GLib.MainLoop()
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
session = request = None


def call(method, args):
    global request
    try:
        request, = bus.call_sync(name, path, interface, method, args, None,
                                 Gio.DBusCallFlags.NONE, 5000, None).unpack()
    except GLib.Error as error:
        print(f"[{plugin}]", error, file=sys.stderr)
        print("@bound:", flush=True)
        # At login setup-desktop-session replaces the previous desktop's portal.
        # Wait for that owner change rather than repeating a declined request.
        request = "unavailable"


def response(conn, sender, obj, iface, signal, args):
    global session
    if obj != request:
        return
    status, result = args.unpack()
    if status:
        print(f"[{plugin}] shortcut request declined", file=sys.stderr)
        print("@bound:", flush=True)
        return
    if session is None:
        session = result["session_handle"]
        bindings = [(key, {"description": GLib.Variant("s", label),
                           "preferred_trigger": GLib.Variant("s", trigger)})
                    for key, (label, trigger) in keys.items()]
        call("BindShortcuts", GLib.Variant("(oa(sa{sv})sa{sv})", (session, bindings, "", {})))
    else:
        bound = [key for key, props in result["shortcuts"] if props.get("trigger_description")]
        print("@bound:"+",".join(sorted(bound)), flush=True)
        print(f"[{plugin}] portal bound:", *bound, file=sys.stderr, flush=True)


def activated(conn, sender, obj, iface, signal, args):
    handle, key, *_ = args.unpack()
    if handle == session and key in keys:
        print(key, flush=True)


def appeared(conn, service, owner):
    try:
        bus.call_sync(name, path, "org.freedesktop.host.portal.Registry", "Register",
                      GLib.Variant("(sa{sv})", ("org.smoothium.Plugins", {})),
                      None, Gio.DBusCallFlags.NONE, 5000, None)
    except GLib.Error as error:
        print(f"[{plugin}] portal registration:", error, file=sys.stderr)
    call("CreateSession", GLib.Variant("(a{sv})", ({
        "session_handle_token": GLib.Variant("s", "".join(c if c.isalnum() or c == "_" else "_" for c in plugin))},)))


def vanished(*_):
    if request:
        loop.quit()


bus.signal_subscribe(name, "org.freedesktop.portal.Request", "Response", None, None, 0, response)
bus.signal_subscribe(name, interface, "Activated", path, None, 0, activated)
bus.signal_subscribe(name, "org.freedesktop.portal.Session", "Closed", None, None, 0,
                     lambda conn, sender, obj, *_: loop.quit() if obj == session else None)
Gio.bus_watch_name_on_connection(bus, name, Gio.BusNameWatcherFlags.NONE, appeared, vanished)
GLib.io_add_watch(sys.stdin, GLib.IO_HUP, lambda *_: loop.quit())
loop.run()
