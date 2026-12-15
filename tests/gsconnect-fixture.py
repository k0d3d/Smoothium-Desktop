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


manager = Manager(bus, ROOT)
device = DeviceActions(bus, DEVICE)
bus.request_name(SERVICE, dbus.bus.NAME_FLAG_REPLACE_EXISTING)
GLib.timeout_add_seconds(20, loop.quit)
loop.run()
