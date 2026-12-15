"""A minimal GSConnect service on the isolated headless bus.

Exposes one paired phone with a stateful battery action so the Smoothium
KDE Connect bridge can be tested without a real phone or daemon.
"""
import os
from pathlib import Path

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()

SERVICE = "org.gnome.Shell.Extensions.GSConnect"
ROOT = "/org/gnome/Shell/Extensions/GSConnect"
DEVICE = ROOT + "/Device/device1"
DEVICE_IFACE = SERVICE + ".Device"
ACTIONS = "org.gtk.Actions"
MANAGER = "org.freedesktop.DBus.ObjectManager"
PORTAL = "org.freedesktop.portal.Desktop"
PORTAL_PATH = "/org/freedesktop/portal/desktop"
REQUEST = "/org/freedesktop/portal/desktop/request/mock/request1"
REQUEST_IFACE = "org.freedesktop.portal.Request"
OUT = Path(os.environ["SMOOTHIUM_TEST_SCRATCH"])


class Manager(dbus.service.Object):
    @dbus.service.method(MANAGER, in_signature="", out_signature="a{oa{sa{sv}}}")
    def GetManagedObjects(self):
        return dbus.Dictionary({
            dbus.ObjectPath(ROOT): dbus.Dictionary({
                MANAGER: dbus.Dictionary({}, signature="sv"),
            }, signature="sa{sv}"),
            dbus.ObjectPath(DEVICE): dbus.Dictionary({
                DEVICE_IFACE: dbus.Dictionary({
                    "Connected": dbus.Boolean(True),
                    "EncryptionInfo": dbus.String("TLS verified"),
                    "IconName": dbus.String("smartphone-symbolic"),
                    "Id": dbus.String("device1"),
                    "Name": dbus.String("Test Phone"),
                    "Paired": dbus.Boolean(True),
                    "Type": dbus.String("phone"),
                }, signature="sv"),
            }, signature="sa{sv}"),
        }, signature="oa{sa{sv}}")


class DeviceActions(dbus.service.Object):
    @dbus.service.method(ACTIONS, in_signature="s", out_signature="(bgav)")
    def Describe(self, action):
        if action == "battery":
            state = dbus.Array([
                dbus.Struct((dbus.Boolean(True), dbus.String("battery-good-symbolic"),
                             dbus.Int32(83), dbus.Int32(1200)),
                            signature="bsii", variant_level=1)
            ], signature="v")
            return dbus.Struct((dbus.Boolean(True), dbus.String("(bsii)"), state),
                               signature="bgav")
        return dbus.Struct((dbus.Boolean(True), dbus.String(""), dbus.Array([], signature="v")),
                           signature="bgav")

    @dbus.service.method(ACTIONS, in_signature="", out_signature="a{s(bgav)}")
    def DescribeAll(self):
        return dbus.Dictionary({}, signature="s(bgav)")

    @dbus.service.method(ACTIONS, in_signature="sava{sv}", out_signature="")
    def Activate(self, action, parameters, platform_data):
        values = []
        for value in parameters:
            if hasattr(value, "real"):
                try:
                    values.append(str(value.real()))
                except Exception:
                    values.append(str(value))
            else:
                values.append(str(value))
        line = action
        if values:
            line += ":" + values[0]
        with (OUT / "gsconnect-actions").open("a") as handle:
            handle.write(line + "\n")


class PortalRequest(dbus.service.Object):
    @dbus.service.signal(REQUEST_IFACE, signature="ua{sv}")
    def Response(self, response, results):
        pass


portal_request = PortalRequest(bus, REQUEST)


def answer_picker():
    results = dbus.Dictionary({
        "uris": dbus.Array([dbus.String("file:///tmp/opencode/kde-share-picked.txt")],
                           signature="s", variant_level=1),
    }, signature="sv")
    portal_request.Response(dbus.UInt32(0), results)
    return False


class FileChooser(dbus.service.Object):
    @dbus.service.method("org.freedesktop.portal.FileChooser",
                         in_signature="ssa{sv}", out_signature="o")
    def OpenFile(self, parent, title, options):
        with (OUT / "file-chooser").open("a") as handle:
            handle.write(f"{title}\n")
        GLib.timeout_add(120, answer_picker)
        return dbus.ObjectPath(REQUEST)


portal = FileChooser(bus, PORTAL_PATH)
manager = Manager(bus, ROOT)
device = DeviceActions(bus, DEVICE)
bus.request_name(SERVICE, dbus.bus.NAME_FLAG_REPLACE_EXISTING)
bus.request_name(PORTAL, dbus.bus.NAME_FLAG_REPLACE_EXISTING)
GLib.timeout_add_seconds(20, loop.quit)
loop.run()
