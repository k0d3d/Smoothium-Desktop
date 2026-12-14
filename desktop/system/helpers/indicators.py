"""StatusNotifierWatcher for the desktop world. The director is the host."""
import json
import sys

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

WATCHER = "org.kde.StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
PROPS = "org.freedesktop.DBus.Properties"
DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()


class Watcher(dbus.service.Object):
    def __init__(self):
        super().__init__(bus, "/StatusNotifierWatcher")
        self.items = {}
        bus.add_signal_receiver(self.owner_changed, "NameOwnerChanged", "org.freedesktop.DBus",
                                bus_name="org.freedesktop.DBus")
        bus.add_signal_receiver(self.changed, dbus_interface=ITEM, sender_keyword="sender",
                                path_keyword="path", member_keyword="member")

    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return {"RegisteredStatusNotifierItems": dbus.Array(list(self.items), signature="s"),
                "IsStatusNotifierHostRegistered": True, "ProtocolVersion": dbus.Int32(0)}

    @dbus.service.method(PROPS, in_signature="ss", out_signature="v")
    def Get(self, interface, name):
        return self.GetAll(interface)[name]

    @dbus.service.signal(WATCHER, signature="s")
    def StatusNotifierItemRegistered(self, item):
        pass

    @dbus.service.signal(WATCHER, signature="s")
    def StatusNotifierItemUnregistered(self, item):
        pass

    @dbus.service.method(WATCHER, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, service, sender=None):
        path = str(service) if service.startswith("/") else "/StatusNotifierItem"
        if not service.startswith("/") and bus.get_name_owner(service) != sender:
            return
        key = sender + path
        if key not in self.items:
            self.items[key] = None
            self.StatusNotifierItemRegistered(key)
        self.refresh(sender, path)

    def owner_changed(self, name, previous, current):
        if current or not name.startswith(":"):
            return
        for key in list(self.items):
            if key.startswith(name + "/"):
                del self.items[key]
                self.StatusNotifierItemUnregistered(key)
                self.publish()

    def publish(self):
        print(json.dumps([v for v in self.items.values() if v]), flush=True)

    def changed(self, *args, sender, path, member):
        if sender + path in self.items and member in ("NewIcon", "NewStatus", "NewTitle", "NewAttentionIcon"):
            self.refresh(sender, path)

    def refresh(self, sender, path):
        key = sender + path

        def update(props):
            if key not in self.items:
                return
            status = props.get("Status")
            icon = props.get("AttentionIconName") if status == "NeedsAttention" else None
            self.items[key] = None if status == "Passive" else {
                "key": key, "title": str(props.get("Title") or props.get("Id") or "Application")[:100],
                "icon": str(icon or props.get("IconName") or "")[:512],
                "attention": status == "NeedsAttention",
                "menu": bool(props.get("ItemIsMenu"))}
            self.publish()

        bus.call_async(sender, path, PROPS, "GetAll", "s", [ITEM], update, lambda error: None, timeout=2)

    def command(self, stream, condition):
        line = sys.stdin.readline()
        if not line:
            loop.quit()
            return False
        request = json.loads(line)
        key = request["key"]
        item = self.items.get(key)
        if item:
            sender, path = key.split("/", 1)
            method = "ContextMenu" if item["menu"] or request["menu"] else "Activate"
            bus.call_async(sender, "/"+path, ITEM, method, "ii", [request["x"], request["y"]],
                           lambda: None, lambda error: None)
        return True


# A nested preview must not replace the parent desktop's existing watcher.
if bus.request_name(WATCHER, dbus.bus.NAME_FLAG_DO_NOT_QUEUE) == dbus.bus.REQUEST_NAME_REPLY_PRIMARY_OWNER:
    watcher = Watcher()
    GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, watcher.command)
    loop.run()
