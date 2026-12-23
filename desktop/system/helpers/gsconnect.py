"""Native KDE Connect bridge backed by an installed GSConnect service.

The helper starts/activates GSConnect's existing session D-Bus service, reads
paired devices from its ObjectManager and invokes the device GAction group.
It does not implement the KDE Connect protocol itself.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import unquote, urlparse

import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

SERVICE = "org.gnome.Shell.Extensions.GSConnect"
ROOT = "/org/gnome/Shell/Extensions/GSConnect"
DEVICE_IFACE = "org.gnome.Shell.Extensions.GSConnect.Device"
ACTIONS = "org.gtk.Actions"
MANAGER = "org.freedesktop.DBus.ObjectManager"
PORTAL = "org.freedesktop.portal.Desktop"
PORTAL_PATH = "/org/freedesktop/portal/desktop"
FILE_CHOOSER = "org.freedesktop.portal.FileChooser"
REQUEST_IFACE = "org.freedesktop.portal.Request"

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()
last_snapshot = None


def emit(payload):
    print(json.dumps(payload, separators=(",", ":")), flush=True)


def as_text(value, fallback=""):
    if value is None:
        return fallback
    try:
        return str(value)
    except Exception:
        return fallback


def extension_dirs():
    home = Path.home()
    return [
        home / ".local/share/gnome-shell/extensions/gsconnect@andyholmes.github.io",
        Path("/usr/share/gnome-shell/extensions/gsconnect@andyholmes.github.io"),
    ]


def service_running():
    try:
        return bool(bus.name_has_owner(SERVICE))
    except dbus.DBusException:
        return False


def ensure_service():
    if service_running():
        return True
    # Standard path: GSConnect installs a session D-Bus activation file.
    try:
        bus.start_service_by_name(SERVICE, dbus.bus.NAME_FLAG_DO_NOT_QUEUE, 3)
    except (dbus.DBusException, TypeError):
        pass
    for _ in range(20):
        if service_running():
            return True
        time.sleep(0.1)
    # Fallback for desktops that do not activate GSConnect through D-Bus.
    for ext in extension_dirs():
        wrapper = ext / "gsconnect"
        daemon = ext / "service" / "daemon.js"
        try:
            if wrapper.is_file():
                subprocess.Popen([str(wrapper)], cwd=str(ext), env=os.environ,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 start_new_session=True)
                break
            if daemon.is_file():
                subprocess.Popen(["gjs", "-m", str(daemon)], cwd=str(ext), env=os.environ,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 start_new_session=True)
                break
        except OSError:
            continue
    for _ in range(30):
        if service_running():
            return True
        time.sleep(0.1)
    return False


def broadcast_discovery():
    """Ask GSConnect to send an immediate UDP identity broadcast on the LAN."""
    if not service_running():
        return False
    try:
        iface = dbus.Interface(bus.get_object(SERVICE, ROOT), ACTIONS)
        iface.Activate("refresh", dbus.Array([], signature="v"),
                       dbus.Dictionary({}, signature="sv"), timeout=2)
        return True
    except dbus.DBusException:
        return False


def icon_for(props):
    name = as_text(props.get("IconName"), "").lower()
    kind = as_text(props.get("Type"), "").lower()
    token = name + " " + kind
    if "tablet" in token or "ipad" in token:
        return "tablet-symbolic"
    if "tv" in token:
        return "tv-symbolic"
    if "phone" in token or "smart" in token:
        return "phone-symbolic"
    return "computer-symbolic"


def describe(path, action):
    try:
        iface = dbus.Interface(bus.get_object(SERVICE, path), ACTIONS)
        return iface.Describe(action, timeout=1)
    except (dbus.DBusException, TypeError, ValueError):
        return None


def battery_for(path):
    description = describe(path, "battery")
    if not description or len(description) < 3:
        return None
    try:
        enabled = bool(description[0])
        states = description[2]
        if not enabled or not states:
            return None
        state = list(states[0])
        if len(state) < 4:
            return None
        return {
            "charging": bool(state[0]),
            "level": int(state[2]),
            "time": int(state[3]),
        }
    except (TypeError, ValueError, IndexError):
        return None


def devices():
    managed = dbus.Interface(bus.get_object(SERVICE, ROOT), MANAGER).GetManagedObjects(timeout=2)
    result = []
    for path in sorted(managed.keys()):
        props = managed[path].get(DEVICE_IFACE)
        if props is None:
            continue
        name = as_text(props.get("Name"), "Device")
        result.append({
            "id": as_text(props.get("Id"), ""),
            "path": str(path),
            "name": name,
            "connected": bool(props.get("Connected", False)),
            "paired": bool(props.get("Paired", False)),
            "icon": icon_for(props),
            "battery": battery_for(path),
        })
    result.sort(key=lambda item: (not item["connected"], item["name"].lower()))
    return result


def snapshot_payload():
    if not service_running():
        return {"type": "snapshot", "available": False, "devices": [],
                "reason": "GSConnect is not running"}
    try:
        return {"type": "snapshot", "available": True, "devices": devices()}
    except (dbus.DBusException, TypeError, ValueError) as error:
        return {"type": "snapshot", "available": False, "devices": [],
                "reason": f"GSConnect unavailable: {error}"}


def publish_if_changed(payload):
    global last_snapshot
    serialized = json.dumps(payload, sort_keys=True)
    if serialized == last_snapshot:
        return
    last_snapshot = serialized
    emit(payload)


def notice(text, error=False):
    emit({"type": "notice", "text": text, "error": bool(error)})


def status(text, clear=False):
    emit({"type": "status", "text": text, "clear": bool(clear)})


def find_device(device_id):
    for device in devices():
        if device["id"] == device_id:
            return device
    return None


def activate(path, name, parameter=None):
    iface = dbus.Interface(bus.get_object(SERVICE, path), ACTIONS)
    params = dbus.Array([], signature="v")
    if parameter is not None:
        if name == "shareFile":
            value = dbus.Struct((dbus.String(str(parameter[0])), dbus.Boolean(bool(parameter[1]))),
                                signature="sb", variant_level=1)
        else:
            value = dbus.String(str(parameter), variant_level=1)
        params = dbus.Array([value], signature="v")
    iface.Activate(name, params, dbus.Dictionary({}, signature="sv"), timeout=2)


pick_serial = 0


def pick_file():
    """Open the desktop's default file chooser and report the selected path."""
    global pick_serial
    pick_serial += 1
    def answered(code, results, *args, **kwargs):
        try:
            bus.remove_signal_receiver(answered, signal_name="Response",
                                       dbus_interface=REQUEST_IFACE, path=request)
        except Exception:
            pass
        try:
            code = int(code)
        except (TypeError, ValueError):
            code = 2
        if code == 1:
            status("File selection cancelled")
            return
        if code != 0:
            notice("File chooser failed", True)
            return
        try:
            uris = results.get("uris", [])
            if not uris:
                status("No file selected")
                return
            selected = str(uris[0])
            parsed = urlparse(selected)
            path = unquote(parsed.path) if parsed.scheme == "file" else selected
            emit({"type": "picked", "path": path})
        except Exception as error:
            notice(f"File chooser failed: {error}", True)
    try:
        portal = dbus.Interface(bus.get_object(PORTAL, PORTAL_PATH), FILE_CHOOSER)
        options = dbus.Dictionary({
            "handle_token": dbus.String(f"smoothium_pick_{os.getpid()}_{pick_serial}", variant_level=1),
            "multiple": dbus.Boolean(False, variant_level=1),
        }, signature="sv")
        request = str(portal.OpenFile("", "Choose a file to send", options, timeout=5))
    except dbus.DBusException as error:
        notice(f"File picker unavailable: {error}", True)
        return
    bus.add_signal_receiver(answered, signal_name="Response",
                            dbus_interface=REQUEST_IFACE, path=request)


def resolve_share(raw):
    """Turn the send field into ('file', absolute path) or ('uri', URL)."""
    value = as_text(raw).strip()
    if not value:
        raise ValueError("Enter a file path or URL")
    parsed = urlparse(value)
    scheme = parsed.scheme.lower()
    if scheme == "file":
        if parsed.netloc not in ("", "localhost"):
            raise ValueError("Only local file URLs are supported")
        path = Path(unquote(parsed.path))
    elif scheme and "://" in value:
        return ("uri", value)
    elif scheme and scheme not in ("http", "https"):
        raise ValueError("Enter a local file path or an http(s) URL")
    else:
        path = Path(os.path.expanduser(value))
    if not path.is_absolute():
        raise ValueError("Use an absolute path or one starting with ~")
    if not path.exists():
        raise ValueError("File not found")
    if not path.is_file():
        raise ValueError("Only files can be sent")
    return ("file", str(path.resolve()))


def read_clipboard():
    try:
        completed = subprocess.run(
            ["wl-paste", "--no-newline", "--type", "text/plain;charset=utf-8"],
            capture_output=True, timeout=2)
        if completed.returncode == 0:
            try:
                return completed.stdout.decode("utf-8", errors="replace"), True
            except (UnicodeError, AttributeError):
                return "", True
    except (OSError, subprocess.TimeoutExpired):
        pass
    return "", False


def open_preferences():
    for ext in extension_dirs():
        wrapper = ext / "gsconnect-preferences"
        script = ext / "gsconnect-preferences.js"
        try:
            if wrapper.is_file():
                subprocess.Popen([str(wrapper)], cwd=str(ext), env=os.environ,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 start_new_session=True)
                return True
            if script.is_file():
                subprocess.Popen(["gjs", "-m", str(script)], cwd=str(ext), env=os.environ,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 start_new_session=True)
                return True
        except OSError:
            continue
    return False


def command(request):
    def refresh():
        publish_if_changed(snapshot_payload())

    cmd = as_text(request.get("cmd"), "refresh")
    if cmd == "refresh":
        if ensure_service():
            broadcast_discovery()
            status("Scanning for devices…")
        refresh()
        return
    if cmd == "preferences":
        if open_preferences():
            notice("Opened GSConnect preferences")
        else:
            notice("GSConnect preferences are not installed", True)
        return
    if not service_running() and not ensure_service():
        notice("GSConnect is not running", True)
        return
    if cmd == "pick":
        pick_file()
        return
    device_id = as_text(request.get("device"), "")
    try:
        device = find_device(device_id)
    except dbus.DBusException as error:
        notice(f"Could not read devices: {error}", True)
        return
    if device is None:
        notice("Device is no longer available", True)
        refresh()
        return
    if not device["connected"]:
        notice(f"{device['name']} is offline", True)
        return
    path = device["path"]
    if cmd == "pair":
        try:
            activate(path, "pair")
            notice(f"Pairing {device['name']}…")
        except dbus.DBusException as error:
            notice(f"Pairing failed: {error}", True)
        refresh()
        return
    if not device["paired"]:
        notice(f"Pair {device['name']} first", True)
        return
    try:
        if cmd == "ring":
            activate(path, "ring")
            notice(f"Ringing {device['name']}")
        elif cmd == "ping":
            activate(path, "ping", "")
            notice(f"Pinged {device['name']}")
        elif cmd in ("keyboard", "remote_input"):
            desc = describe(path, "keyboard")
            if desc is not None and len(desc) >= 1 and not bool(desc[0]):
                notice(f"Enable Remote Input for {device['name']} in GSConnect preferences", True)
            else:
                activate(path, "keyboard")
                notice(f"Opened Remote Input for {device['name']}")
                emit({"type": "opened", "cmd": "keyboard"})
        elif cmd == "clipboard":
            text, available = read_clipboard()
            if not available:
                notice("Wayland clipboard is unavailable", True)
            elif not text:
                notice("Clipboard is empty", True)
            else:
                activate(path, "shareText", text)
                notice(f"Clipboard sent to {device['name']}")
        elif cmd == "send":
            try:
                kind, target = resolve_share(request.get("value", ""))
            except ValueError as error:
                notice(str(error), True)
            else:
                if kind == "uri":
                    activate(path, "shareUri", target)
                    status(f"Link sent to {device['name']}", True)
                else:
                    activate(path, "shareFile", (target, False))
                    status(f"Sending {Path(target).name} to {device['name']}", True)
        else:
            notice(f"Unknown KDE Connect action: {cmd}", True)
    except dbus.DBusException as error:
        notice(f"KDE Connect action failed: {error}", True)
    refresh()


def watch(stream, condition):
    line = sys.stdin.readline()
    if not line:
        loop.quit()
        return False
    try:
        request = json.loads(line)
        command(request)
    except Exception as error:
        notice(f"KDE Connect action failed: {error}", True)
    return True


def poll():
    try:
        publish_if_changed(snapshot_payload())
    except Exception as error:
        emit({"type": "notice", "text": f"KDE Connect poll failed: {error}", "error": True})
    return True


_refresh_timer = None


def schedule_refresh(*_args, **_kwargs):
    global _refresh_timer
    if _refresh_timer is not None:
        return
    def run():
        global _refresh_timer
        _refresh_timer = None
        poll()
        return False
    _refresh_timer = GLib.timeout_add(80, run)


def subscribe_gsconnect_signals():
    try:
        bus.add_signal_receiver(schedule_refresh, signal_name="InterfacesAdded",
                                dbus_interface=MANAGER, bus_name=SERVICE)
        bus.add_signal_receiver(schedule_refresh, signal_name="InterfacesRemoved",
                                dbus_interface=MANAGER, bus_name=SERVICE)
        bus.add_signal_receiver(schedule_refresh, signal_name="PropertiesChanged",
                                dbus_interface="org.freedesktop.DBus.Properties",
                                bus_name=SERVICE)
    except dbus.DBusException:
        pass


def subscribe_network_changes():
    """Re-broadcast discovery automatically when Wi-Fi/Ethernet comes online (e.g. after reboot or wake)."""
    try:
        sys_bus = dbus.SystemBus()
    except dbus.DBusException:
        return

    def on_nm_state(state):
        try:
            if int(state) >= 60:  # NM_STATE_CONNECTED_LOCAL / SITE / GLOBAL
                if ensure_service():
                    broadcast_discovery()
                    GLib.timeout_add(2000, lambda: (broadcast_discovery(), False)[1])
        except Exception:
            pass

    try:
        sys_bus.add_signal_receiver(
            on_nm_state,
            signal_name="StateChanged",
            dbus_interface="org.freedesktop.NetworkManager",
            bus_name="org.freedesktop.NetworkManager",
            path="/org/freedesktop/NetworkManager",
        )
    except dbus.DBusException:
        pass


if "--daemon" in sys.argv:
    # Background session service: start GSConnect immediately on login,
    # broadcast on boot + follow-ups (covering delayed Wi-Fi DHCP), and react to NetworkManager.
    def boot_kick():
        if ensure_service():
            broadcast_discovery()
        return False

    boot_kick()
    GLib.timeout_add(4000, boot_kick)
    GLib.timeout_add(12000, boot_kick)
    subscribe_network_changes()
    GLib.io_add_watch(sys.stdin, GLib.IO_HUP, lambda *_: (loop.quit(), False)[1])
    loop.run()
else:
    if not ensure_service():
        emit({"type": "snapshot", "available": False, "devices": [],
              "reason": "GSConnect is not installed or could not start"})
    else:
        broadcast_discovery()
        publish_if_changed(snapshot_payload())
        subscribe_gsconnect_signals()
    GLib.timeout_add(3000, poll)
    GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, watch)
    loop.run()
