"""StatusNotifierWatcher / Host for the desktop world.

The director owns this helper. It publishes live tray items as JSON lines and
accepts click, scroll and menu commands on stdin. Both flat StatusNotifierItem
icons and AppIndicator items using com.canonical.dbusmenu are supported.
"""
import hashlib
import json
import os
import struct
import sys
import tempfile
import zlib

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

WATCHER = "org.kde.StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
MENU = "com.canonical.dbusmenu"
PROPS = "org.freedesktop.DBus.Properties"
PATH = "/StatusNotifierWatcher"
RUNTIME = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()


def emit(payload):
    print(json.dumps(payload, separators=(",", ":")), flush=True)


def png_chunk(tag, payload):
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(
        ">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)


def write_pixmap(key, suffix, pixels):
    """Convert an SNI IconPixmap (network-order ARGB32) into a PNG file."""
    if not pixels:
        return ""
    best = None
    for entry in pixels:
        try:
            width, height, data = int(entry[0]), int(entry[1]), bytes(entry[2])
        except (TypeError, ValueError, IndexError):
            continue
        if width < 1 or height < 1 or len(data) < width * height * 4:
            continue
        if best is None or width * height > best[0]:
            best = (width * height, width, height, data)
    if best is None:
        return ""
    _, width, height, data = best
    rows = []
    for y in range(height):
        offset = y * width * 4
        row = bytearray(width * 4 + 1)
        row[0] = 0
        for x in range(width):
            a, r, g, b = data[offset + x * 4:offset + x * 4 + 4]
            row[1 + x * 4:1 + x * 4 + 4] = bytes((r, g, b, a))
        rows.append(bytes(row))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) +
           png_chunk(b"IDAT", zlib.compress(b"".join(rows))) + png_chunk(b"IEND", b""))
    digest = hashlib.sha1(key.encode()).hexdigest()[:16]
    path = os.path.join(RUNTIME, f"smoothium-tray-{digest}-{suffix}.png")
    try:
        os.makedirs(RUNTIME, mode=0o700, exist_ok=True)
        temp = path + ".tmp"
        with open(temp, "wb") as handle:
            handle.write(png)
        os.replace(temp, path)
        return path
    except OSError:
        return ""


def unpack_bool(value, fallback=False):
    try:
        return bool(value)
    except Exception:
        return fallback


def as_text(value, fallback=""):
    if value is None:
        return fallback
    try:
        return str(value)
    except Exception:
        return fallback


class Watcher(dbus.service.Object):
    def __init__(self):
        super().__init__(bus, PATH)
        self.items = {}
        self.menus = {}
        bus.add_signal_receiver(self.owner_changed, "NameOwnerChanged", "org.freedesktop.DBus",
                                bus_name="org.freedesktop.DBus")
        bus.add_signal_receiver(self.changed, dbus_interface=ITEM, sender_keyword="sender",
                                path_keyword="path", member_keyword="member")
        bus.add_signal_receiver(self.properties_changed, dbus_interface=PROPS,
                                signal_name="PropertiesChanged", sender_keyword="sender",
                                path_keyword="path")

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

    @dbus.service.method(WATCHER, in_signature="s")
    def RegisterStatusNotifierHost(self, service):
        # The watcher and host live in the same helper.
        return

    def owner_changed(self, name, previous, current):
        if current or not name.startswith(":"):
            return
        changed = False
        for key in list(self.items):
            if key.startswith(name + "/"):
                del self.items[key]
                self.menus.pop(key, None)
                changed = True
                self.StatusNotifierItemUnregistered(key)
        if changed:
            self.publish()

    def publish(self):
        # Stable registration order keeps tray icons from jumping when one
        # changes title or attention state.
        emit({"type": "items", "items": [v for v in self.items.values() if v]})

    def changed(self, *args, sender, path, member):
        if sender + path in self.items and member in (
            "NewIcon", "NewStatus", "NewTitle", "NewAttentionIcon", "NewOverlayIcon",
            "NewToolTip", "LayoutUpdated",
        ):
            self.refresh(sender, path)

    def properties_changed(self, interface, changed, invalidated, sender, path):
        if interface == ITEM and sender + path in self.items:
            self.refresh(sender, path)

    def refresh(self, sender, path):
        key = sender + path

        def update(props):
            if key not in self.items:
                return
            status = as_text(props.get("Status"), "Active")
            if status == "Passive":
                self.items[key] = None
                self.publish()
                return
            attention = status == "NeedsAttention"
            icon_name = as_text(
                (props.get("AttentionIconName") if attention else None) or
                props.get("IconName") or "", "")
            raw_pixmaps = (
                props.get("AttentionIconPixmap") if attention else None) or props.get("IconPixmap") or []
            icon = write_pixmap(key, "attention" if attention else "normal", raw_pixmaps) or icon_name
            tooltip = ""
            raw_tooltip = props.get("ToolTip")
            if raw_tooltip:
                try:
                    tooltip = as_text(raw_tooltip[2] or raw_tooltip[0] or "", "")
                except (TypeError, IndexError):
                    pass
            title = as_text(props.get("Title") or props.get("Id") or "Application", "Application")[:100]
            self.items[key] = {
                "key": key,
                "title": title,
                "tooltip": (tooltip or title)[:200],
                "icon": icon[:512],
                "attention": attention,
                "menu": unpack_bool(props.get("ItemIsMenu"), False),
                "status": status,
            }
            self.publish()

        def failed(error):
            # A stale item can disappear before GetAll replies.
            if key in self.items and not str(error).endswith("NoReply"):
                self.items.pop(key, None)
                self.menus.pop(key, None)
                self.publish()

        bus.call_async(sender, path, PROPS, "GetAll", "s", [ITEM], update, failed, timeout=2)

    # Commands from the desktop world.

    def call_item(self, sender, path, method, signature, args):
        bus.call_async(sender, path, ITEM, method, signature, args,
                       lambda: None, lambda error: None, timeout=2)

    def open_menu(self, sender, path, key, request):
        x, y = int(request.get("x", 0)), int(request.get("y", 0))

        def got_layout(*reply):
            try:
                layout = reply[1] if len(reply) > 1 else reply[0]
                items = []
                self.menus[key] = {}

                def flatten(node, depth):
                    try:
                        ident, props, children = int(node[0]), node[1], node[2]
                    except (TypeError, IndexError, ValueError):
                        return
                    props = dict(props) if props else {}
                    children = list(children) if children else []
                    if ident == 0:
                        for child in children:
                            flatten(child, depth)
                        return
                    visible = unpack_bool(props.get("visible", True), True)
                    if not visible:
                        return
                    kind = as_text(props.get("type"), "standard")
                    if kind == "separator":
                        items.append({"id": ident, "separator": True, "depth": depth,
                                      "label": "", "enabled": False, "submenu": False})
                        return
                    label = as_text(props.get("label"), "").replace("_", "")
                    toggle_type = as_text(props.get("toggle-type"), "")
                    try:
                        toggle_state = int(props.get("toggle-state", -1))
                    except (TypeError, ValueError):
                        toggle_state = -1
                    if toggle_type == "checkmark" and toggle_state == 1:
                        label = "✓  " + label
                    elif toggle_type == "radio":
                        label = ("●  " if toggle_state == 1 else "○  ") + label
                    submenu = len(children) > 0 or as_text(props.get("children-display"), "") == "submenu"
                    items.append({
                        "id": ident,
                        "label": label,
                        "enabled": unpack_bool(props.get("enabled", True), True),
                        "type": kind,
                        "depth": depth,
                        "toggleType": toggle_type,
                        "toggleState": toggle_state,
                        "submenu": submenu,
                    })
                    for child in children:
                        flatten(child, depth + 1)

                # Unwrap a possible array wrapper around the layout struct.
                while isinstance(layout, (list, dbus.Array)) and len(layout) == 1 and \
                        isinstance(layout[0], (list, tuple, dbus.Struct)):
                    layout = layout[0]
                flatten(layout, 0)
                emit({"type": "menu", "key": key, "items": items})
            except Exception as error:
                emit({"type": "notice", "key": key, "text": f"Could not read tray menu: {error}"})

        def failed(error):
            # Items without a DBusMenu may still own a native popup through
            # ContextMenu; let them show it rather than doing nothing.
            self.call_item(sender, path, "ContextMenu", "ii", [x, y])
            emit({"type": "menu", "key": key, "items": [], "unavailable": True})

        def after_show(*args):
            bus.call_async(sender, path, MENU, "GetLayout", "iias", [0, -1, []],
                           got_layout, failed, timeout=2)

        bus.call_async(sender, path, MENU, "AboutToShow", "i", [0],
                       after_show, lambda error: after_show(), timeout=2)

    def menu_event(self, sender, path, request):
        item_id = int(request.get("id", 0))
        event = str(request.get("event", "clicked"))

        def done(*args):
            return

        def failed(error):
            emit({"type": "notice", "text": f"Tray action failed: {error}"})

        bus.call_async(sender, path, MENU, "Event", "isvu",
                       [item_id, event, dbus.Int32(0, variant_level=1), dbus.UInt32(0)],
                       done, failed, timeout=2)

    def command(self, stream, condition):
        line = sys.stdin.readline()
        if not line:
            loop.quit()
            return False
        try:
            request = json.loads(line)
        except (TypeError, ValueError):
            return True
        action = str(request.get("action", "activate"))
        key = request.get("key")
        item = self.items.get(key)
        if not isinstance(item, dict):
            return True
        try:
            sender, remainder = key.split("/", 1)
        except ValueError:
            return True
        path = "/" + remainder
        x, y = int(request.get("x", 0)), int(request.get("y", 0))
        try:
            if action == "activate":
                self.call_item(sender, path, "Activate", "ii", [x, y])
            elif action == "secondary":
                self.call_item(sender, path, "SecondaryActivate", "ii", [x, y])
            elif action == "context":
                self.call_item(sender, path, "ContextMenu", "ii", [x, y])
            elif action == "scroll":
                delta = int(request.get("delta", 0))
                orientation = str(request.get("orientation", "vertical"))
                self.call_item(sender, path, "Scroll", "is", [delta, orientation])
            elif action == "menu":
                self.open_menu(sender, path, key, request)
            elif action == "menu-event":
                self.menu_event(sender, path, request)
        except (dbus.DBusException, TypeError, ValueError) as error:
            emit({"type": "notice", "text": f"Tray action failed: {error}"})
        return True


# A nested preview must not replace the parent desktop's existing watcher.
if bus.request_name(WATCHER, dbus.bus.NAME_FLAG_DO_NOT_QUEUE) == dbus.bus.REQUEST_NAME_REPLY_PRIMARY_OWNER:
    watcher = Watcher()
    GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, watcher.command)
    loop.run()
