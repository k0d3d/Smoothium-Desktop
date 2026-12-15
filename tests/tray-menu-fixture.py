"""A DBusMenu-backed StatusNotifierItem on the isolated headless bus."""
import os
from pathlib import Path

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()

ITEM = "org.kde.StatusNotifierItem"
MENU = "com.canonical.dbusmenu"
PROPS = "org.freedesktop.DBus.Properties"
OUT = Path(os.environ["SMOOTHIUM_TEST_SCRATCH"])


def node(ident, properties, children=None):
    return dbus.Struct((
        dbus.Int32(ident),
        dbus.Dictionary(properties, signature="sv"),
        dbus.Array(children or [], signature="v"),
    ), signature="(ia{sv}av)")


def child(ident, properties, children=None):
    return dbus.Array([node(ident, properties, children)], signature="v")[0]


class Tray(dbus.service.Object):
    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return dbus.Dictionary({
            "Title": dbus.String("Menu indicator"),
            "IconName": dbus.String("org.gnome.Shell.Extensions.GSConnect-symbolic"),
            "IconThemePath": dbus.String(""),
            "Status": dbus.String("Active"),
            "ItemIsMenu": dbus.Boolean(True),
            "ToolTip": dbus.Struct((
                dbus.String(""), dbus.Array([], signature="(iiay)"),
                dbus.String("Tray tooltip"), dbus.String(""),
            ), signature="(sa(iiay)ss)"),
        }, signature="sv")

    @dbus.service.method(ITEM, in_signature="ii", out_signature="")
    def Activate(self, x, y):
        (OUT / "tray-activated").write_text(f"{x}:{y}")

    @dbus.service.method(ITEM, in_signature="ii", out_signature="")
    def ContextMenu(self, x, y):
        (OUT / "tray-context").write_text(f"{x}:{y}")

    @dbus.service.method(MENU, in_signature="i", out_signature="b")
    def AboutToShow(self, ident):
        (OUT / "tray-about").write_text(str(ident))
        return True

    @dbus.service.method(MENU, in_signature="iias", out_signature="u(ia{sv}av)")
    def GetLayout(self, parent, depth, properties):
        children = [
            node(1, {"label": dbus.String("_Open")}),
            node(2, {"label": dbus.String("Ping")}),
            node(3, {"type": dbus.String("separator")}),
            node(4, {"label": dbus.String("Check me"),
                      "toggle-type": dbus.String("checkmark"),
                      "toggle-state": dbus.Int32(1)}),
            node(5, {"label": dbus.String("More")}, [
                child(6, {"label": dbus.String("Sub item")}),
            ]),
        ]
        root = node(0, {}, children)
        return (dbus.UInt32(7), root)

    @dbus.service.method(MENU, in_signature="isvu", out_signature="")
    def Event(self, ident, event, data, timestamp):
        (OUT / "tray-menu-event").write_text(f"{ident}:{event}")


tray = Tray(bus, "/StatusNotifierItem")
watcher = bus.get_object("org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher")
watcher.RegisterStatusNotifierItem("/StatusNotifierItem", dbus_interface="org.kde.StatusNotifierWatcher")
GLib.timeout_add_seconds(20, loop.quit)
loop.run()
