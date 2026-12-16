"""StatusNotifierWatcher / Host for the desktop world.

The director owns this helper. It publishes live tray items as JSON lines and
accepts click, scroll and menu commands on stdin. Both flat StatusNotifierItem
icons and AppIndicator / Qt / Electron items using com.canonical.dbusmenu
(including separate Menu object paths like /MenuBar or /com/canonical/dbusmenu)
are supported.
"""
import hashlib
import json
import os
import struct
import sys
import tempfile
import time
import zlib

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

WATCHER = "org.kde.StatusNotifierWatcher"
FDO_WATCHER = "org.freedesktop.StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
FDO_ITEM = "org.freedesktop.StatusNotifierItem"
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


def find_themed_icon(theme_path, icon_name):
    """Resolve an icon name inside a private SNI IconThemePath (common in Electron/Snap apps)."""
    if not theme_path or not icon_name:
        return ""
    if os.path.isabs(icon_name) and os.path.isfile(icon_name):
        return icon_name
    if not os.path.isdir(theme_path):
        return ""
    for ext in (".svg", ".png", ""):
        direct = os.path.join(theme_path, icon_name + ext)
        if os.path.isfile(direct):
            return direct
    for root, _, files in os.walk(theme_path):
        for ext in (".svg", ".png"):
            target = icon_name + ext
            if target in files:
                return os.path.join(root, target)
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
        self.ifaces = {}
        self.menu_paths = {}
        self.proc_names = {}
        bus.add_signal_receiver(self.owner_changed, "NameOwnerChanged", "org.freedesktop.DBus",
                                bus_name="org.freedesktop.DBus")
        for iface in (ITEM, FDO_ITEM):
            bus.add_signal_receiver(self.changed, dbus_interface=iface, sender_keyword="sender",
                                    path_keyword="path", member_keyword="member")
        bus.add_signal_receiver(self.properties_changed, dbus_interface=PROPS,
                                signal_name="PropertiesChanged", sender_keyword="sender",
                                path_keyword="path")
        # Announce host availability and asynchronously discover already-running tray apps.
        GLib.idle_add(self._startup)

    def _startup(self):
        self.StatusNotifierHostRegistered()
        self.discover_existing()
        return False

    def discover_existing(self):
        """Find SNI apps already on the bus (e.g. Qt/Telegram/Electron started before the shell)."""
        try:
            names = list(bus.list_names())
        except dbus.DBusException:
            return
        self_name = bus.get_unique_name()
        probed = set()

        def probe(owner, path="/StatusNotifierItem"):
            if not owner or owner == self_name or (owner, path) in probed:
                return
            probed.add((owner, path))
            key = owner + path
            if key in self.items:
                return

            def ok(props):
                if not props or key in self.items:
                    return
                self.items[key] = None
                self.ifaces[key] = ITEM
                self.StatusNotifierItemRegistered(key)
                self._apply_props(key, props)

            bus.call_async(owner, path, PROPS, "GetAll", "s", [ITEM],
                           ok, lambda _err: None, timeout=1)

        # First probe well-known SNI / Ayatana names, then unique bus connections.
        for name in names:
            if name.startswith(("org.kde.StatusNotifierItem-", "org.ayatana.NotificationItem-")):
                try:
                    owner = bus.get_name_owner(name)
                except dbus.DBusException:
                    continue
                probe(owner, "/StatusNotifierItem")
        for name in names:
            if name.startswith(":"):
                probe(name, "/StatusNotifierItem")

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

    @dbus.service.signal(WATCHER, signature="")
    def StatusNotifierHostRegistered(self):
        pass

    @dbus.service.method(WATCHER, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, service, sender=None):
        self._register_item(service, sender)

    @dbus.service.method(FDO_WATCHER, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItemFdo(self, service, sender=None):
        self._register_item(service, sender)

    def _register_item(self, service, sender):
        service = str(service or "")
        if service.startswith("/"):
            owner, path = sender, service
        elif "/" in service:
            bus_name, rest = service.split("/", 1)
            path = "/" + rest
            try:
                owner = bus.get_name_owner(bus_name) if not bus_name.startswith(":") else bus_name
            except dbus.DBusException:
                return
            if owner != sender:
                return
        else:
            path = "/StatusNotifierItem"
            try:
                owner = bus.get_name_owner(service) if not service.startswith(":") else service
            except dbus.DBusException:
                return
            if owner != sender:
                return
        key = owner + path
        if key not in self.items:
            self.items[key] = None
            self.StatusNotifierItemRegistered(key)
        self.refresh(owner, path)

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
                self.ifaces.pop(key, None)
                self.menu_paths.pop(key, None)
                self.proc_names.pop(name, None)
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
        if interface in (ITEM, FDO_ITEM) and sender + path in self.items:
            self.refresh(sender, path)

    def _process_title(self, sender):
        if sender in self.proc_names:
            return self.proc_names[sender]
        name = ""
        try:
            dbus_obj = bus.get_object("org.freedesktop.DBus", "/org/freedesktop/DBus")
            pid = int(dbus.Interface(dbus_obj, "org.freedesktop.DBus").GetConnectionUnixProcessID(sender))
            with open(f"/proc/{pid}/comm", "r", encoding="utf-8", errors="ignore") as f:
                raw = f.read().strip()
            if raw and raw not in ("electron", "chrome", "chromium", "python3", "node"):
                name = raw[0].upper() + raw[1:] if raw.islower() else raw
        except Exception:
            name = ""
        self.proc_names[sender] = name
        return name

    def _apply_props(self, key, props):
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
        theme_path = as_text(props.get("IconThemePath"), "")
        raw_pixmaps = (
            props.get("AttentionIconPixmap") if attention else None) or props.get("IconPixmap") or []
        icon = (
            write_pixmap(key, "attention" if attention else "normal", raw_pixmaps)
            or find_themed_icon(theme_path, icon_name)
            or icon_name
        )
        tooltip = ""
        tip_title = ""
        raw_tooltip = props.get("ToolTip")
        if raw_tooltip:
            try:
                tip_title = as_text(raw_tooltip[2], "").strip()
                t_desc = as_text(raw_tooltip[3], "").strip() if len(raw_tooltip) > 3 else ""
                tooltip = t_desc or tip_title or as_text(raw_tooltip[0], "").strip()
            except (TypeError, IndexError):
                pass
        raw_title = as_text(props.get("Title"), "").strip()
        raw_id = as_text(props.get("Id"), "").strip()
        sender = key.split("/", 1)[0]
        generic_id = not raw_id or "_status_icon_" in raw_id.lower()
        if raw_title and "_status_icon_" not in raw_title.lower():
            title = raw_title
        else:
            proc = self._process_title(sender)
            if proc:
                title = proc
            elif tip_title and len(tip_title) <= 32 and "\n" not in tip_title:
                title = tip_title
            elif not generic_id:
                title = raw_id
            else:
                title = raw_id or "Application"
        title = title[:100]
        menu_path = as_text(props.get("Menu"), "").strip()
        if menu_path == "/":
            menu_path = ""
        self.menu_paths[key] = menu_path
        item_is_menu = unpack_bool(props.get("ItemIsMenu"), False)
        self.items[key] = {
            "key": key,
            "title": title,
            "tooltip": (tooltip or title)[:200],
            "icon": icon[:512],
            "attention": attention,
            "menu": item_is_menu,
            "hasMenu": bool(menu_path) or item_is_menu,
            "status": status,
        }
        self.publish()

    def refresh(self, sender, path):
        key = sender + path
        iface = self.ifaces.get(key, ITEM)

        def update(props):
            self._apply_props(key, props)

        def failed_fdo(error):
            if key in self.items and not str(error).endswith("NoReply"):
                self.items.pop(key, None)
                self.ifaces.pop(key, None)
                self.menu_paths.pop(key, None)
                self.publish()

        def failed_kde(error):
            if iface == ITEM and key in self.items:
                self.ifaces[key] = FDO_ITEM
                bus.call_async(sender, path, PROPS, "GetAll", "s", [FDO_ITEM],
                               update, failed_fdo, timeout=2)
            else:
                failed_fdo(error)

        bus.call_async(sender, path, PROPS, "GetAll", "s", [iface], update, failed_kde, timeout=2)

    # Commands from the desktop world.

    def call_item(self, sender, path, method, signature, args, on_ok=None, on_error=None):
        iface = self.ifaces.get(sender + path, ITEM)
        bus.call_async(sender, path, iface, method, signature, args,
                       on_ok or (lambda *_: None), on_error or (lambda _error: None), timeout=2)

    def _menu_object(self, key, fallback_path):
        return self.menu_paths.get(key) or fallback_path

    def open_menu(self, sender, path, key, request):
        x, y = int(request.get("x", 0)), int(request.get("y", 0))
        menu_path = self._menu_object(key, path)

        def got_layout(*reply):
            try:
                layout = reply[1] if len(reply) > 1 else reply[0]
                items = []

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
            bus.call_async(
                sender,
                menu_path,
                MENU,
                "GetLayout",
                "iias",
                [dbus.Int32(0), dbus.Int32(-1), dbus.Array([], signature="s")],
                got_layout,
                failed,
                timeout=2,
            )

        bus.call_async(sender, menu_path, MENU, "AboutToShow", "i", [dbus.Int32(0)],
                       after_show, lambda error: after_show(), timeout=2)

    def menu_event(self, sender, path, key, request):
        item_id = int(request.get("id", 0))
        event = str(request.get("event", "clicked"))
        menu_path = self._menu_object(key, path)

        def done(*args):
            return

        def failed(error):
            emit({"type": "notice", "text": f"Tray action failed: {error}"})

        bus.call_async(sender, menu_path, MENU, "Event", "isvu",
                       [dbus.Int32(item_id), event, dbus.Int32(0, variant_level=1), dbus.UInt32(int(time.time()))],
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
        if action == "discover":
            self.discover_existing()
            return True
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
                def activated(*_):
                    emit({"type": "activated", "key": key})

                def activate_failed(_err):
                    # Many Electron/AppIndicator items do not implement Activate;
                    # fall back to opening their DBusMenu instead of failing silently.
                    if self.menu_paths.get(key):
                        self.open_menu(sender, path, key, request)
                    else:
                        self.call_item(sender, path, "ContextMenu", "ii", [x, y])
                        emit({"type": "activated", "key": key})

                self.call_item(sender, path, "Activate", "ii", [x, y], activated, activate_failed)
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
                self.menu_event(sender, path, key, request)
        except (dbus.DBusException, TypeError, ValueError) as error:
            emit({"type": "notice", "text": f"Tray action failed: {error}"})
        return True


# A nested preview must not replace the parent desktop's existing watcher.
if bus.request_name(WATCHER, dbus.bus.NAME_FLAG_DO_NOT_QUEUE) == dbus.bus.REQUEST_NAME_REPLY_PRIMARY_OWNER:
    try:
        bus.request_name(FDO_WATCHER, dbus.bus.NAME_FLAG_DO_NOT_QUEUE)
    except dbus.DBusException:
        pass
    watcher = Watcher()
    GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, watcher.command)
    loop.run()
